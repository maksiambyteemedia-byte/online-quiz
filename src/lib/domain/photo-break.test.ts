import { describe, expect, it } from "vitest";
import { isPhotoBreak, PHOTO_BREAK_MS } from "./photo-break";

describe("isPhotoBreak", () => {
  it("excuses a short absence after opening the camera", () => {
    expect(isPhotoBreak(1000, 1000 + 30_000)).toBe(true);
    expect(isPhotoBreak(1000, 1000 + PHOTO_BREAK_MS)).toBe(true);
  });

  it("does not excuse a long absence or one without the camera", () => {
    expect(isPhotoBreak(1000, 1001 + PHOTO_BREAK_MS)).toBe(false);
    expect(isPhotoBreak(null, 5000)).toBe(false);
  });
});
