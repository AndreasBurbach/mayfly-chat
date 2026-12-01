import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editDistance, isReservedName, normalizeName } from '../src/server/names.ts';

test('Normalisierung: Leetspeak, Sonderzeichen, Doppelbuchstaben, Akzente', () => {
  assert.equal(normalizeName('Adm1n'), 'admin');
  assert.equal(normalizeName('A.d.m.i.n'), 'admin');
  assert.equal(normalizeName('Addmiiin'), 'admin');
  assert.equal(normalizeName('Ädmín'), 'admin');
  assert.equal(normalizeName('🙂 Fach_schaft 🙂'), 'fachschaft');
});

test('Normalisierung: kyrillische / griechische Doppelgänger', () => {
  // "аdmin" mit kyrillischem а, "Αdmin" mit griechischem Alpha
  assert.equal(normalizeName(String.fromCodePoint(0x430) + 'dmin'), 'admin');
  assert.equal(normalizeName(String.fromCodePoint(0x391) + 'dmin'), 'admin');
});

test('Wortabstand (mit Vertauschungen)', () => {
  assert.equal(editDistance('admin', 'admin'), 0);
  assert.equal(editDistance('amdin', 'admin'), 1); // Vertauschung benachbarter Buchstaben
  assert.equal(editDistance('adnim', 'admin'), 2); // n und m nicht benachbart: 2 Ersetzungen
  assert.equal(editDistance('admn', 'admin'), 1);
  assert.equal(editDistance('fachshaft', 'fachschaft'), 1);
});

test('gesperrt: reservierte Namen und Varianten', () => {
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
    assert.equal(isReservedName(name), true, `${name} sollte gesperrt sein`);
  }
});

test('erlaubt: normale Namen, auch ähnlich klingende', () => {
  for (const name of ['Alice', 'Bob', 'Amin', 'Adrian', 'Damian', 'Admiral', 'Edmund', 'Simon', 'Mo', 'Anonym', 'Tester', '']) {
    assert.equal(isReservedName(name), false, `${name} sollte erlaubt sein`);
  }
});

test('eigene reservierte Namen', () => {
  assert.equal(isReservedName('Andreas Burbach', ['andreas burbach']), true);
  assert.equal(isReservedName('Andreas Burbch', ['andreas burbach']), true);
  assert.equal(isReservedName('Andreas', ['andreas burbach']), false);
});
