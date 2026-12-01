import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ChatDb, MAX_REPORTS_PER_HOUR, PURGE_MS, RETENTION_MS } from '../src/server/db.ts';

const HOUR = 60 * 60 * 1000;

test('1-minute cooldown per IP hash', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  assert.equal(db.cooldownRemaining('a', t0), 0);
  db.insertMessage('A', 'hi', 'a', t0);
  assert.equal(db.cooldownRemaining('a', t0 + 30_000), 30_000);
  assert.equal(db.cooldownRemaining('a', t0 + 60_000), 0);
  assert.equal(db.cooldownRemaining('b', t0 + 1), 0); // other IP not affected
});

test('only messages from the last 24h are visible', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  db.insertMessage('A', 'alt', 'a', t0 - RETENTION_MS - 1);
  db.insertMessage('B', 'neu', 'b', t0);
  assert.deepEqual(db.visibleMessages(t0).map((m) => m.text), ['neu']);
});

test('after 24h: deleted flag set and IP hash gone, after 48h: permanently deleted', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const m = db.insertMessage('A', 'Text', 'hashA', t0);
  db.reportMessage(m.id, 'Spam', 'hashB', t0 + 1);

  // after 24h (+1 ms, because the report came 1 ms after the message)
  const after24h = t0 + RETENTION_MS + 1;
  assert.deepEqual(db.expireOld(after24h), { messages: 1, reports: 1 });
  assert.equal(db.cooldownRemaining('hashA', after24h), 0); // IP hash removed
  assert.equal(db.openReports(after24h)[0]?.deleted, true); // still there for the admin
  assert.deepEqual(db.purgeOld(after24h), { messages: 0, reports: 0 }); // not permanently deleted yet

  // after 48h
  assert.deepEqual(db.purgeOld(t0 + PURGE_MS), { messages: 1, reports: 1 });
  assert.deepEqual(db.openReports(t0 + PURGE_MS), []);
  assert.deepEqual(db.purgeOld(t0 + PURGE_MS), { messages: 0, reports: 0 });
});

test('permanent deletion also works when the deleted message is quoted', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const original = db.insertMessage('A', 'Original', 'a', t0);
  const reply = db.insertMessage('B', 'Antwort', 'b', t0 + HOUR, original.id);
  // original is 48h old, the reply is not yet
  assert.deepEqual(db.purgeOld(t0 + PURGE_MS + 1), { messages: 1, reports: 0 });
  assert.deepEqual(db.purgeOld(t0 + HOUR + PURGE_MS + 1), { messages: 1, reports: 0 });
  assert.equal(db.isVisible(reply.id, t0), false);
});

test('reporting hides immediately, reports per IP are limited', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const ids = Array.from({ length: MAX_REPORTS_PER_HOUR + 1 }, (_, i) => db.insertMessage('X', `m${i}`, `h${i}`, t0).id);
  assert.equal(db.reportMessage(ids[0]!, 'grund', 'reporter', t0), 'ok');
  assert.equal(db.visibleMessages(t0).some((m) => m.id === ids[0]), false);
  for (let i = 1; i < MAX_REPORTS_PER_HOUR; i++) db.reportMessage(ids[i]!, 'grund', 'reporter', t0);
  assert.equal(db.reportMessage(ids[MAX_REPORTS_PER_HOUR]!, 'grund', 'reporter', t0), 'rate-limited');
  assert.equal(db.reportMessage(999_999, 'grund', 'other', t0), 'not-found');
});

test('admin: unhide / hide directly', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const m = db.insertMessage('A', 'Text', 'a', t0);
  db.reportMessage(m.id, 'grund', 'b', t0);
  assert.equal(db.resolveReports(m.id, true), true);
  assert.equal(db.isVisible(m.id, t0), true);
  assert.deepEqual(db.openReports(t0), []);

  assert.equal(db.setHidden(m.id, true), true);
  assert.equal(db.isVisible(m.id, t0), false);
  assert.equal(db.adminMessages(t0)[0]?.hidden, true);
  assert.equal(db.setHidden(m.id, false), true);
  assert.equal(db.isVisible(m.id, t0), true);
  assert.equal(db.setHidden(424242, true), false);
});

test('admin: resolving without open reports changes nothing', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const m = db.insertMessage('A', 'Text', 'a', t0);
  db.reportMessage(m.id, 'grund', 'b', t0);
  assert.equal(db.resolveReports(m.id, false), true); // first admin: keep hidden
  const revision = db.revision;
  assert.equal(db.resolveReports(m.id, true), false); // second admin, stale page: unhide
  assert.equal(db.isVisible(m.id, t0), false);
  assert.equal(db.revision, revision);
});

test('quotes: text only while the original is visible', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const a = db.insertMessage('Alice', 'Original', 'a', t0);
  const b = db.insertMessage('Bob', 'Antwort', 'b', t0 + 1, a.id);
  const reply = () => db.visibleMessages(t0 + 2).find((m) => m.id === b.id)!.replyTo;
  assert.deepEqual(reply(), { id: a.id, available: true, name: 'Alice', text: 'Original' });
  db.reportMessage(a.id, 'grund', 'c', t0 + 2);
  assert.deepEqual(reply(), { id: a.id, available: false });
});

test('revision changes only on visible changes', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const r0 = db.revision;
  const m = db.insertMessage('A', 'x', 'a', t0);
  const r1 = db.revision;
  assert.notEqual(r1, r0);
  db.cooldownRemaining('a', t0);
  db.visibleMessages(t0);
  assert.equal(db.revision, r1); // reading changes nothing
  db.reportMessage(m.id, 'grund', 'b', t0);
  assert.notEqual(db.revision, r1);
  const r2 = db.revision;
  db.expireOld(t0 + RETENTION_MS);
  assert.notEqual(db.revision, r2);
});

test('global message statistics for the flood limit', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  db.insertMessage('A', 'old', 'a', t0 - 120_000);
  db.insertMessage('B', 'one', 'b', t0 - 30_000);
  db.insertMessage('C', 'two', 'c', t0 - 10_000);
  assert.deepEqual(db.recentMessageStats(t0 - 60_000), { count: 2, oldest: t0 - 30_000 });
  assert.deepEqual(db.recentMessageStats(t0), { count: 0, oldest: null });
});

test('migration:old database without reply_to gets extended', () => {
  const file = join(tmpdir(), `eintagsfliege-test-${process.pid}-${Date.now()}.db`);
  const t0 = Date.now();
  const raw = new DatabaseSync(file);
  raw.exec(`CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL DEFAULT '', text TEXT NOT NULL,
    ip_hash TEXT, created_at INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0);
    INSERT INTO messages (name, text, ip_hash, created_at) VALUES ('Alt', 'vor dem Update', 'x', ${t0});`);
  raw.close();
  try {
    const db = new ChatDb(file);
    const [old] = db.visibleMessages(t0 + 1);
    assert.equal(old?.text, 'vor dem Update');
    db.insertMessage('Neu', 'mit Zitat', 'y', t0 + 2, old!.id);
    assert.equal(db.visibleMessages(t0 + 3)[1]?.replyTo?.available, true);
    db.close();
  } finally {
    for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
  }
});
