import { describe, expect, it } from "vitest";
import {
  checkAccess,
  isUnapprovedTeacher,
  resolveSessionUser,
  safeCallbackPath,
  type CurrentUser,
  type SessionClaims,
  type SessionUserRecord,
} from "./access";

const claims: SessionClaims = { userId: "u1", role: "TEACHER", sessionVersion: 3 };
const record: SessionUserRecord = {
  id: "u1",
  name: "Tariq",
  email: "t@x.test",
  status: "ACTIVE",
  sessionVersion: 3,
  emailVerifiedAt: new Date("2026-01-01"),
  teacherApproval: "APPROVED",
  role: { name: "TEACHER" },
};

describe("resolveSessionUser", () => {
  it("accepts a valid session and returns only the narrow user", () => {
    const result = resolveSessionUser(claims, record);
    expect(result).toEqual({
      ok: true,
      user: {
        id: "u1",
        name: "Tariq",
        email: "t@x.test",
        role: "TEACHER",
        teacherApproval: "APPROVED",
        batchId: null,
      },
    });
  });

  it("rejects a missing token", () => {
    expect(resolveSessionUser(null, record)).toEqual({ ok: false, reason: "UNAUTHENTICATED" });
  });

  it("rejects a token for a deleted user", () => {
    expect(resolveSessionUser(claims, null)).toEqual({ ok: false, reason: "SESSION_REVOKED" });
  });

  it("rejects a token whose user id does not match the record", () => {
    expect(resolveSessionUser(claims, { ...record, id: "other" })).toMatchObject({ ok: false });
  });

  it("revokes the session when sessionVersion was bumped (password reset, role change)", () => {
    expect(resolveSessionUser(claims, { ...record, sessionVersion: 4 })).toEqual({
      ok: false,
      reason: "SESSION_REVOKED",
    });
  });

  it("uses the database role, never the token role", () => {
    expect(resolveSessionUser(claims, { ...record, role: { name: "STUDENT" } })).toEqual({
      ok: false,
      reason: "SESSION_REVOKED",
    });
  });

  it("blocks suspended accounts immediately", () => {
    expect(resolveSessionUser(claims, { ...record, status: "SUSPENDED" })).toEqual({
      ok: false,
      reason: "SUSPENDED",
    });
  });

  it("blocks unverified accounts", () => {
    expect(resolveSessionUser(claims, { ...record, emailVerifiedAt: null })).toEqual({
      ok: false,
      reason: "UNVERIFIED",
    });
  });

  it("keeps the batch a student signed in with, and asks again when there is none", () => {
    const student = { ...record, role: { name: "STUDENT" as const } };
    const studentClaims: SessionClaims = { ...claims, role: "STUDENT" };
    expect(resolveSessionUser({ ...studentClaims, batchId: "g1" }, student)).toMatchObject({
      ok: true,
      user: { batchId: "g1" },
    });
    expect(resolveSessionUser(studentClaims, student)).toEqual({
      ok: false,
      reason: "SESSION_REVOKED",
    });
  });
});

describe("checkAccess", () => {
  const teacher: CurrentUser = {
    id: "t",
    name: "T",
    email: "t@x.test",
    role: "TEACHER",
    teacherApproval: "APPROVED",
    batchId: null,
  };
  const student: CurrentUser = {
    id: "s",
    name: "S",
    email: "s@x.test",
    role: "STUDENT",
    teacherApproval: "APPROVED",
    batchId: "g1",
  };

  it("requires a user", () => {
    expect(checkAccess(null, {})).toEqual({ ok: false, reason: "UNAUTHENTICATED" });
  });

  it("allows any signed-in user when there is no requirement", () => {
    expect(checkAccess(student, {})).toEqual({ ok: true });
  });

  it("enforces roles", () => {
    expect(checkAccess(teacher, { roles: ["TEACHER", "ADMIN"] })).toEqual({ ok: true });
    expect(checkAccess(student, { roles: ["TEACHER", "ADMIN"] })).toEqual({
      ok: false,
      reason: "FORBIDDEN",
    });
  });

  it("enforces permissions", () => {
    expect(checkAccess(teacher, { permission: "exam:write" })).toEqual({ ok: true });
    expect(checkAccess(student, { permission: "exam:write" })).toEqual({
      ok: false,
      reason: "FORBIDDEN",
    });
    expect(checkAccess(student, { permission: "exam:take" })).toEqual({ ok: true });
  });

  it.each(["PENDING", "REJECTED"] as const)("keeps a %s teacher out", (teacherApproval) => {
    const waiting: CurrentUser = { ...teacher, teacherApproval };
    const forbidden = { ok: false, reason: "FORBIDDEN" };
    expect(isUnapprovedTeacher(waiting)).toBe(true);
    expect(checkAccess(waiting, { permission: "exam:write" })).toEqual(forbidden);
    expect(checkAccess(waiting, { roles: ["TEACHER"] })).toEqual(forbidden);
    expect(checkAccess(waiting, {})).toEqual(forbidden);
    expect(checkAccess(waiting, { permission: "profile:manage" })).toEqual({ ok: true });
  });

  it("asks for approval from teachers only", () => {
    expect(isUnapprovedTeacher(teacher)).toBe(false);
    expect(isUnapprovedTeacher({ ...student, teacherApproval: "PENDING" })).toBe(false);
  });

  it("requires both role and permission when both are given", () => {
    expect(checkAccess(teacher, { roles: ["TEACHER"], permission: "user:manage" })).toEqual({
      ok: false,
      reason: "FORBIDDEN",
    });
  });
});

describe("safeCallbackPath (open-redirect protection)", () => {
  it.each([
    ["/teacher", "/teacher"],
    ["/teacher/exams?tab=draft", "/teacher/exams?tab=draft"],
    ["/student/results/1#top", "/student/results/1"],
  ])("keeps same-site path %s", (input, expected) => {
    expect(safeCallbackPath(input)).toBe(expected);
  });

  it.each([
    "https://evil.example/phish",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "evil.example",
    "/admin\u0000",
    "",
    "/".padEnd(600, "a"),
  ])("rejects %s", (input) => {
    expect(safeCallbackPath(input)).toBeNull();
  });

  it("rejects non-string input", () => {
    expect(safeCallbackPath(undefined)).toBeNull();
    expect(safeCallbackPath(42)).toBeNull();
    expect(safeCallbackPath(["/admin"])).toBeNull();
  });
});
