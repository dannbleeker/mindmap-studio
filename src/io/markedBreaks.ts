// Where text writes a line break as a backslash and a letter, that can also begin a name in a Windows path. A path
// is a drive or two backslashes, then names, in which a space can stand before another backslash. "Plan B:\nLater"
// is no drive, and "C:\a b\nLater" two lines: a name goes on in lower case.
const markedBreak = (mark: string) => {
  const line = String.raw`\\${mark}(?![a-z])`;
  const name = String.raw`\\[^\\\s]*(?:(?: [^\\\s]+){1,2}(?=\\)(?!${line}))?`;
  const path = String.raw`(?:[A-Za-z]:(?!${line})|\\(?=\\))(?:${name})+`;
  return new RegExp(String.raw`(^|[\s"'(<]|\\${mark})(${path})|\\${mark}`, "g");
};
const MARKED_BREAK = { n: markedBreak("n"), N: markedBreak("N") };

/** `text` in which a backslash and `mark` stand for a line break, but not inside a Windows path. */
export const decodeBreaks = (text: string, mark: "n" | "N"): string =>
  text.replace(MARKED_BREAK[mark], (_, before: string | undefined, path: string | undefined) =>
    path === undefined || before === `\\${mark}` ? `\n${path ?? ""}` : `${before}${path}`,
  );
