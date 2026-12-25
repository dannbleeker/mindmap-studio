/** How the Find box's text is read: as a regular expression, and with regard to upper and lower case. */
export interface FindOptions {
  regex?: boolean;
  matchCase?: boolean;
}

/** What finds `query` everywhere in a text, for Find and Replace alike; null for a malformed expression. */
export function findPattern(query: string, how: FindOptions): RegExp | null {
  try {
    return new RegExp(
      how.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      how.matchCase ? "g" : "gi",
    );
  } catch {
    return null;
  }
}
