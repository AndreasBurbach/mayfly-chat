/**
 * Reservierte Namen: Niemand soll sich als "Admin", "Fachschaft" o.ä. ausgeben
 * können, auch nicht mit Tricks wie "Adm1n", "A.d.m.i.n", "Addmiin",
 * "Fachshaft" oder kyrillischen Doppelgänger-Buchstaben.
 *
 * Vorgehen:
 * 1. Namen normalisieren (Kleinbuchstaben, Akzente weg, Doppelgänger- und
 *    Leetspeak-Zeichen ersetzen, alles außer a–z entfernen, doppelte Buchstaben zusammenfassen)
 * 2. Gesperrt, wenn ein reserviertes Wort darin vorkommt
 * 3. ... oder der ganze Name ihm sehr ähnlich ist (Damerau-Levenshtein-Distanz,
 *    also wie viele Buchstaben man ändern/einfügen/löschen/vertauschen muss)
 * 4. Bei langen Wörtern (ab 8 Buchstaben) auch ähnliche Teilstücke ("derFachshaft")
 */

export const DEFAULT_RESERVED_NAMES = [
  'admin',
  'administrator',
  'moderator',
  'moderation',
  'fachschaft',
  'eintagsfliege',
  'mayfly',
  'system',
  'support',
  'offiziell',
  'official',
];

// Zeichen, die wie lateinische Buchstaben aussehen (Kyrillisch, Griechisch, ...)
const LOOKALIKES: Record<string, string> = {
  а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x',
  і: 'i', ї: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ԛ: 'q', ԝ: 'w', ɑ: 'a', ɡ: 'g', ı: 'i', ł: 'l', ø: 'o', ß: 'ss',
  α: 'a', β: 'b', ε: 'e', η: 'n', ι: 'i', κ: 'k', μ: 'u', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x',
};

// Leetspeak & Sonderzeichen, die Buchstaben ersetzen sollen
const LEET: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '6': 'g', '7': 't', '8': 'b', '9': 'g',
  '@': 'a', '$': 's', '!': 'i', '|': 'i', '€': 'e',
};

export function normalizeName(name: string): string {
  const mapped = [...name.normalize('NFKD').toLowerCase()]
    .map((ch) => LOOKALIKES[ch] ?? LEET[ch] ?? ch)
    .join('');
  return mapped
    .replace(/\p{M}/gu, '') // Akzente (nach NFKD eigene Zeichen)
    .replace(/[^a-z]/g, '') // Leerzeichen, Punkte, Unterstriche, Emojis, ...
    .replace(/(.)\1+/g, '$1'); // "Addmiin" -> "admin"
}

/** Optimal-String-Alignment-Distanz (Levenshtein + Vertauschen benachbarter Buchstaben). */
export function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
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
    // Kurze Wörter: nur 1 Fehler und nicht kürzer als das Wort,
    // sonst träfe es echte Namen (z.B. "Amin" ist 1 Schritt von "admin" entfernt).
    return distance <= 1 && candidate.length >= word.length;
  }
  if (word.length <= 7) return distance <= 1;
  return distance <= 2;
}

export function isReservedName(name: string, reserved: readonly string[] = DEFAULT_RESERVED_NAMES): boolean {
  const candidate = normalizeName(name);
  if (!candidate) return false;

  for (const raw of reserved) {
    const word = normalizeName(raw);
    if (!word) continue;
    if (candidate.includes(word)) return true;
    if (isSimilar(candidate, word)) return true;

    // Lange Wörter auch als ähnliches Teilstück erkennen ("derfachshaft")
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
