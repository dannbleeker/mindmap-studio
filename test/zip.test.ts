import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { MAX_UNZIPPED_BYTES, unzipOrThrow } from "../src/io/zip";

describe("unzipOrThrow", () => {
  it("gives the files of an archive, and says what is wrong with another file", () => {
    const zip = zipSync({ "a.txt": strToU8("hello") });
    expect(unzipOrThrow(zip, ".xmind")["a.txt"]).toEqual(strToU8("hello"));
    expect(() => unzipOrThrow(strToU8("no zip"), ".xmind")).toThrow(/\.xmind/);
  });

  it("counts a stored file by its bytes, not by the size it claims to have", () => {
    const zip = zipSync({ "a.bin": [new Uint8Array(MAX_UNZIPPED_BYTES + 1), { level: 0 }] });
    const view = new DataView(zip.buffer, zip.byteOffset);
    const directory = view.getUint32(zip.length - 22 + 16, true);
    expect(view.getUint32(directory, true)).toBe(0x02014b50);
    view.setUint32(directory + 24, 0, true); // the unpacked size
    expect(() => unzipOrThrow(zip, ".xmind")).toThrow(/64/);
  });
});
