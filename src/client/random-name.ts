// Random made-up names for people who haven't chosen their own name (yet),
// matching the theme: adjective + insect + number, e.g. "Flinke Libelle 42" / "Swift Firefly 42".
// Generated only in the browser; it is only saved once the user does something themselves.

type Gender = 'm' | 'f' | 'n';

// Adjective stems; the ending depends on the noun's grammatical gender (Flinker Käfer, Flinke Biene, Flinkes Heupferd)
export const DE_ADJECTIVES = [
  'Flink', 'Sanft', 'Mutig', 'Leis', 'Fröhlich', 'Neugierig', 'Wild', 'Schlau',
  'Wach', 'Kühn', 'Flott', 'Keck', 'Stolz', 'Bunt', 'Frech', 'Ruhig',
];

export const DE_NOUNS: [string, Gender][] = [
  ['Falter', 'm'], ['Käfer', 'm'], ['Grashüpfer', 'm'], ['Zitronenfalter', 'm'], ['Wasserläufer', 'm'], ['Marienkäfer', 'm'],
  ['Libelle', 'f'], ['Biene', 'f'], ['Hummel', 'f'], ['Grille', 'f'], ['Motte', 'f'], ['Ameise', 'f'], ['Zikade', 'f'],
  ['Glühwürmchen', 'n'], ['Heupferd', 'n'],
];

export const EN_ADJECTIVES = [
  'Swift', 'Gentle', 'Brave', 'Quiet', 'Happy', 'Curious', 'Wild', 'Clever',
  'Lively', 'Bold', 'Cheerful', 'Sleepy', 'Sunny', 'Witty', 'Calm', 'Bright',
];

export const EN_NOUNS = [
  'Moth', 'Beetle', 'Firefly', 'Dragonfly', 'Bee', 'Bumblebee', 'Cricket', 'Ladybug',
  'Butterfly', 'Grasshopper', 'Cicada', 'Mantis', 'Ant', 'Damselfly',
];

const ENDING: Record<Gender, string> = { m: 'er', f: 'e', n: 'es' };

const pick = <T>(list: readonly T[], random: () => number): T => list[Math.floor(random() * list.length)]!;

export function germanName(adjective: string, noun: string, gender: Gender, number: number): string {
  return `${adjective}${ENDING[gender]} ${noun} ${number}`;
}

export function randomName(lang: 'de' | 'en', random: () => number = Math.random): string {
  const number = 10 + Math.floor(random() * 90); // 10–99
  if (lang === 'de') {
    const [noun, gender] = pick(DE_NOUNS, random);
    return germanName(pick(DE_ADJECTIVES, random), noun, gender, number);
  }
  return `${pick(EN_ADJECTIVES, random)} ${pick(EN_NOUNS, random)} ${number}`;
}
