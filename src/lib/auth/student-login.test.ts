import { describe, expect, it } from "vitest";
import { studentDetailsMatch } from "./student-login";

const account = {
  name: "Ana Rahman",
  role: { name: "STUDENT" },
  status: "ACTIVE",
  emailVerifiedAt: new Date("2026-01-01"),
  groupMemberships: [{ groupId: "g1" }],
};

describe("studentDetailsMatch", () => {
  it.each(["Ana Rahman", "ana rahman", "ANA RAHMAN", "  Ana   Rahman "])("accepts %j", (name) => {
    expect(studentDetailsMatch(account, name)).toBe(true);
  });

  it.each(["Ana", "Ana Rahmann", ""])("rejects the name %j", (name) => {
    expect(studentDetailsMatch(account, name)).toBe(false);
  });

  it.each([
    ["not in the batch", { groupMemberships: [] }],
    ["email not confirmed", { emailVerifiedAt: null }],
    ["suspended", { status: "SUSPENDED" }],
    ["a teacher", { role: { name: "TEACHER" } }],
  ])("rejects an account that is %s", (_why, change) => {
    expect(studentDetailsMatch({ ...account, ...change }, "Ana Rahman")).toBe(false);
  });
});
