import { describe, expect, it } from "vitest";
import { assignedToStudentWhere } from "./access";

describe("assignedToStudentWhere", () => {
  it("looks at personal invitations and the signed-in batch only, while an approved member", () => {
    expect(assignedToStudentWhere("s1", "g1")).toEqual({
      assignments: {
        some: {
          OR: [
            { studentId: "s1" },
            {
              group: {
                id: "g1",
                members: { some: { studentId: "s1", approvedAt: { not: null } } },
              },
            },
          ],
        },
      },
    });
  });

  it("never falls back to every batch when there is none", () => {
    expect(assignedToStudentWhere("s1", null)).toEqual({
      assignments: { some: { OR: [{ studentId: "s1" }] } },
    });
  });
});
