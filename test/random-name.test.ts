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

// All possible names (with the longest number), so that no random name is ever rejected
const allGerman = DE_ADJECTIVES.flatMap((a) => DE_NOUNS.map(([noun, gender]) => germanName(a, noun, gender, 99)));
const allEnglish = EN_ADJECTIVES.flatMap((a) => EN_NOUNS.map((noun) => `${a} ${noun} 99`));

test('random names: correct German endings', () => {
  assert.equal(germanName('Flink', 'Käfer', 'm', 42), 'Flinker Käfer 42');
  assert.equal(germanName('Flink', 'Libelle', 'f', 42), 'Flinke Libelle 42');
  assert.equal(germanName('Flink', 'Heupferd', 'n', 42), 'Flinkes Heupferd 42');
});

test('random names: fit in the name field and are never reserved', () => {
  for (const name of [...allGerman, ...allEnglish]) {
    assert.ok([...name].length <= MAX_NAME, `${name} is too long`);
    assert.equal(isReservedName(name, DEFAULT_RESERVED_NAMES), false, `${name} would be reserved`);
  }
});

test('random names: format per language', () => {
  assert.match(randomName('de'), /^\p{L}+ \p{L}+ [1-9]\d$/u);
  assert.match(randomName('en'), /^[A-Z][a-z]+ [A-Z][a-z]+ [1-9]\d$/);
  // same random numbers -> same name
  const fixed = () => 0;
  assert.equal(randomName('en', fixed), randomName('en', fixed));
});
