import { describe, expect, it } from "vitest";
import { isPictureFile, pickPictures } from "./dropped-files";

const jpg = { name: "a.jpg", type: "image/jpeg" };

describe("dropped files", () => {
  it("knows pictures, also iPhone photos without a type", () => {
    expect(isPictureFile(jpg)).toBe(true);
    expect(isPictureFile({ name: "IMG_1.HEIC", type: "" })).toBe(true);
    expect(isPictureFile({ name: "folder", type: "" })).toBe(false);
    expect(isPictureFile({ name: "a.pdf", type: "application/pdf" })).toBe(false);
  });

  it("refuses other files and too many pictures", () => {
    expect(pickPictures([jpg], 1)).toEqual({ ok: true, files: [jpg] });
    expect(pickPictures([jpg, { name: "a.pdf", type: "application/pdf" }], 6).ok).toBe(false);
    expect(pickPictures([], 6).ok).toBe(false);
    expect(pickPictures([jpg, jpg], 1)).toEqual({ ok: false, error: "Add one picture at a time." });
    expect(pickPictures([jpg, jpg, jpg], 2)).toMatchObject({
      error: "Only 2 more photos fit here.",
    });
  });
});
