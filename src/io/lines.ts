/** The lines of imported or pasted text, whichever line ending it uses. A Unicode line or paragraph
 *  separator inside a line reads as a space: `.` in a pattern stops at one, which would drop the line. */
export function splitLines(text: string): string[] {
  return text.replace(/[\u2028\u2029]/g, " ").split(/\r\n?|\n/);
}
