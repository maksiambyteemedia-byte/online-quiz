import { describe, expect, it } from "vitest";
import { planCourseChange } from "./courses";

describe("planCourseChange", () => {
  it("adds and removes several courses at once", () => {
    expect(
      planCourseChange({
        current: ["a", "b"],
        editable: ["a", "b", "c", "d"],
        selected: ["b", "c", "d", "d"],
      }),
    ).toEqual({ add: ["c", "d"], remove: ["a"], unknown: [] });
  });

  it("keeps courses the user cannot edit", () => {
    expect(
      planCourseChange({ current: ["other"], editable: ["mine"], selected: ["mine"] }),
    ).toEqual({ add: ["mine"], remove: [], unknown: [] });
  });

  it("reports a course the user may not add", () => {
    expect(planCourseChange({ current: [], editable: ["mine"], selected: ["other"] })).toEqual({
      add: [],
      remove: [],
      unknown: ["other"],
    });
  });
});
