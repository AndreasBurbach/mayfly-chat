/**
 * Macht aus beliebiger Eingabe reinen Klartext.
 *
 * Angezeigt wird ohnehin nur per textContent, HTML wird also nie ausgeführt.
 * Zusätzlich entfernen wir hier Zeichen, mit denen man die Darstellung
 * manipulieren kann, ohne dass es nach "Code" aussieht.
 *
 * Die Zeichenklassen werden bewusst aus Zahlen gebaut, damit keine unsichtbaren
 * oder Zeilentrenner-Zeichen direkt im Quelltext stehen.
 */

type Range = number | [number, number];

function charClass(ranges: Range[]): string {
  const cp = (n: number): string => `\\u{${n.toString(16)}}`;
  return ranges.map((r) => (Array.isArray(r) ? `${cp(r[0])}-${cp(r[1])}` : cp(r))).join('');
}

// Unsichtbare Zeichen und Steuerzeichen für die Schreibrichtung (Bidi-Overrides,
// "Trojan Source"), Füllzeichen für leere Namen u.ä. ZWJ (0x200D) und
// Variation Selectors bleiben erhalten, die braucht man für Emojis.
const INVISIBLE = new RegExp(
  `[${charClass([
    0x00ad, // weiches Trennzeichen
    [0x115f, 0x1160], // Hangul-Füllzeichen
    [0x17b4, 0x17b5], // unsichtbare Khmer-Vokale
    0x180e, // mongolischer Vokaltrenner
    0x200b, // Zero Width Space
    [0x200e, 0x200f], // LTR/RTL-Marken
    [0x202a, 0x202e], // Bidi-Einbettungen und -Overrides
    [0x2060, 0x2064], // Word Joiner, unsichtbare Operatoren
    [0x2066, 0x206f], // Bidi-Isolates, veraltete Formatzeichen
    0x2800, // leeres Braille-Muster
    0x3164, // Hangul-Füllzeichen
    0xfeff, // BOM / Zero Width No-Break Space
    0xffa0, // Halfwidth-Hangul-Füllzeichen
    [0xfff9, 0xfffb], // Interlinear-Annotationen
  ])}]`,
  'gu',
);

// C0/C1-Steuerzeichen (außer Zeilenumbruch 0x0A, der wird separat behandelt)
const CONTROL = new RegExp(`[${charClass([[0x00, 0x09], [0x0b, 0x1f], [0x7f, 0x9f]])}]`, 'gu');

// Alle Arten von Zeilenumbruch: CRLF, CR, NEL, Line/Paragraph Separator
const NEWLINES = new RegExp(`\\r\\n?|[${charClass([0x85, 0x2028, 0x2029])}]`, 'gu');

// "Zalgo"-Text: beliebig viele übereinandergestapelte Akzente. Wir erlauben höchstens 4 am Stück.
const MAX_COMBINING_MARKS = 4;
const MARK_RUN = new RegExp(`(\\p{M}{${MAX_COMBINING_MARKS}})\\p{M}+`, 'gu');

export function toPlainText(input: string, multiline: boolean): string {
  let text = input
    .normalize('NFC')
    .replace(NEWLINES, '\n')
    .replace(/\t/g, ' ')
    .replace(INVISIBLE, '')
    .replace(CONTROL, '')
    .replace(MARK_RUN, '$1');

  text = multiline ? text.replace(/\n{3,}/g, '\n\n') : text.replace(/\n+/g, ' ');
  return text.trim();
}
