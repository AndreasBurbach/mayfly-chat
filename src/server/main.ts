import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, type Stats } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { extname, resolve, sep } from 'node:path';
import { ChatDb, MESSAGE_COOLDOWN_MS, type PublicMessage } from './db.ts';
import { clientIp, hashIp } from './ip.ts';
import { FailureLimiter } from './limiter.ts';
import { DEFAULT_RESERVED_NAMES, isReservedName } from './names.ts';
import { toPlainText } from './text.ts';

// ---------- Configuration (via environment variables) ----------
const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '127.0.0.1';
const DB_PATH = process.env.DB_PATH ?? 'data/chat.db';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
/** Additional reserved names, comma-separated, e.g. "Andreas Burbach,HHU" */
const RESERVED_NAMES = [
  ...DEFAULT_RESERVED_NAMES,
  ...(process.env.RESERVED_NAMES ?? '').split(',').map((n) => n.trim()).filter(Boolean),
];

/**
 * Upper limit for messages from ALL users together per minute. Protects against
 * flooding from many IP addresses (VPNs, Tor, botnets), which the per-IP limit can't stop.
 */
const GLOBAL_MESSAGES_PER_MINUTE = Number(process.env.GLOBAL_MESSAGES_PER_MINUTE ?? 30);
const GLOBAL_WINDOW_MS = 60 * 1000;

const LIMITS = { name: 30, text: 500, reason: 300 } as const;
const MAX_BODY_BYTES = 16 * 1024;
/** Admin login: at most 5 failed attempts per 15 minutes per IP */
const adminFailures = new FailureLimiter(5, 15 * 60 * 1000);

const ROOT_DIR = resolve(import.meta.dirname, '../..');
const PUBLIC_DIR = resolve(ROOT_DIR, 'public');

/**
 * Public addresses per language (package.json "config.siteUrls", overridable with
 * SITE_URL_EN / SITE_URL_DE). In production Caddy strips the path prefix; for local
 * development the server understands the prefixes itself, e.g. /eintagsfliege-chat/.
 * German pages live in public/de/, English ones (the default) directly in public/.
 */
const DEFAULT_LANG = 'en';
const SITE_PREFIXES: { lang: string; prefix: string }[] = (() => {
  const pkg = JSON.parse(readFileSync(resolve(ROOT_DIR, 'package.json'), 'utf8')) as {
    config?: { siteUrls?: Record<string, string> };
  };
  return Object.entries(pkg.config?.siteUrls ?? {})
    .map(([lang, url]) => {
      const fromEnv = process.env[`SITE_URL_${lang.toUpperCase()}`];
      return { lang, prefix: new URL(fromEnv || url).pathname.replace(/\/*$/, '/') };
    })
    .filter((s) => s.prefix !== '/');
})();

const db = new ChatDb(DB_PATH);
const IP_SECRET = process.env.IP_HASH_SECRET || db.getOrCreateSecret();

// ---------- Helpers ----------

/**
 * Error with a machine-readable code. The frontend translates the code into the
 * user's language; message is only an (English) fallback.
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
    // Chat content does not belong in search engines (it should really be gone after 48h)
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  // Only real JSON requests. A form on another website can only send text/plain or
  // form data without the browser asking our server first (CORS preflight); requiring
  // application/json stops other sites from posting through their visitors' browsers.
  const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') {
    throw new HttpError(415, 'unsupported_media_type', 'Content-Type must be application/json.');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'body_too_large', 'Request too large.');
    chunks.push(chunk as Buffer);
  }
  try {
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;
  } catch {
    // falls through to the error below
  }
  throw new HttpError(400, 'invalid_json', 'Invalid JSON.');
}

/** Converts an input field to plain text and checks its length in characters. */
function plainField(value: unknown, field: keyof typeof LIMITS, opts: { required: boolean; multiline: boolean }): string {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new HttpError(400, `${field}_type`, `${field} must be text.`);
  }
  const text = toPlainText(value ?? '', opts.multiline);
  const max = LIMITS[field];
  if (opts.required && text.length === 0) throw new HttpError(400, `${field}_empty`, `${field} must not be empty.`);
  if ([...text].length > max) {
    throw new HttpError(400, `${field}_too_long`, `${field} must be at most ${max} characters long.`, { max });
  }
  return text;
}

function requestIpHash(req: IncomingMessage): string {
  return hashIp(clientIp(req, TRUST_PROXY), IP_SECRET);
}

function sendRetryLater(res: ServerResponse, code: string, error: string, retryAfter: number): void {
  sendJson(res, 429, { code, error, retryAfter }, { 'Retry-After': String(retryAfter) });
}

function replyToId(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new HttpError(400, 'reply_invalid', 'replyTo must be a message ID.');
  }
  return value;
}

function messageId(raw: string | undefined): number {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(404, 'not_found', 'Not found.');
  return id;
}

/** Checks the admin password; after 5 failed attempts within 15 minutes the IP is temporarily locked out. */
async function requireAdmin(req: IncomingMessage): Promise<void> {
  if (!ADMIN_PASSWORD) throw new HttpError(404, 'not_found', 'Not found.');
  const key = requestIpHash(req);
  const now = Date.now();

  const wait = adminFailures.retryAfterMs(key, now);
  if (wait > 0) {
    const retryAfter = Math.ceil(wait / 1000);
    throw new HttpError(429, 'admin_locked', 'Too many failed attempts.', {
      retryAfter,
      minutes: Math.ceil(retryAfter / 60),
    });
  }

  // Node reads header bytes as Latin-1; turning them back into bytes gives the UTF-8 the client sent.
  const header = req.headers.authorization ?? '';
  const given = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '', 'latin1');
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(ADMIN_PASSWORD).digest();
  if (!timingSafeEqual(a, b)) {
    adminFailures.fail(key, now);
    await sleep(400); // additionally slows down automated guessing
    throw new HttpError(401, 'wrong_password', 'Wrong password.');
  }
  adminFailures.reset(key);
}

// ---------- Static files ----------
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

/** Finds a file below public/ (path traversal is blocked); null if it doesn't exist. */
async function findFile(rel: string): Promise<{ file: string; info: Stats } | null> {
  const file = resolve(PUBLIC_DIR, '.' + rel);
  if (!file.startsWith(PUBLIC_DIR + sep)) return null;
  try {
    const info = await stat(file);
    return info.isFile() ? { file, info } : null;
  } catch {
    return null;
  }
}

/**
 * Static files (for running without Caddy, or locally). With ETag: the browser
 * asks "has the file changed?" and, if not, only gets an empty 304.
 * For a non-default language, public/<lang>/ is tried first (pages, manifest,
 * sitemap), then public/ (shared files like CSS, JS, icons) – just like Caddy's try_files.
 */
async function serveStatic(pathname: string, lang: string | null, req: IncomingMessage, res: ServerResponse): Promise<void> {
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'bad_request', 'Malformed URL.'); // e.g. "/%E0%A4%A"
  }
  if (rel.endsWith('/')) rel += 'index.html';
  else if (!extname(rel)) rel += '.html'; // /datenschutz -> datenschutz.html

  const type = CONTENT_TYPES[extname(rel)];
  if (!type || rel.includes('\0')) throw new HttpError(404, 'not_found', 'Not found.');

  const candidates = lang && lang !== DEFAULT_LANG ? [`/${lang}${rel}`, rel] : [rel];
  let found: Awaited<ReturnType<typeof findFile>> = null;
  for (const candidate of candidates) {
    found = await findFile(candidate);
    if (found) break;
  }
  if (!found) throw new HttpError(404, 'not_found', 'Not found.');
  const { file, info } = found;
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

// ---------- Message list, recomputed only when something changes ----------
let listCache: { revision: number; messages: PublicMessage[] } | null = null;

function currentMessages(now: number): PublicMessage[] {
  if (!listCache || listCache.revision !== db.revision) {
    listCache = { revision: db.revision, messages: db.visibleMessages(now) };
  }
  return listCache.messages;
}

// ---------- Routes ----------
async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let path = url.pathname;
  const method = req.method ?? 'GET';
  const now = Date.now();

  // Language prefix like /eintagsfliege-chat/ (only when running without Caddy, e.g. locally)
  let lang: string | null = null;
  for (const site of SITE_PREFIXES) {
    if (path === site.prefix.slice(0, -1)) {
      // Relative links only work with a trailing slash
      res.writeHead(308, { Location: site.prefix + url.search });
      res.end();
      return;
    }
    if (path.startsWith(site.prefix)) {
      path = path.slice(site.prefix.length - 1);
      lang = site.lang;
      break;
    }
  }

  if (path === '/api/messages' && method === 'GET') {
    // Include the remaining wait time so the countdown stays correct after a reload / in other tabs.
    // The IP hash is only computed for this, not stored.
    const ipHash = requestIpHash(req);
    const retryAfter = Math.ceil(db.cooldownRemaining(ipHash, now) / 1000);
    const revision = db.revision;
    // Client is already up to date: just reply briefly with "unchanged"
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
      throw new HttpError(400, 'name_reserved', 'This name is reserved.');
    }
    const replyTo = replyToId(body.replyTo);
    const ipHash = requestIpHash(req);

    // Node is single-threaded and SQLite is synchronous, so check + insert is atomic.
    const wait = db.cooldownRemaining(ipHash, now);
    if (wait > 0) {
      const retryAfter = Math.ceil(wait / 1000);
      return sendRetryLater(res, 'rate_limited', `Please wait ${retryAfter} more seconds.`, retryAfter);
    }
    // Global limit for everyone together (protects against floods from many IPs)
    const recent = db.recentMessageStats(now - GLOBAL_WINDOW_MS);
    if (recent.count >= GLOBAL_MESSAGES_PER_MINUTE) {
      const retryAfter = Math.max(1, Math.ceil(((recent.oldest ?? now) + GLOBAL_WINDOW_MS - now) / 1000));
      return sendRetryLater(res, 'busy', `The chat is very busy. Please try again in ${retryAfter} seconds.`, retryAfter);
    }
    // Quoting is only allowed while the original is visible (not reported, not expired)
    if (replyTo !== null && !db.isVisible(replyTo, now)) {
      throw new HttpError(400, 'reply_not_found', 'The quoted message is no longer available.');
    }
    const message = db.insertMessage(name, text, ipHash, now, replyTo);
    return sendJson(res, 201, { message, retryAfter: MESSAGE_COOLDOWN_MS / 1000 });
  }

  const reportMatch = /^\/api\/messages\/(\d+)\/report$/.exec(path);
  if (reportMatch && method === 'POST') {
    const body = await readJson(req);
    const reason = plainField(body.reason, 'reason', { required: true, multiline: true });
    const ipHash = requestIpHash(req);
    const result = db.reportMessage(messageId(reportMatch[1]), reason, ipHash, now);
    if (result === 'not-found') throw new HttpError(404, 'not_found', 'Message not found.');
    if (result === 'rate-limited') {
      throw new HttpError(429, 'report_rate_limited', 'Too many reports. Please try again later.');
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
      throw new HttpError(400, 'invalid_action', 'action must be "unhide" or "keep-hidden".');
    }
    const found = db.resolveReports(messageId(resolveMatch[1]), body.action === 'unhide');
    if (!found) throw new HttpError(404, 'not_found', 'No open reports for this message.');
    return sendJson(res, 200, { ok: true });
  }

  const hideMatch = /^\/api\/admin\/messages\/(\d+)\/hidden$/.exec(path);
  if (hideMatch && method === 'POST') {
    await requireAdmin(req);
    const body = await readJson(req);
    if (typeof body.hidden !== 'boolean') throw new HttpError(400, 'invalid_action', 'hidden must be true or false.');
    if (!db.setHidden(messageId(hideMatch[1]), body.hidden)) throw new HttpError(404, 'not_found', 'Not found.');
    return sendJson(res, 200, { ok: true });
  }

  if (path.startsWith('/api/')) throw new HttpError(404, 'not_found', 'Not found.');
  if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'method_not_allowed', 'Method not allowed.');
  return serveStatic(path, lang, req, res);
}

const server = createServer((req, res) => {
  handle(req, res).catch((err: unknown) => {
    if (err instanceof HttpError) {
      sendJson(res, err.status, { code: err.code, error: err.message, ...err.extra });
    } else {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { code: 'internal', error: 'Internal error.' });
      else res.end();
    }
  });
});

// ---------- Cleanup job: hide after 24h, delete permanently after 48h ----------
function runCleanup(): void {
  // An error here (e.g. disk full) must not take the whole chat down: log it and try again next minute.
  try {
    const now = Date.now();
    const expired = db.expireOld(now);
    const purged = db.purgeOld(now);
    adminFailures.prune(now);
    if (expired.messages || expired.reports) {
      console.log(`Cleanup: ${expired.messages} messages marked as deleted, ${expired.reports} report IPs removed.`);
    }
    if (purged.messages || purged.reports) {
      console.log(`Cleanup: ${purged.messages} messages and ${purged.reports} reports permanently deleted.`);
    }
  } catch (err) {
    console.error('Cleanup failed, will retry in a minute:', err);
  }
}
runCleanup();
const cleanupTimer = setInterval(runCleanup, 60 * 1000);

server.listen(PORT, HOST, () => {
  console.log(`Mayfly Chat running on http://${HOST}:${PORT}`);
  if (!ADMIN_PASSWORD) console.log('Note: ADMIN_PASSWORD is not set, the admin page is disabled.');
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
