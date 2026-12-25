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
