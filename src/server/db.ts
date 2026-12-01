import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** Messages are visible for 24 hours, after that they are marked as deleted. */
export const RETENTION_MS = 24 * 60 * 60 * 1000;
/** After 48 hours, messages (and their reports) are permanently deleted from the database. */
export const PURGE_MS = 48 * 60 * 60 * 1000;
/** One message per minute per IP (or IPv6 /64 network). */
export const MESSAGE_COOLDOWN_MS = 60 * 1000;
/** Against report spam: at most this many reports per IP per hour. */
export const MAX_REPORTS_PER_HOUR = 10;

/**
 * Quoted message. Text and name are only included while the original itself is
 * visible. If it is reported/hidden or older than 24h, it only contains
 * available: false, so hidden content cannot keep being shown via quotes.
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

/** Message in the admin overview (last 24h, visible and hidden). */
export interface AdminMessage extends PublicMessage {
  hidden: boolean;
  reports: number;
}

export class ChatDb {
  private readonly db: DatabaseSync;

  /**
   * Changes with every modification that affects the visible list. Clients send
   * the last number they saw and only get the full list when something has changed.
   * Initial value = start time, so everyone reloads after a restart.
   */
  revision = Date.now();

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA secure_delete = ON; -- deleted data is overwritten in the file, not just freed

      CREATE TABLE IF NOT EXISTS meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        name       TEXT    NOT NULL DEFAULT '',
        text       TEXT    NOT NULL,
        ip_hash    TEXT,               -- set to NULL after 24h
        created_at INTEGER NOT NULL,   -- Unix time in ms
        hidden     INTEGER NOT NULL DEFAULT 0,  -- 1 = reported / hidden
        deleted    INTEGER NOT NULL DEFAULT 0   -- 1 = older than 24h
      );
      CREATE INDEX IF NOT EXISTS idx_messages_ip      ON messages (ip_hash, created_at);
      CREATE INDEX IF NOT EXISTS idx_messages_visible ON messages (deleted, hidden, created_at);
      CREATE INDEX IF NOT EXISTS idx_messages_created ON messages (created_at);

      CREATE TABLE IF NOT EXISTS reports (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id INTEGER NOT NULL REFERENCES messages (id),
        reason     TEXT    NOT NULL,
        ip_hash    TEXT,               -- set to NULL after 24h
        created_at INTEGER NOT NULL,
        resolved   INTEGER NOT NULL DEFAULT 0  -- 1 = handled by an admin
      );
      CREATE INDEX IF NOT EXISTS idx_reports_open ON reports (resolved, message_id);
      CREATE INDEX IF NOT EXISTS idx_reports_ip   ON reports (ip_hash, created_at);
    `);
    this.migrate();
  }

  /** Add columns that do not exist yet in older databases. */
  private migrate(): void {
    const columns = this.db.prepare(`PRAGMA table_info(messages)`).all() as { name: string }[];
    if (!columns.some((c) => c.name === 'reply_to')) {
      // Which message this one refers to (quote), otherwise NULL
      this.db.exec(`ALTER TABLE messages ADD COLUMN reply_to INTEGER REFERENCES messages (id)`);
    }
  }

  /** Is the message currently visible to everyone (not reported, not older than 24h)? */
  isVisible(messageId: number, now: number): boolean {
    return !!this.db
      .prepare(`SELECT 1 FROM messages WHERE id = ? AND deleted = 0 AND hidden = 0 AND created_at > ?`)
      .get(messageId, now - RETENTION_MS);
  }

  /** Secret key for hashing IP addresses, generated on first start. */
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

    return rows.reverse().map((r) => {
      let replyTo: QuotedMessage | null = null;
      if (r.replyId !== null) {
        replyTo = r.replyVisible
          ? { id: r.replyId, available: true, name: r.replyName ?? '', text: r.replyText ?? '' }
          : { id: r.replyId, available: false };
      }
      return { id: r.id, name: r.name, text: r.text, createdAt: r.createdAt, replyTo };
    });
  }

  /** Returns 0 if posting is allowed, otherwise the wait time in ms. */
  cooldownRemaining(ipHash: string, now: number): number {
    const row = this.db
      .prepare(`SELECT MAX(created_at) AS last FROM messages WHERE ip_hash = ?`)
      .get(ipHash) as { last: number | null };
    if (row.last === null) return 0;
    return Math.max(0, row.last + MESSAGE_COOLDOWN_MS - now);
  }

  /** How many messages were written since `since` by everyone together, and when the oldest of them was. */
  recentMessageStats(since: number): { count: number; oldest: number | null } {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS count, MIN(created_at) AS oldest FROM messages WHERE created_at > ?`)
      .get(since) as { count: number; oldest: number | null };
    return { count: Number(row.count), oldest: row.oldest === null ? null : Number(row.oldest) };
  }

  insertMessage(name: string, text: string, ipHash: string, now: number, replyTo: number | null = null): PublicMessage {
    const result = this.db
      .prepare(`INSERT INTO messages (name, text, ip_hash, created_at, reply_to) VALUES (?, ?, ?, ?, ?)`)
      .run(name, text, ipHash, now, replyTo);
    this.revision++;
    return { id: Number(result.lastInsertRowid), name, text, createdAt: now };
  }

  /** Stores the report and hides the message immediately. */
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

  /** Admin overview: all messages from the last 24h, including hidden ones, newest first. */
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

  /** Admin hides a message directly (without a report) or unhides it. */
  setHidden(messageId: number, hidden: boolean): boolean {
    const result = this.db.prepare(`UPDATE messages SET hidden = ? WHERE id = ?`).run(hidden ? 1 : 0, messageId);
    if (!hidden) {
      // Unhidden = open reports are resolved
      this.db.prepare(`UPDATE reports SET resolved = 1 WHERE message_id = ? AND resolved = 0`).run(messageId);
    }
    const changed = Number(result.changes) > 0;
    if (changed) this.revision++;
    return changed;
  }

  /** All messages with open (unhandled) reports, for the admin page. */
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
      // also show expired messages that the cleanup job has not processed yet as deleted
      deleted: m.deleted === 1 || m.createdAt <= now - RETENTION_MS,
      reports: reportsStmt.all(m.id) as unknown as ReportedMessage['reports'],
    }));
  }

  /** Admin decision: close the reports and either unhide the message or keep it hidden. */
  resolveReports(messageId: number, unhide: boolean): boolean {
    const result = this.db
      .prepare(`UPDATE reports SET resolved = 1 WHERE message_id = ? AND resolved = 0`)
      .run(messageId);
    const resolved = Number(result.changes) > 0;
    if (resolved && unhide) {
      this.db.prepare(`UPDATE messages SET hidden = 0 WHERE id = ?`).run(messageId);
      this.revision++;
    }
    return resolved;
  }

  /**
   * Runs periodically: messages older than 24h are marked as deleted and
   * their IP hash is removed (for reports too).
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
   * Runs periodically: messages older than 48h are permanently deleted along with their reports.
   * Thanks to secure_delete the content is overwritten in the file; the checkpoint
   * writes the write-ahead log back and empties it.
   */
  purgeOld(now: number): { messages: number; reports: number } {
    const cutoff = now - PURGE_MS;
    this.db.exec('BEGIN');
    try {
      // Detach quotes pointing to messages about to be deleted (the quoting messages are long
      // hidden by then, because only visible messages can be quoted)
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
