import { describe, expect, it } from "vitest";
import { audienceText } from "./audience";

describe("audienceText", () => {
  it("names the batch and counts its students", () => {
    expect(audienceText({ batches: ["13th"], students: 40 })).toBe(
      "13th (40 students) will be invited and notified.",
    );
    expect(audienceText({ batches: ["13th", "14th"], students: 1 })).toBe(
      "13th, 14th (1 student) will be invited and notified.",
    );
  });

  it("warns when nobody would hear about the exam", () => {
    expect(audienceText({ batches: [], students: 0 })).toMatch(/Nobody is invited yet/);
    expect(audienceText({ batches: ["13th"], students: 0 })).toMatch(/no approved students yet/);
  });

  it("counts directly invited students", () => {
    expect(audienceText({ batches: [], students: 2 })).toBe(
      "2 students will be invited and notified.",
    );
  });
});
