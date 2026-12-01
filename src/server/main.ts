import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { extname, resolve, sep } from 'node:path';
import { ChatDb, type PublicMessage } from './db.ts';
import { clientIp, hashIp } from './ip.ts';
import { FailureLimiter } from './limiter.ts';
import { DEFAULT_RESERVED_NAMES, isReservedName } from './names.ts';
import { toPlainText } from './text.ts';

// ---------- Konfiguration (über Umgebungsvariablen) ----------
const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '127.0.0.1';
const DB_PATH = process.env.DB_PATH ?? 'data/chat.db';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
/** Zusätzliche reservierte Namen, kommagetrennt, z.B. "Andreas Burbach,HHU" */
const RESERVED_NAMES = [
  ...DEFAULT_RESERVED_NAMES,
  ...(process.env.RESERVED_NAMES ?? '').split(',').map((n) => n.trim()).filter(Boolean),
];

const LIMITS = { name: 30, text: 500, reason: 300 } as const;
const MAX_BODY_BYTES = 16 * 1024;
/** Admin-Login: höchstens 5 Fehlversuche pro 15 Minuten und IP */
const adminFailures = new FailureLimiter(5, 15 * 60 * 1000);

const PUBLIC_DIR = resolve(import.meta.dirname, '../../public');

const db = new ChatDb(DB_PATH);
const IP_SECRET = process.env.IP_HASH_SECRET || db.getOrCreateSecret();

// ---------- Hilfsfunktionen ----------

/**
 * Fehler mit maschinenlesbarem Code. Das Frontend übersetzt den Code in die
 * Sprache des Nutzers; message ist nur ein (deutscher) Fallback.
 */
class HttpError extends Error {
  status: number;
  code: string;
  extra: Record<string, unknown>;
  constructor(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
    "manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    // Chat-Inhalte gehören nicht in Suchmaschinen (sie sollen nach 48h wirklich weg sein)
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'body_too_large', 'Anfrage zu groß.');
    chunks.push(chunk as Buffer);
  }
  try {
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;
  } catch {
    // fällt unten durch
  }
  throw new HttpError(400, 'invalid_json', 'Ungültiges JSON.');
}

/** Wandelt ein Eingabefeld in reinen Klartext um und prüft die Länge in Zeichen. */
function plainField(value: unknown, field: keyof typeof LIMITS, opts: { required: boolean; multiline: boolean }): string {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new HttpError(400, `${field}_type`, `${field} muss Text sein.`);
  }
  const text = toPlainText(value ?? '', opts.multiline);
  const max = LIMITS[field];
  if (opts.required && text.length === 0) throw new HttpError(400, `${field}_empty`, `${field} darf nicht leer sein.`);
  if ([...text].length > max) {
    throw new HttpError(400, `${field}_too_long`, `${field} darf höchstens ${max} Zeichen lang sein.`, { max });
  }
  return text;
}

function messageId(raw: string | undefined): number {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(404, 'not_found', 'Nicht gefunden.');
  return id;
}

/** Prüft das Admin-Passwort; nach 5 Fehlversuchen in 15 Minuten ist die IP vorübergehend gesperrt. */
async function requireAdmin(req: IncomingMessage): Promise<void> {
  if (!ADMIN_PASSWORD) throw new HttpError(404, 'not_found', 'Nicht gefunden.');
  const key = hashIp(clientIp(req, TRUST_PROXY), IP_SECRET);
  const now = Date.now();

  const wait = adminFailures.retryAfterMs(key, now);
  if (wait > 0) {
    const retryAfter = Math.ceil(wait / 1000);
    throw new HttpError(429, 'admin_locked', 'Zu viele Fehlversuche.', {
      retryAfter,
      minutes: Math.ceil(retryAfter / 60),
    });
  }

  const header = req.headers.authorization ?? '';
  const given = header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(ADMIN_PASSWORD).digest();
  if (!timingSafeEqual(a, b)) {
    adminFailures.fail(key, now);
    await sleep(400); // bremst automatisches Durchprobieren zusätzlich
    throw new HttpError(401, 'wrong_password', 'Falsches Passwort.');
  }
  adminFailures.reset(key);
}

// ---------- Statische Dateien ----------
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

/**
 * Statische Dateien (für den Betrieb ohne Caddy bzw. lokal). Mit ETag: Der Browser
 * fragt "hat sich die Datei geändert?" und bekommt bei Nein nur ein leeres 304.
 */
async function serveStatic(pathname: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  else if (!extname(rel)) rel += '.html'; // /datenschutz -> datenschutz.html

  const file = resolve(PUBLIC_DIR, '.' + rel);
  const type = CONTENT_TYPES[extname(file)];
  if (!file.startsWith(PUBLIC_DIR + sep) || !type) throw new HttpError(404, 'not_found', 'Nicht gefunden.');

  let info: Awaited<ReturnType<typeof stat>>;
  try {
    info = await stat(file);
    if (!info.isFile()) throw new Error('kein File');
  } catch {
    throw new HttpError(404, 'not_found', 'Nicht gefunden.');
  }
  const etag = `W/"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
  const headers = { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: etag };

  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  const content = await readFile(file);
  res.writeHead(200, headers);
  res.end(content);
}

// ---------- Nachrichtenliste, nur bei Änderungen neu berechnen ----------
let listCache: { revision: number; messages: PublicMessage[] } | null = null;

function currentMessages(now: number): PublicMessage[] {
  if (!listCache || listCache.revision !== db.revision) {
    listCache = { revision: db.revision, messages: db.visibleMessages(now) };
  }
  return listCache.messages;
}

// ---------- Routen ----------
async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  const method = req.method ?? 'GET';
  const now = Date.now();

  if (path === '/api/messages' && method === 'GET') {
    // Restwartezeit mitschicken, damit der Countdown auch nach Neuladen / in anderen Tabs stimmt.
    // Der IP-Hash wird dafür nur berechnet, nicht gespeichert.
    const ipHash = hashIp(clientIp(req, TRUST_PROXY), IP_SECRET);
    const retryAfter = Math.ceil(db.cooldownRemaining(ipHash, now) / 1000);
    const revision = db.revision;
    // Client hat schon den aktuellen Stand: nur kurz "unverändert" antworten
    if (url.searchParams.get('rev') === String(revision)) {
      return sendJson(res, 200, { rev: revision, unchanged: true, retryAfter });
    }
    return sendJson(res, 200, { rev: revision, messages: currentMessages(now), retryAfter });
  }

  if (path === '/api/messages' && method === 'POST') {
    const body = await readJson(req);
    const name = plainField(body.name, 'name', { required: false, multiline: false });
    const text = plainField(body.text, 'text', { required: true, multiline: true });
    if (name && isReservedName(name, RESERVED_NAMES)) {
      throw new HttpError(400, 'name_reserved', 'Dieser Name ist reserviert.');
    }
    const replyTo = body.replyTo ?? null;
    if (replyTo !== null && !(Number.isSafeInteger(replyTo) && (replyTo as number) > 0)) {
      throw new HttpError(400, 'reply_invalid', 'replyTo muss eine Nachrichten-ID sein.');
    }
    const ipHash = hashIp(clientIp(req, TRUST_PROXY), IP_SECRET);

    // Node ist single-threaded und SQLite synchron: Prüfen + Einfügen ist dadurch atomar.
    const wait = db.cooldownRemaining(ipHash, now);
    if (wait > 0) {
      const retryAfter = Math.ceil(wait / 1000);
      return sendJson(
        res,
        429,
        { code: 'rate_limited', error: `Bitte warte noch ${retryAfter} Sekunden.`, retryAfter },
        { 'Retry-After': String(retryAfter) },
      );
    }
    // Zitieren nur, solange das Original sichtbar ist (nicht gemeldet, nicht abgelaufen)
    if (replyTo !== null && !db.isVisible(replyTo as number, now)) {
      throw new HttpError(400, 'reply_not_found', 'Die zitierte Nachricht ist nicht mehr verfügbar.');
    }
    const message = db.insertMessage(name, text, ipHash, now, replyTo as number | null);
    return sendJson(res, 201, { message, retryAfter: 60 });
  }

  const reportMatch = /^\/api\/messages\/(\d+)\/report$/.exec(path);
  if (reportMatch && method === 'POST') {
    const body = await readJson(req);
    const reason = plainField(body.reason, 'reason', { required: true, multiline: true });
    const ipHash = hashIp(clientIp(req, TRUST_PROXY), IP_SECRET);
    const result = db.reportMessage(messageId(reportMatch[1]), reason, ipHash, now);
    if (result === 'not-found') throw new HttpError(404, 'not_found', 'Nachricht nicht gefunden.');
    if (result === 'rate-limited') {
      throw new HttpError(429, 'report_rate_limited', 'Zu viele Meldungen. Bitte später erneut versuchen.');
    }
    return sendJson(res, 201, { ok: true });
  }

  // ----- Admin -----
  if (path === '/api/admin/reports' && method === 'GET') {
    await requireAdmin(req);
    return sendJson(res, 200, { messages: db.openReports(now) });
  }

  if (path === '/api/admin/messages' && method === 'GET') {
    await requireAdmin(req);
    return sendJson(res, 200, { messages: db.adminMessages(now) });
  }

  const resolveMatch = /^\/api\/admin\/messages\/(\d+)\/resolve$/.exec(path);
  if (resolveMatch && method === 'POST') {
    await requireAdmin(req);
    const body = await readJson(req);
    if (body.action !== 'unhide' && body.action !== 'keep-hidden') {
      throw new HttpError(400, 'invalid_action', 'action muss "unhide" oder "keep-hidden" sein.');
    }
    const found = db.resolveReports(messageId(resolveMatch[1]), body.action === 'unhide');
    if (!found) throw new HttpError(404, 'not_found', 'Keine offenen Meldungen für diese Nachricht.');
    return sendJson(res, 200, { ok: true });
  }

  const hideMatch = /^\/api\/admin\/messages\/(\d+)\/hidden$/.exec(path);
  if (hideMatch && method === 'POST') {
    await requireAdmin(req);
    const body = await readJson(req);
    if (typeof body.hidden !== 'boolean') throw new HttpError(400, 'invalid_action', 'hidden muss true oder false sein.');
    if (!db.setHidden(messageId(hideMatch[1]), body.hidden)) throw new HttpError(404, 'not_found', 'Nicht gefunden.');
    return sendJson(res, 200, { ok: true });
  }

  if (path.startsWith('/api/')) throw new HttpError(404, 'not_found', 'Nicht gefunden.');
  if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method_not_allowed', 'Methode nicht erlaubt.');
  return serveStatic(path, req, res);
}

const server = createServer((req, res) => {
  handle(req, res).catch((err: unknown) => {
    if (err instanceof HttpError) {
      sendJson(res, err.status, { code: err.code, error: err.message, ...err.extra });
    } else {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { code: 'internal', error: 'Interner Fehler.' });
      else res.end();
    }
  });
});

// ---------- Aufräumjob: nach 24h ausblenden, nach 48h endgültig löschen ----------
function runCleanup(): void {
  const now = Date.now();
  const expired = db.expireOld(now);
  const purged = db.purgeOld(now);
  adminFailures.prune(now);
  if (expired.messages || expired.reports) {
    console.log(`Aufräumen: ${expired.messages} Nachrichten auf deleted gesetzt, ${expired.reports} Meldungs-IPs entfernt.`);
  }
  if (purged.messages || purged.reports) {
    console.log(`Aufräumen: ${purged.messages} Nachrichten und ${purged.reports} Meldungen endgültig gelöscht.`);
  }
}
runCleanup();
const cleanupTimer = setInterval(runCleanup, 60 * 1000);

server.listen(PORT, HOST, () => {
  console.log(`Eintagsfliege / Mayfly läuft auf http://${HOST}:${PORT}`);
  if (!ADMIN_PASSWORD) console.log('Hinweis: ADMIN_PASSWORD ist nicht gesetzt, die Admin-Seite ist deaktiviert.');
});

function shutdown(): void {
  clearInterval(cleanupTimer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
