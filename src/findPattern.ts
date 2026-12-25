/** How the Find box's text is read: as a regular expression, and with regard to upper and lower case. */
export interface FindOptions {
  regex?: boolean;
  matchCase?: boolean;
}

// Between two words any white space will do: a line break in a topic is as good as a space.
const literally = (query: string): string =>
  query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/(\S)\s+(?=\S)/g, "$1\\s+");

/** What finds `query` everywhere in a text, for Find and Replace alike; null for a malformed expression. */
export function findPattern(query: string, how: FindOptions): RegExp | null {
  try {
    return new RegExp(how.regex ? query : literally(query), how.matchCase ? "g" : "gi");
  } catch {
    return null;
  }
}
