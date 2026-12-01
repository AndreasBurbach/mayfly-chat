/**
 * Turns arbitrary input into plain text.
 *
 * Display only ever uses textContent anyway, so HTML is never executed.
 * On top of that, we remove characters here that can be used to manipulate
 * the rendering without looking like "code".
 *
 * The character classes are deliberately built from numbers so that no invisible
 * or line separator characters appear directly in the source code.
 */

type Range = number | [number, number];

function charClass(ranges: Range[]): string {
  const cp = (n: number): string => `\\u{${n.toString(16)}}`;
  return ranges.map((r) => (Array.isArray(r) ? `${cp(r[0])}-${cp(r[1])}` : cp(r))).join('');
}

// Invisible characters and text direction control characters (bidi overrides,
// "Trojan Source"), filler characters for blank names and the like. ZWJ (0x200D) and
// variation selectors are kept, they are needed for emojis.
const INVISIBLE = new RegExp(
  `[${charClass([
    0x00ad, // soft hyphen
    [0x115f, 0x1160], // Hangul filler
    [0x17b4, 0x17b5], // invisible Khmer vowels
    0x180e, // Mongolian vowel separator
    0x200b, // Zero Width Space
    [0x200e, 0x200f], // LTR/RTL marks
    [0x202a, 0x202e], // bidi embeddings and overrides
    [0x2060, 0x2064], // word joiner, invisible operators
    [0x2066, 0x206f], // bidi isolates, deprecated format characters
    0x2800, // blank Braille pattern
    0x3164, // Hangul filler
    0xfeff, // BOM / Zero Width No-Break Space
    0xffa0, // halfwidth Hangul filler
    [0xfff9, 0xfffb], // interlinear annotations
  ])}]`,
  'gu',
);

// C0/C1 control characters (except line feed 0x0A, which is handled separately)
const CONTROL = new RegExp(`[${charClass([[0x00, 0x09], [0x0b, 0x1f], [0x7f, 0x9f]])}]`, 'gu');

// All kinds of line breaks: CRLF, CR, NEL, line/paragraph separator
const NEWLINES = new RegExp(`\\r\\n?|[${charClass([0x85, 0x2028, 0x2029])}]`, 'gu');

// "Zalgo" text: arbitrarily many stacked accents. We allow at most 4 in a row.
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
