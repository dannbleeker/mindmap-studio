/** A file's text: UTF-16 by its byte order mark, or as its XML declaration says, or else UTF-8. What isn't that
 *  comes from an older Windows program, which saved it as "ANSI". */
export async function readText(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const [a, b] = bytes;
  const start = String.fromCharCode(...bytes.subarray(0, 200));
  const declared = start.match(/^\s*<\?xml[^>]*\sencoding=["']([\w-]+)["']/)?.[1];
  const marked = a === 0xff && b === 0xfe ? "utf-16le" : a === 0xfe && b === 0xff ? "utf-16be" : "";
  // One that says it is UTF-16, but could be read as single bytes, isn't.
  const encoding = marked || (declared && !/^utf-?16/i.test(declared) ? declared : "");
  try {
    if (encoding) return new TextDecoder(encoding).decode(bytes);
  } catch {
    // a name the browser doesn't know
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder(declared ? "utf-8" : "windows-1252").decode(bytes);
  }
}
