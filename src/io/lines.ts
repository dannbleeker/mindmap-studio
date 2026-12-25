/** Whether a line of Markdown is a horizontal rule (`---`, `* * *`), which stands for no topic. */
export const isRule = (line: string): boolean => /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line);

/** The lines of imported or pasted text, whichever line ending it uses. A Unicode line or paragraph
 *  separator inside a line reads as a space: `.` in a pattern stops at one, which would drop the line. */
export function splitLines(text: string): string[] {
  return text.replace(/[\u2028\u2029]/g, " ").split(/\r\n?|\n/);
}

/** Tells a numbered list from lines that merely begin with a number ("24. december"): a list starts at 0 or 1
 *  and counts on, on its own level (`at`) or from the line before. */
export function listCounter(): (number: string, at: number) => boolean {
  const last = new Map<number, number>();
  let latest = 0;
  return (number, at) => {
    const n = Number.parseInt(number, 10);
    const before = last.get(at);
    const goesOn = before !== undefined && n >= before && n <= before + 2; // one left out, or there twice
    if (n > 1 && !goesOn && n !== latest + 1) return false;
    latest = n;
    last.set(at, n);
    return true;
  };
}

/** `text` on one line: what stands around a line break becomes a space. */
export const oneLine = (text: string): string =>
  text.replace(/\s+/g, (gap) => (gap.includes("\n") ? " " : gap));

/** `text` without the line breaks at its end. (`/\n+$/` would try again from every break in it.) */
export function withoutLastBreaks(text: string): string {
  let end = text.length;
  while (text[end - 1] === "\n") end--;
  return text.slice(0, end);
}

const MARKED_BREAK = {
  // A path begins with a drive or two backslashes. "Plan B:\nLater" is no drive: a name goes on in lower case.
  n: /(?:^|\s)(?:[A-Za-z]:(?!\\n(?![a-z]))|\\)\\\S*|\\n/g,
  N: /(?:^|\s)(?:[A-Za-z]:(?!\\N(?![a-z]))|\\)\\\S*|\\N/g,
};

/** `text` in which a backslash and `mark` stand for a line break, but not inside a Windows path. */
export const decodeBreaks = (text: string, mark: "n" | "N"): string =>
  text.replace(MARKED_BREAK[mark], (found) => (found === `\\${mark}` ? "\n" : found));
