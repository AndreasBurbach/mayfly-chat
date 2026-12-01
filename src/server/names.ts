/**
 * Reserved names: nobody should be able to pose as "Admin" or the like,
 * not even with tricks such as "Adm1n", "A.d.m.i.n", "Addmiin",
 * or Cyrillic lookalike letters.
 *
 * Approach:
 * 1. Normalize the name (lowercase, strip accents, replace lookalike and
 *    leetspeak characters, remove everything except a–z, collapse doubled letters)
 * 2. Blocked if the name or one of its words starts or ends with a reserved word
 *    ("Der Admin", "AdminBob", "Support-Team"), but not if it is only inside a word ("Badminton")
 * 3. ... or if the whole name is very similar to one (Damerau-Levenshtein distance,
 *    i.e. how many letters have to be changed/inserted/deleted/swapped)
 * 4. For long words (8+ letters), similar substrings as well
 */

export const DEFAULT_RESERVED_NAMES = [
  'admin',
  'administrator',
  'moderator',
  'moderation',
  'eintagsfliege',
  'mayfly',
  'system',
  'support',
  'offiziell',
  'official',
];

// Characters that look like Latin letters (Cyrillic, Greek, ...)
const LOOKALIKES: Record<string, string> = {
  а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x',
  і: 'i', ї: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ԛ: 'q', ԝ: 'w', ɑ: 'a', ɡ: 'g', ı: 'i', ł: 'l', ø: 'o', ß: 'ss',
  α: 'a', β: 'b', ε: 'e', η: 'n', ι: 'i', κ: 'k', μ: 'u', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x',
};

// Leetspeak & special characters used in place of letters
const LEET: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '6': 'g', '7': 't', '8': 'b', '9': 'g',
  '@': 'a', '$': 's', '!': 'i', '|': 'i', '€': 'e',
};

export function normalizeName(name: string): string {
  const mapped = [...name.normalize('NFKD').toLowerCase()]
    .map((ch) => LOOKALIKES[ch] ?? LEET[ch] ?? ch)
    .join('');
  return mapped
    .replace(/\p{M}/gu, '') // accents (separate characters after NFKD)
    .replace(/[^a-z]/g, '') // spaces, dots, underscores, emojis, ...
    .replace(/(.)\1+/g, '$1'); // "Addmiin" -> "admin"
}

/** Optimal string alignment distance (Levenshtein + transposition of adjacent letters). */
export function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i++) d[i]![0] = i;
  for (let j = 0; j < cols; j++) d[0]![j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, d[i - 2]![j - 2]! + 1);
      }
      d[i]![j] = best;
    }
  }
  return d[a.length]![b.length]!;
}

function isSimilar(candidate: string, word: string): boolean {
  const distance = editDistance(candidate, word);
  if (word.length <= 5) {
    // Short words: only 1 error and not shorter than the word,
    // otherwise real names would match (e.g. "Amin" is 1 step away from "admin").
    return distance <= 1 && candidate.length >= word.length;
  }
  if (word.length <= 7) return distance <= 1;
  return distance <= 2;
}

/** Words of the name, split at spaces, "_" and "-" and at camelCase boundaries ("AdminBob"). */
function nameWords(name: string): string[] {
  return name
    .split(/[\s_-]+|(?<=\p{Ll})(?=\p{Lu})/u)
    .map(normalizeName)
    .filter(Boolean);
}

export function isReservedName(name: string, reserved: readonly string[] = DEFAULT_RESERVED_NAMES): boolean {
  const candidate = normalizeName(name);
  if (!candidate) return false;
  const parts = [candidate, ...nameWords(name)];

  for (const raw of reserved) {
    const word = normalizeName(raw);
    if (!word) continue;
    if (parts.some((part) => part.startsWith(word) || part.endsWith(word) || isSimilar(part, word))) return true;

    // Also detect long words as a similar substring
    if (word.length >= 8) {
      for (let len = word.length - 1; len <= word.length + 1; len++) {
        for (let start = 0; start + len <= candidate.length; start++) {
          if (editDistance(candidate.slice(start, start + len), word) <= 1) return true;
        }
      }
    }
  }
  return false;
}
