import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** Nachrichten sind 24 Stunden sichtbar, danach werden sie auf deleted gesetzt. */
export const RETENTION_MS = 24 * 60 * 60 * 1000;
/** Nach 48 Stunden werden Nachrichten (und ihre Meldungen) endgültig aus der Datenbank gelöscht. */
export const PURGE_MS = 48 * 60 * 60 * 1000;
/** Pro IP (bzw. IPv6-/64-Netz) eine Nachricht pro Minute. */
export const MESSAGE_COOLDOWN_MS = 60 * 1000;
/** Gegen Meldungs-Spam: maximal so viele Meldungen pro IP und Stunde. */
export const MAX_REPORTS_PER_HOUR = 10;

/**
 * Zitierte Nachricht. Text und Name gibt es nur, solange das Original selbst
 * sichtbar ist. Ist es gemeldet/ausgeblendet oder älter als 24h, steht nur
 * available: false drin, damit man Ausgeblendetes nicht über Zitate weiter zeigt.
 */
export type QuotedMessage = { id: number; available: true; name: string; text: string } | { id: number; available: false };

export interface PublicMessage {
  id: number;
  name: string;
  text: string;
  createdAt: number;
  replyTo?: QuotedMessage | null;
}

export interface ReportedMessage extends PublicMessage {
  hidden: boolean;
  deleted: boolean;
  reports: { id: number; reason: string; createdAt: number }[];
}

export type ReportResult = 'ok' | 'not-found' | 'rate-limited';

/** Nachricht in der Admin-Übersicht (letzte 24h, sichtbar und ausgeblendet). */
export interface AdminMessage extends PublicMessage {
  hidden: boolean;
  reports: number;
}

export class ChatDb {
  private readonly db: DatabaseSync;

  /**
   * Ändert sich bei jeder Änderung, die die sichtbare Liste betrifft. Clients schicken
   * die zuletzt gesehene Nummer mit und bekommen nur bei Änderungen die ganze Liste.
   * Startwert = Startzeit, damit nach einem Neustart alle neu laden.
   */
  revision = Date.now();

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA secure_delete = ON; -- gelöschte Daten werden in der Datei überschrieben, nicht nur freigegeben

      CREATE TABLE IF NOT EXISTS meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT    NOT NULL DEFAULT '',
        text       TEXT    NOT NULL,
        ip_hash    TEXT,               -- wird nach 24h auf NULL gesetzt
        created_at INTEGER NOT NULL,   -- Unix-Zeit in ms
        hidden     INTEGER NOT NULL DEFAULT 0,  -- 1 = gemeldet / ausgeblendet
        deleted    INTEGER NOT NULL DEFAULT 0   -- 1 = älter als 24h
      );
      CREATE INDEX IF NOT EXISTS idx_messages_ip      ON messages (ip_hash, created_at);
      CREATE INDEX IF NOT EXISTS idx_messages_visible ON messages (deleted, hidden, created_at);

      CREATE TABLE IF NOT EXISTS reports (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id INTEGER NOT NULL REFERENCES messages (id),
        reason     TEXT    NOT NULL,
        ip_hash    TEXT,               -- wird nach 24h auf NULL gesetzt
        created_at INTEGER NOT NULL,
        resolved   INTEGER NOT NULL DEFAULT 0  -- 1 = vom Admin bearbeitet
      );
      CREATE INDEX IF NOT EXISTS idx_reports_open ON reports (resolved, message_id);
      CREATE INDEX IF NOT EXISTS idx_reports_ip   ON reports (ip_hash, created_at);
    `);
    this.migrate();
  }

  /** Spalten nachrüsten, die es in älteren Datenbanken noch nicht gibt. */
  private migrate(): void {
    const columns = this.db.prepare(`PRAGMA table_info(messages)`).all() as { name: string }[];
    if (!columns.some((c) => c.name === 'reply_to')) {
      // Auf welche Nachricht sich diese bezieht (Zitat), sonst NULL
      this.db.exec(`ALTER TABLE messages ADD COLUMN reply_to INTEGER REFERENCES messages (id)`);
    }
  }

  /** Ist die Nachricht gerade für alle sichtbar (nicht gemeldet, nicht älter als 24h)? */
  isVisible(messageId: number, now: number): boolean {
    return !!this.db
      .prepare(`SELECT 1 FROM messages WHERE id = ? AND deleted = 0 AND hidden = 0 AND created_at > ?`)
      .get(messageId, now - RETENTION_MS);
  }

  /** Geheimer Schlüssel für das Hashen der IP-Adressen, wird beim ersten Start erzeugt. */
  getOrCreateSecret(): string {
    const row = this.db.prepare(`SELECT value FROM meta WHERE key = 'ip_secret'`).get() as
      | { value: string }
      | undefined;
    if (row) return row.value;
    const secret = randomBytes(32).toString('hex');
    this.db.prepare(`INSERT INTO meta (key, value) VALUES ('ip_secret', ?)`).run(secret);
    return secret;
  }

  visibleMessages(now: number, limit = 200): PublicMessage[] {
    const cutoff = now - RETENTION_MS;
    const rows = this.db
      .prepare(
        `SELECT m.id, m.name, m.text, m.created_at AS createdAt,
                m.reply_to AS replyId, q.name AS replyName, q.text AS replyText,
                (q.id IS NOT NULL AND q.deleted = 0 AND q.hidden = 0 AND q.created_at > ?) AS replyVisible
           FROM messages m
           LEFT JOIN messages q ON q.id = m.reply_to
          WHERE m.deleted = 0 AND m.hidden = 0 AND m.created_at > ?
          ORDER BY m.id DESC
          LIMIT ?`,
      )
      .all(cutoff, cutoff, limit) as unknown as {
      id: number;
      name: string;
      text: string;
      createdAt: number;
      replyId: number | null;
      replyName: string | null;
      replyText: string | null;
      replyVisible: number;
    }[];

    return rows.reverse().map((r) => ({
      id: r.id,
      name: r.name,
      text: r.text,
      createdAt: r.createdAt,
      replyTo:
        r.replyId === null
          ? null
          : r.replyVisible
            ? { id: r.replyId, available: true, name: r.replyName ?? '', text: r.replyText ?? '' }
            : { id: r.replyId, available: false },
    }));
  }

  /** Gibt 0 zurück, wenn gepostet werden darf, sonst die Wartezeit in ms. */
  cooldownRemaining(ipHash: string, now: number): number {
    const row = this.db
      .prepare(`SELECT MAX(created_at) AS last FROM messages WHERE ip_hash = ?`)
      .get(ipHash) as { last: number | null };
    if (row.last === null) return 0;
    return Math.max(0, row.last + MESSAGE_COOLDOWN_MS - now);
  }

  insertMessage(name: string, text: string, ipHash: string, now: number, replyTo: number | null = null): PublicMessage {
    const result = this.db
      .prepare(`INSERT INTO messages (name, text, ip_hash, created_at, reply_to) VALUES (?, ?, ?, ?, ?)`)
      .run(name, text, ipHash, now, replyTo);
    this.revision++;
    return { id: Number(result.lastInsertRowid), name, text, createdAt: now };
  }

  /** Speichert die Meldung und blendet die Nachricht sofort aus. */
  reportMessage(messageId: number, reason: string, ipHash: string, now: number): ReportResult {
    const message = this.db
      .prepare(`SELECT id FROM messages WHERE id = ? AND deleted = 0 AND created_at > ?`)
      .get(messageId, now - RETENTION_MS);
    if (!message) return 'not-found';

    const recent = this.db
      .prepare(`SELECT COUNT(*) AS n FROM reports WHERE ip_hash = ? AND created_at > ?`)
      .get(ipHash, now - 60 * 60 * 1000) as { n: number };
    if (recent.n >= MAX_REPORTS_PER_HOUR) return 'rate-limited';

    this.db
      .prepare(`INSERT INTO reports (message_id, reason, ip_hash, created_at) VALUES (?, ?, ?, ?)`)
      .run(messageId, reason, ipHash, now);
    this.db.prepare(`UPDATE messages SET hidden = 1 WHERE id = ?`).run(messageId);
    this.revision++;
    return 'ok';
  }

  /** Admin-Übersicht: alle Nachrichten der letzten 24h, auch ausgeblendete, neueste zuerst. */
  adminMessages(now: number, limit = 300): AdminMessage[] {
    const rows = this.db
      .prepare(
        `SELECT m.id, m.name, m.text, m.created_at AS createdAt, m.hidden,
                (SELECT COUNT(*) FROM reports r WHERE r.message_id = m.id) AS reports
           FROM messages m
          WHERE m.deleted = 0 AND m.created_at > ?
          ORDER BY m.id DESC
          LIMIT ?`,
      )
      .all(now - RETENTION_MS, limit) as unknown as (PublicMessage & { hidden: number; reports: number })[];
    return rows.map((r) => ({ ...r, hidden: r.hidden === 1 }));
  }

  /** Admin blendet eine Nachricht direkt aus (ohne Meldung) oder wieder ein. */
  setHidden(messageId: number, hidden: boolean): boolean {
    const result = this.db.prepare(`UPDATE messages SET hidden = ? WHERE id = ?`).run(hidden ? 1 : 0, messageId);
    if (!hidden) {
      // Wieder eingeblendet = offene Meldungen sind erledigt
      this.db.prepare(`UPDATE reports SET resolved = 1 WHERE message_id = ? AND resolved = 0`).run(messageId);
    }
    if (Number(result.changes) > 0) this.revision++;
    return Number(result.changes) > 0;
  }

  /** Alle Nachrichten mit offenen (unbearbeiteten) Meldungen, für die Admin-Seite. */
  openReports(now: number): ReportedMessage[] {
    const messages = this.db
      .prepare(
        `SELECT DISTINCT m.id, m.name, m.text, m.created_at AS createdAt, m.hidden, m.deleted
           FROM messages m
           JOIN reports r ON r.message_id = m.id
          WHERE r.resolved = 0
          ORDER BY m.id DESC`,
      )
      .all() as unknown as (PublicMessage & { hidden: number; deleted: number })[];

    const reportsStmt = this.db.prepare(
      `SELECT id, reason, created_at AS createdAt
         FROM reports
        WHERE message_id = ? AND resolved = 0
        ORDER BY id`,
    );

    return messages.map((m) => ({
      ...m,
      hidden: m.hidden === 1,
      // auch noch nicht vom Aufräumjob erfasste, aber abgelaufene Nachrichten als gelöscht zeigen
      deleted: m.deleted === 1 || m.createdAt <= now - RETENTION_MS,
      reports: reportsStmt.all(m.id) as unknown as ReportedMessage['reports'],
    }));
  }

  /** Admin-Entscheidung: Meldungen schließen und Nachricht wieder einblenden oder ausgeblendet lassen. */
  resolveReports(messageId: number, unhide: boolean): boolean {
    const result = this.db
      .prepare(`UPDATE reports SET resolved = 1 WHERE message_id = ? AND resolved = 0`)
      .run(messageId);
    if (unhide) {
      this.db.prepare(`UPDATE messages SET hidden = 0 WHERE id = ?`).run(messageId);
      this.revision++;
    }
    return Number(result.changes) > 0;
  }

  /**
   * Läuft regelmäßig: Nachrichten älter als 24h werden auf deleted gesetzt und
   * der IP-Hash wird entfernt (auch bei Meldungen).
   */
  expireOld(now: number): { messages: number; reports: number } {
    const cutoff = now - RETENTION_MS;
    const m = this.db
      .prepare(
        `UPDATE messages SET deleted = 1, ip_hash = NULL
          WHERE created_at <= ? AND (deleted = 0 OR ip_hash IS NOT NULL)`,
      )
      .run(cutoff);
    const r = this.db
      .prepare(`UPDATE reports SET ip_hash = NULL WHERE created_at <= ? AND ip_hash IS NOT NULL`)
      .run(cutoff);
    if (Number(m.changes) > 0) this.revision++;
    return { messages: Number(m.changes), reports: Number(r.changes) };
  }

  /**
   * Läuft regelmäßig: Nachrichten älter als 48h werden samt Meldungen endgültig gelöscht.
   * Dank secure_delete werden die Inhalte in der Datei überschrieben; der Checkpoint
   * schreibt das Write-Ahead-Log zurück und leert es.
   */
  purgeOld(now: number): { messages: number; reports: number } {
    const cutoff = now - PURGE_MS;
    this.db.exec('BEGIN');
    try {
      // Zitate auf zu löschende Nachrichten lösen (die zitierenden Nachrichten sind zu diesem
      // Zeitpunkt längst ausgeblendet, weil man nur sichtbare Nachrichten zitieren kann)
      this.db
        .prepare(`UPDATE messages SET reply_to = NULL WHERE reply_to IN (SELECT id FROM messages WHERE created_at <= ?)`)
        .run(cutoff);
      const r = this.db
        .prepare(`DELETE FROM reports WHERE message_id IN (SELECT id FROM messages WHERE created_at <= ?)`)
        .run(cutoff);
      const m = this.db.prepare(`DELETE FROM messages WHERE created_at <= ?`).run(cutoff);
      this.db.exec('COMMIT');
      if (Number(m.changes) > 0) this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      return { messages: Number(m.changes), reports: Number(r.changes) };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  close(): void {
    this.db.close();
  }
}
