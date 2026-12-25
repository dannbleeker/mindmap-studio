/** A note with each picture stored in it (`![caption](data:…)`) cut down to its caption, for the formats
 *  that show a note as plain text: the picture's data would fill pages. Walked by hand, as a pattern for it
 *  can be made to run for minutes by a crafted note. */
export function picturesToCaptions(note: string): string {
  let out = "";
  let at = 0;
  let from = 0;
  let stop = -1; // the first place after `mid` where an address can end
  while (true) {
    const mid = note.indexOf("](data:", from);
    if (mid < 0) return out + note.slice(at);
    if (stop < mid) stop = mid + note.slice(mid).search(/[\s)]/);
    if (stop < mid) return out + note.slice(at); // no end in sight, for this one or a later one
    const open = note.slice(from, mid).lastIndexOf("![");
    const caption = note.slice(from + open + 2, mid);
    if (open >= 0 && note[stop] === ")" && !/[\]\n]/.test(caption)) {
      out += note.slice(at, from + open) + caption;
      at = stop + 1;
      from = at;
    } else from = mid + 2;
  }
}
