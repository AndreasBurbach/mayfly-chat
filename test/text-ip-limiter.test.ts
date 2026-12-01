import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPlainText } from '../src/server/text.ts';
import { hashIp, normalizeIp } from '../src/server/ip.ts';
import { FailureLimiter } from '../src/server/limiter.ts';

const cp = (...codes: number[]) => String.fromCodePoint(...codes);

test('Klartext: unsichtbare Zeichen und Bidi-Overrides werden entfernt', () => {
  assert.equal(toPlainText('abc' + cp(0x202e) + 'evil' + cp(0x202c), true), 'abcevil');
  assert.equal(toPlainText('a' + cp(0x200b) + 'b' + cp(0xfeff) + 'c', true), 'abc');
  assert.equal(toPlainText(cp(0x3164, 0x2800, 0x200b), false), '');
});

test('Klartext: Zalgo wird gekürzt, normale Akzente und Emojis bleiben', () => {
  const zalgo = 'Z' + cp(0x301, 0x302, 0x303, 0x304, 0x305, 0x306, 0x307, 0x308).repeat(5);
  assert.equal([...toPlainText(zalgo, true)].length, 5);
  assert.equal(toPlainText('Gru' + cp(0x308) + 'ße', true), 'Grüße');
  const emojis = '👨‍👩‍👧 ❤️ 👍🏽 1️⃣';
  assert.equal(toPlainText(emojis, true), emojis);
});

test('Klartext: Zeilenumbrüche', () => {
  assert.equal(toPlainText('a\r\n\r\n\r\n\r\nb', true), 'a\n\nb');
  assert.equal(toPlainText('Max\nMuster\tmann', false), 'Max Muster mann');
  assert.equal(toPlainText('<b>HTML</b>', true), '<b>HTML</b>'); // bleibt Text
});

test('IP: IPv4 bleibt, IPv6 wird auf /64 gekürzt, Hash ist stabil', () => {
  assert.equal(normalizeIp('::ffff:1.2.3.4'), '1.2.3.4');
  assert.equal(normalizeIp('2001:db8:abcd:12:1:2:3:4'), '2001:db8:abcd:12::/64');
  assert.equal(normalizeIp('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(hashIp('1.2.3.4', 's'), hashIp('1.2.3.4', 's'));
  assert.notEqual(hashIp('1.2.3.4', 's'), hashIp('1.2.3.4', 't'));
});

test('Fehlversuch-Drossel', () => {
  const limiter = new FailureLimiter(3, 1000);
  for (let i = 0; i < 3; i++) {
    assert.equal(limiter.retryAfterMs('ip', 100), 0);
    limiter.fail('ip', 100);
  }
  assert.equal(limiter.retryAfterMs('ip', 100), 1000);
  assert.equal(limiter.retryAfterMs('other', 100), 0);
  assert.equal(limiter.retryAfterMs('ip', 1101), 0); // Fenster abgelaufen
  limiter.fail('ip', 2000);
  limiter.reset('ip');
  assert.equal(limiter.retryAfterMs('ip', 2000), 0);
});
