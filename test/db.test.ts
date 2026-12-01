import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ChatDb, MAX_REPORTS_PER_HOUR, PURGE_MS, RETENTION_MS } from '../src/server/db.ts';

const HOUR = 60 * 60 * 1000;

test('1-Minuten-Sperre pro IP-Hash', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  assert.equal(db.cooldownRemaining('a', t0), 0);
  db.insertMessage('A', 'hi', 'a', t0);
  assert.equal(db.cooldownRemaining('a', t0 + 30_000), 30_000);
  assert.equal(db.cooldownRemaining('a', t0 + 60_000), 0);
  assert.equal(db.cooldownRemaining('b', t0 + 1), 0); // andere IP nicht betroffen
});

test('nur Nachrichten der letzten 24h sind sichtbar', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  db.insertMessage('A', 'alt', 'a', t0 - RETENTION_MS - 1);
  db.insertMessage('B', 'neu', 'b', t0);
  assert.deepEqual(db.visibleMessages(t0).map((m) => m.text), ['neu']);
});

test('nach 24h: deleted-Flag und IP-Hash weg, nach 48h: endgültig gelöscht', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const m = db.insertMessage('A', 'Text', 'hashA', t0);
  db.reportMessage(m.id, 'Spam', 'hashB', t0 + 1);

  // nach 24h (+1 ms, weil die Meldung 1 ms nach der Nachricht kam)
  const after24h = t0 + RETENTION_MS + 1;
  assert.deepEqual(db.expireOld(after24h), { messages: 1, reports: 1 });
  assert.equal(db.cooldownRemaining('hashA', after24h), 0); // IP-Hash entfernt
  assert.equal(db.openReports(after24h)[0]?.deleted, true); // für Admin noch da
  assert.deepEqual(db.purgeOld(after24h), { messages: 0, reports: 0 }); // noch nicht endgültig gelöscht

  // nach 48h
  assert.deepEqual(db.purgeOld(t0 + PURGE_MS), { messages: 1, reports: 1 });
  assert.deepEqual(db.openReports(t0 + PURGE_MS), []);
  assert.deepEqual(db.purgeOld(t0 + PURGE_MS), { messages: 0, reports: 0 });
});

test('endgültiges Löschen klappt auch bei Zitaten auf die gelöschte Nachricht', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const original = db.insertMessage('A', 'Original', 'a', t0);
  const reply = db.insertMessage('B', 'Antwort', 'b', t0 + HOUR, original.id);
  // Original ist 48h alt, Antwort noch nicht
  assert.deepEqual(db.purgeOld(t0 + PURGE_MS + 1), { messages: 1, reports: 0 });
  assert.deepEqual(db.purgeOld(t0 + HOUR + PURGE_MS + 1), { messages: 1, reports: 0 });
  assert.equal(db.isVisible(reply.id, t0), false);
});

test('Melden blendet sofort aus, Meldungen pro IP begrenzt', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const ids = Array.from({ length: MAX_REPORTS_PER_HOUR + 1 }, (_, i) => db.insertMessage('X', `m${i}`, `h${i}`, t0).id);
  assert.equal(db.reportMessage(ids[0]!, 'grund', 'reporter', t0), 'ok');
  assert.equal(db.visibleMessages(t0).some((m) => m.id === ids[0]), false);
  for (let i = 1; i < MAX_REPORTS_PER_HOUR; i++) db.reportMessage(ids[i]!, 'grund', 'reporter', t0);
  assert.equal(db.reportMessage(ids[MAX_REPORTS_PER_HOUR]!, 'grund', 'reporter', t0), 'rate-limited');
  assert.equal(db.reportMessage(999_999, 'grund', 'other', t0), 'not-found');
});

test('Admin: wieder einblenden / direkt ausblenden', () => {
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

test('Zitate: Text nur, solange das Original sichtbar ist', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const a = db.insertMessage('Alice', 'Original', 'a', t0);
  const b = db.insertMessage('Bob', 'Antwort', 'b', t0 + 1, a.id);
  const reply = () => db.visibleMessages(t0 + 2).find((m) => m.id === b.id)!.replyTo;
  assert.deepEqual(reply(), { id: a.id, available: true, name: 'Alice', text: 'Original' });
  db.reportMessage(a.id, 'grund', 'c', t0 + 2);
  assert.deepEqual(reply(), { id: a.id, available: false });
});

test('Revision ändert sich nur bei sichtbaren Änderungen', () => {
  const db = new ChatDb(':memory:');
  const t0 = Date.now();
  const r0 = db.revision;
  const m = db.insertMessage('A', 'x', 'a', t0);
  const r1 = db.revision;
  assert.notEqual(r1, r0);
  db.cooldownRemaining('a', t0);
  db.visibleMessages(t0);
  assert.equal(db.revision, r1); // Lesen ändert nichts
  db.reportMessage(m.id, 'grund', 'b', t0);
  assert.notEqual(db.revision, r1);
  const r2 = db.revision;
  db.expireOld(t0 + RETENTION_MS);
  assert.notEqual(db.revision, r2);
});

test('Migration: alte Datenbank ohne reply_to wird erweitert', () => {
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
