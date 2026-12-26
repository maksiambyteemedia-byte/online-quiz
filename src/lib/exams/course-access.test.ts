import { describe, expect, it } from "vitest";
import { examCourseWhere } from "./course-access";

describe("examCourseWhere", () => {
  it("allows only the batch's own courses when a batch is chosen", () => {
    expect(examCourseWhere("t1", "g1")).toEqual({
      archived: false,
      groups: { some: { groupId: "g1" } },
    });
  });

  it("allows courses of any batch and the teacher's own without a batch", () => {
    expect(examCourseWhere("t1")).toEqual({
      archived: false,
      OR: [{ groups: { some: {} } }, { teachers: { some: { teacherId: "t1" } } }],
    });
  });
});
