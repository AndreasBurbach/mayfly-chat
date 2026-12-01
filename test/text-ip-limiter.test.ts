import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPlainText } from '../src/server/text.ts';
import { hashIp, normalizeIp } from '../src/server/ip.ts';
import { FailureLimiter } from '../src/server/limiter.ts';

const cp = (...codes: number[]) => String.fromCodePoint(...codes);

test('plain text: invisible characters and bidi overrides are removed', () => {
  assert.equal(toPlainText('abc' + cp(0x202e) + 'evil' + cp(0x202c), true), 'abcevil');
  assert.equal(toPlainText('a' + cp(0x200b) + 'b' + cp(0xfeff) + 'c', true), 'abc');
  assert.equal(toPlainText(cp(0x3164, 0x2800, 0x200b), false), '');
});

test('plain text: Zalgo is trimmed, normal accents and emojis stay', () => {
  const zalgo = 'Z' + cp(0x301, 0x302, 0x303, 0x304, 0x305, 0x306, 0x307, 0x308).repeat(5);
  assert.equal([...toPlainText(zalgo, true)].length, 5);
  assert.equal(toPlainText('Gru' + cp(0x308) + 'ße', true), 'Grüße');
  const emojis = '👨‍👩‍👧 ❤️ 👍🏽 1️⃣';
  assert.equal(toPlainText(emojis, true), emojis);
});

test('plain text: line breaks', () => {
  assert.equal(toPlainText('a\r\n\r\n\r\n\r\nb', true), 'a\n\nb');
  assert.equal(toPlainText('Max\nMuster\tmann', false), 'Max Muster mann');
  assert.equal(toPlainText('<b>HTML</b>', true), '<b>HTML</b>'); // stays text
});

test('IP: IPv4 stays, IPv6 is truncated to /64, hash is stable', () => {
  assert.equal(normalizeIp('::ffff:1.2.3.4'), '1.2.3.4');
  assert.equal(normalizeIp('2001:db8:abcd:12:1:2:3:4'), '2001:db8:abcd:12::/64');
  assert.equal(normalizeIp('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(hashIp('1.2.3.4', 's'), hashIp('1.2.3.4', 's'));
  assert.notEqual(hashIp('1.2.3.4', 's'), hashIp('1.2.3.4', 't'));
});

test('failed-attempt limiter', () => {
  const limiter = new FailureLimiter(3, 1000);
  for (let i = 0; i < 3; i++) {
    assert.equal(limiter.retryAfterMs('ip', 100), 0);
    limiter.fail('ip', 100);
  }
  assert.equal(limiter.retryAfterMs('ip', 100), 1000);
  assert.equal(limiter.retryAfterMs('other', 100), 0);
  assert.equal(limiter.retryAfterMs('ip', 1101), 0); // window expired
  limiter.fail('ip', 2000);
  limiter.reset('ip');
  assert.equal(limiter.retryAfterMs('ip', 2000), 0);
});
