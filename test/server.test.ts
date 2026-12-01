// Starts the real server with a throwaway database and tests it over HTTP.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const PORT = 40000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = 'test-passwort';
const dir = mkdtempSync(join(tmpdir(), 'eintagsfliege-'));
let server: ChildProcess;

before(async () => {
  server = spawn(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', resolve(import.meta.dirname, '../src/server/main.ts')],
    { env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 'chat.db'), ADMIN_PASSWORD: ADMIN }, stdio: 'pipe' },
  );
  // wait until the server is listening
  await new Promise<void>((ok, fail) => {
    const timer = setTimeout(() => fail(new Error('Server did not start')), 10_000);
    server.stdout!.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('running on')) {
        clearTimeout(timer);
        ok();
      }
    });
    server.on('exit', (code) => fail(new Error(`Server exited (${code})`)));
  });
});

after(async () => {
  const exited = new Promise((ok) => server.once('exit', ok));
  server.kill();
  await exited; // only once the server has released the database file (important on Windows)
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('sending, cooldown and fetching only on changes', async () => {
  const first = await (await fetch(`${BASE}/api/messages`)).json();
  assert.deepEqual(first.messages, []);

  const sent = await post('/api/messages', { name: 'Alice', text: 'Hallo' });
  assert.equal(sent.status, 201);

  const blocked = await post('/api/messages', { text: 'gleich nochmal' });
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).code, 'rate_limited');

  const changed = await (await fetch(`${BASE}/api/messages?rev=${first.rev}`)).json();
  assert.equal(changed.messages.length, 1);
  assert.ok(changed.retryAfter > 0);

  const unchanged = await (await fetch(`${BASE}/api/messages?rev=${changed.rev}`)).json();
  assert.equal(unchanged.unchanged, true);
  assert.equal(unchanged.messages, undefined);
});

test('reserved names are rejected', async () => {
  const res = await post('/api/messages', { name: 'Adm1n', text: 'Ich bin offiziell' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'name_reserved');
});

test('security headers and static files', async () => {
  const res = await fetch(`${BASE}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.equal((await fetch(`${BASE}/manifest.webmanifest`)).headers.get('content-type'), 'application/manifest+json');
  assert.equal((await fetch(`${BASE}/..%2f..%2fpackage.json`)).status, 404);
});

test('search engines: API is not indexed, sitemap is served', async () => {
  const api = await fetch(`${BASE}/api/messages`);
  assert.match(api.headers.get('x-robots-tag') ?? '', /noindex/);
  await api.arrayBuffer();
  const sitemap = await fetch(`${BASE}/sitemap.xml`);
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get('content-type') ?? '', /xml/);
  assert.match(await sitemap.text(), /hreflang="de"/);
  // Without JavaScript the home page is in English and contains real text
  const html = await (await fetch(`${BASE}/`)).text();
  assert.match(html, /<html lang="en">/);
  assert.match(html, /The chat that forgets everything after 24 hours\./);
});

test('static files: ETag, unchanged -> 304 without body', async () => {
  const first = await fetch(`${BASE}/style.css`);
  const etag = first.headers.get('etag');
  assert.ok(etag);
  await first.arrayBuffer();
  const again = await fetch(`${BASE}/style.css`, { headers: { 'If-None-Match': etag } });
  assert.equal(again.status, 304);
  assert.equal((await again.arrayBuffer()).byteLength, 0);
});

test('admin: correct password works, locked after 5 failed attempts', async () => {
  const ok = await fetch(`${BASE}/api/admin/messages`, { headers: { Authorization: `Bearer ${ADMIN}` } });
  assert.equal(ok.status, 200);

  for (let i = 0; i < 5; i++) {
    const wrong = await fetch(`${BASE}/api/admin/messages`, { headers: { Authorization: 'Bearer falsch' } });
    assert.equal(wrong.status, 401);
  }
  const locked = await fetch(`${BASE}/api/admin/messages`, { headers: { Authorization: `Bearer ${ADMIN}` } });
  assert.equal(locked.status, 429); // even the correct password is rejected during the lockout
  assert.equal((await locked.json()).code, 'admin_locked');
});
