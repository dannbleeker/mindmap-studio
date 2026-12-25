import { t } from "../i18n/registry";
import "./messages";
import { unzipSync } from "fflate";

// Shared ZIP helper for the container-format importers (.docx / .xlsx / .smmx / .xmind / .itmz /
// .mind — all ZIP archives). Every one wrapped `unzipSync` in the same try/catch that rethrows a
// friendly "Not a valid <ext> file (could not unzip)" on a non-ZIP input; this is that one place.

/** Largest total inflated size we will unzip. A real map file is a few MB at most; a small archive
 *  can claim gigabytes (a zip bomb) and would freeze the tab, since imports run on the main thread. */
export const MAX_UNZIPPED_BYTES = 64 * 1024 * 1024;

export const tooLargeError = (ext: string): Error =>
  new Error(t("io.err.zipTooLarge", { ext, mb: MAX_UNZIPPED_BYTES / (1024 * 1024) }));

/** Unzip `bytes`, or throw a friendly "Not a valid <ext> file (could not unzip)" if it isn't a ZIP
 *  (or inflates past MAX_UNZIPPED_BYTES, judged from the declared sizes BEFORE anything is inflated).
 *  `ext` is the user-facing extension label (e.g. ".docx"). */
export function unzipOrThrow(bytes: Uint8Array, ext: string): Record<string, Uint8Array> {
  let total = 0;
  let tooLarge = false;
  try {
    return unzipSync(bytes, {
      filter: (file) => {
        // A stored entry is copied whole, whatever inflated size it claims.
        total += Math.max(file.originalSize, file.size);
        if (total > MAX_UNZIPPED_BYTES) {
          tooLarge = true;
          throw new Error("too large");
        }
        return true;
      },
    });
  } catch {
    // Say so when the archive is merely too big: "not a valid file" would send the user hunting for
    // corruption that isn't there.
    throw tooLarge ? tooLargeError(ext) : new Error(t("io.err.notZip", { ext }));
  }
}
