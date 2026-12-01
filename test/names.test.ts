import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editDistance, isReservedName, normalizeName } from '../src/server/names.ts';

test('normalization: leetspeak, special characters, doubled letters, accents', () => {
  assert.equal(normalizeName('Adm1n'), 'admin');
  assert.equal(normalizeName('A.d.m.i.n'), 'admin');
  assert.equal(normalizeName('Addmiiin'), 'admin');
  assert.equal(normalizeName('Ädmín'), 'admin');
  assert.equal(normalizeName('🙂 Fach_schaft 🙂'), 'fachschaft');
});

test('normalization: Cyrillic / Greek lookalikes', () => {
  // "аdmin" with Cyrillic а, "Αdmin" with Greek Alpha
  assert.equal(normalizeName(String.fromCodePoint(0x430) + 'dmin'), 'admin');
  assert.equal(normalizeName(String.fromCodePoint(0x391) + 'dmin'), 'admin');
});

test('edit distance (with transpositions)', () => {
  assert.equal(editDistance('admin', 'admin'), 0);
  assert.equal(editDistance('amdin', 'admin'), 1); // transposition of adjacent letters
  assert.equal(editDistance('adnim', 'admin'), 2); // n and m not adjacent: 2 substitutions
  assert.equal(editDistance('admn', 'admin'), 1);
  assert.equal(editDistance('fachshaft', 'fachschaft'), 1);
});

test('blocked: reserved names and variants', () => {
  for (const name of [
    'Admin',
    'ADMIN',
    'adm1n',
    'A d m i n',
    'Der Admin',
    'Amdin',
    'Admim',
    'Administrator',
    'Moderator',
    'Moderat0r',
    'Fachschaft',
    'Fachshaft',
    'Fachschafft',
    'Fachschaft Informatik',
    'derFachshaft',
    'Eintagsfliege',
    'Mayfly',
    'May Fly',
    'Mayfly Chat',
    'Mayfli',
    'System',
    'Sistem',
    'Support-Team',
    String.fromCodePoint(0x430) + 'dmin',
  ]) {
    assert.equal(isReservedName(name), true, `${name} should be blocked`);
  }
});

test('allowed: normal names, including similar-sounding ones', () => {
  for (const name of ['Alice', 'Bob', 'Amin', 'Adrian', 'Damian', 'Admiral', 'Edmund', 'Simon', 'Mo', 'Anonym', 'Tester', '']) {
    assert.equal(isReservedName(name), false, `${name} should be allowed`);
  }
});

test('custom reserved names', () => {
  assert.equal(isReservedName('Andreas Burbach', ['andreas burbach']), true);
  assert.equal(isReservedName('Andreas Burbch', ['andreas burbach']), true);
  assert.equal(isReservedName('Andreas', ['andreas burbach']), false);
});
