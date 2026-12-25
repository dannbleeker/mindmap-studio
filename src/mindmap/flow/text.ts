// Text wrapping + width estimation shared by the SVG exporter and the layout size estimate. The live
// canvas wraps topic text via CSS (`max-width` + `white-space: pre-wrap`); the exporter emits native
// <text> and must reproduce that wrap so a long label stays inside its box (canvas == export), and the
// layout estimate must reserve the wrapped line count's height. Pure + deterministic.
//
// Every width heuristic here is a *character count times a constant* — there are no font metrics
// available (and deliberately so: real measureText would make export output machine-dependent and
// break the byte-identical export snapshots). That works while every character is about as wide as
// every other, which is true for alphabetic scripts and false for CJK. `widthUnits` is the fix: it
// keeps the character-count shape but counts a full-width glyph as the ~1.8 narrow characters it
// actually occupies.

/** Em-advance of a narrow character. Latin prose averages ~0.46em in the app's font stack; 0.55 errs
 *  deliberately wide so wrapped text stays inside the measured box. Measured against Cyrillic (0.52),
 *  Hebrew (0.51), Greek (0.49), Vietnamese (0.49), Thai (0.47) and Arabic (0.43) prose — every
 *  alphabetic script sits under this bound, so one narrow class covers them all. */
const NARROW_EM = 0.55;

/** Em-advance of a full-width character. CJK ideographs, kana, Hangul and fullwidth forms all measure
 *  exactly 1.000em — nearly double NARROW_EM, which is why treating them as narrow overflowed CJK text
 *  past its box by 38-75% and under-reserved its height by ~2x. */
const WIDE_EM = 1;

/** Em-advance of an emoji presentation glyph (measured 1.373em — wider than CJK). The app emits emoji
 *  into export chips ("📅 12 Mar", "📎 3") and topic markers, where a surrogate pair used to count as
 *  two narrow characters (1.10em) against a real 1.373em. */
const EMOJI_EM = 1.373;

/** The em-advance to charge a single code point. */
function emAdvance(cp: number): number {
  // Emoji & pictographs — wider than CJK, and (as surrogate pairs) previously double-counted.
  if (cp >= 0x1f000 && cp <= 0x1faff) return EMOJI_EM;
  if (
    (cp >= 0x1100 && cp <= 0x115f) || // Hangul jamo
    (cp >= 0x2e80 && cp <= 0x303e) || // CJK radicals, Kangxi, CJK symbols & punctuation
    (cp >= 0x3041 && cp <= 0x33ff) || // kana, Bopomofo, Hangul compatibility jamo, CJK compatibility
    (cp >= 0x3400 && cp <= 0x4dbf) || // CJK extension A
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK unified ideographs
    (cp >= 0xa000 && cp <= 0xa4cf) || // Yi
    (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul syllables
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK compatibility ideographs
    (cp >= 0xfe30 && cp <= 0xfe4f) || // CJK compatibility forms
    (cp >= 0xff00 && cp <= 0xff60) || // fullwidth forms
    (cp >= 0xffe0 && cp <= 0xffe6) || // fullwidth signs
    (cp >= 0x20000 && cp <= 0x3fffd) // CJK extension B and beyond
  )
    return WIDE_EM;
  return NARROW_EM;
}

/** `text`'s width expressed in NARROW-character equivalents: a Latin/Cyrillic/Arabic character counts
 *  1, a CJK character ~1.82, an emoji ~2.50. Iterates by CODE POINT, so a surrogate pair counts once
 *  rather than twice.
 *
 *  Drop-in for `text.length` at any site that estimates width as `characters * constant`: pure-ASCII
 *  input returns exactly `text.length`, so every existing Latin calibration — and the byte-identical
 *  export snapshots that pin it — is unchanged, while wide scripts finally scale. */
export function widthUnits(text: string): number {
  let units = 0;
  for (const part of glyphParts(text)) units += part.units;
  return units;
}

/** The same for a short label drawn in a box of its own size: capitals, m and w are wider than the average that
 *  `widthUnits` takes, and a label can be all of them. */
export function labelUnits(text: string): number {
  const wide = text.match(/\p{Lu}|[mw]/gu)?.length ?? 0;
  const widest = text.match(/[MW]/g)?.length ?? 0;
  return widthUnits(text) + (wide + widest) / 4;
}

/** Estimated rendered width of `text` at `fontSize`, in px: the same estimate wrapText breaks on. */
export function estimateTextWidth(text: string, fontSize: number): number {
  return widthUnits(text) * fontSize * NARROW_EM;
}

/** The same for a short label in a box of its own size. */
export function estimateLabelWidth(text: string, fontSize: number): number {
  return labelUnits(text) * fontSize * NARROW_EM;
}

const EMOJI_UNITS = EMOJI_EM / NARROW_EM;

/** The code points of `text`, with the width each adds. `whole` is false for one that belongs to the glyph
 *  before it: the parts of an emoji are drawn as one picture. */
function* glyphParts(text: string): Generator<{ ch: string; units: number; whole: boolean }> {
  let glyph = 0; // the width so far of the glyph being put together
  let before = "";
  let halfFlag = false; // the letters of a flag come in pairs
  for (const ch of text) {
    const flagLetter = isFlagLetter(ch);
    const secondLetter = flagLetter && halfFlag;
    const whole = !joins(ch) && before !== "\u200d" && !secondLetter;
    let units = emAdvance(ch.codePointAt(0) ?? 0) / NARROW_EM;
    if (ch === "\ufe0f")
      units = Math.max(0, EMOJI_UNITS - glyph); // makes the character an emoji
    else if (
      !whole &&
      (secondLetter ||
        /^[\u200d\u20e3\p{Emoji_Modifier}\p{Extended_Pictographic}\u{e0020}-\u{e007f}]/u.test(ch))
    )
      units = 0;
    glyph = whole ? units : glyph + units;
    halfFlag = flagLetter && !halfFlag;
    before = ch;
    yield { ch, units, whole };
  }
}

/** Whether `ch` belongs to the character before it: an accent or vowel sign, or a part of an emoji. */
const joins = (ch: string): boolean =>
  /^(?:\p{M}|\u200d|\p{Emoji_Modifier}|[\u{e0020}-\u{e007f}])/u.test(ch);

const isFlagLetter = (ch: string): boolean => /^\p{Regional_Indicator}/u.test(ch);

/** `word` cut into the longest pieces (whole code points) fitting `maxUnits`, each at least one glyph.
 *  Never splits a surrogate pair, or a character from its marks. */
function splitWord(word: string, maxUnits: number): string[] {
  const pieces: string[] = [];
  let units = 0;
  let start = 0;
  let end = 0;
  for (const { ch, units: own, whole } of glyphParts(word)) {
    if (end > start && units + own > maxUnits && whole) {
      pieces.push(word.slice(start, end));
      start = end;
      units = 0;
    }
    units += own;
    end += ch.length;
  }
  pieces.push(word.slice(start));
  return pieces;
}

/** Word-wrap `text` to fit `maxWidth` px at `fontSize`, using the per-script advance estimate above
 *  (no font metrics available). Splits on explicit newlines first; a single word longer than the line
 *  is hard-split. Returns at least one (possibly empty) line. */
export function wrapText(text: string, maxWidth: number, fontSize: number): string[] {
  const charW = fontSize * NARROW_EM;
  const maxUnits = Math.max(1, maxWidth / charW);
  const space = widthUnits(" ");
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) {
      out.push("");
      continue;
    }
    let line = "";
    let used = 0;
    for (const word of words) {
      // Hard-split a word that can't fit on a line by itself. CJK and Thai have no inter-word spaces,
      // so a whole sentence arrives as one "word" and lands here — breaking it is what a browser does
      // for CJK too, and it now breaks at the real glyph width instead of a raw character count.
      const pieces = splitWord(word, maxUnits);
      const w = pieces.pop() ?? "";
      if (pieces.length > 0) {
        if (line) out.push(line);
        line = "";
        for (const piece of pieces) out.push(piece);
      }
      const own = widthUnits(w);
      // Added up rather than measured again: a long line would take ever longer.
      if (line && used + space + own <= maxUnits) {
        line += ` ${w}`;
        used += space + own;
      } else {
        if (line) out.push(line);
        line = w;
        used = own;
      }
    }
    if (line) out.push(line);
  }
  return out.length > 0 ? out : [""];
}
