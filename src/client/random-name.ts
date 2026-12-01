// Zufällige Fantasienamen für Leute, die (noch) keinen eigenen Namen gewählt haben,
// passend zum Thema: Adjektiv + Insekt + Zahl, z.B. "Flinke Libelle 42" / "Swift Firefly 42".
// Wird nur im Browser erzeugt; gespeichert wird er erst, wenn man selbst etwas tut.

type Gender = 'm' | 'f' | 'n';

// Adjektiv-Stämme; die Endung hängt vom Geschlecht des Nomens ab (Flinker Käfer, Flinke Biene, Flinkes Heupferd)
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
