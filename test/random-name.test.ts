import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DE_ADJECTIVES,
  DE_NOUNS,
  EN_ADJECTIVES,
  EN_NOUNS,
  germanName,
  randomName,
} from '../src/client/random-name.ts';
import { DEFAULT_RESERVED_NAMES, isReservedName } from '../src/server/names.ts';

const MAX_NAME = 30;

// Alle möglichen Namen (mit der längsten Zahl), damit kein Zufallsname je abgelehnt wird
const allGerman = DE_ADJECTIVES.flatMap((a) => DE_NOUNS.map(([noun, gender]) => germanName(a, noun, gender, 99)));
const allEnglish = EN_ADJECTIVES.flatMap((a) => EN_NOUNS.map((noun) => `${a} ${noun} 99`));

test('Zufallsnamen: richtige deutsche Endungen', () => {
  assert.equal(germanName('Flink', 'Käfer', 'm', 42), 'Flinker Käfer 42');
  assert.equal(germanName('Flink', 'Libelle', 'f', 42), 'Flinke Libelle 42');
  assert.equal(germanName('Flink', 'Heupferd', 'n', 42), 'Flinkes Heupferd 42');
});

test('Zufallsnamen: passen ins Namensfeld und sind nie reserviert', () => {
  for (const name of [...allGerman, ...allEnglish]) {
    assert.ok([...name].length <= MAX_NAME, `${name} ist zu lang`);
    assert.equal(isReservedName(name, DEFAULT_RESERVED_NAMES), false, `${name} wäre reserviert`);
  }
});

test('Zufallsnamen: Format je Sprache', () => {
  assert.match(randomName('de'), /^\p{L}+ \p{L}+ [1-9]\d$/u);
  assert.match(randomName('en'), /^[A-Z][a-z]+ [A-Z][a-z]+ [1-9]\d$/);
  // gleiche Zufallszahlen -> gleicher Name
  const fixed = () => 0;
  assert.equal(randomName('en', fixed), randomName('en', fixed));
});
