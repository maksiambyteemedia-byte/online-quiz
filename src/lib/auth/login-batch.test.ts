import { describe, expect, it } from "vitest";
import { checkLoginBatch } from "./login-batch";

const student = {
  role: "STUDENT",
  batches: [{ name: "CSE 13th Batch", code: "CSE-13" }],
  batchText: "thirteen",
};

describe("checkLoginBatch", () => {
  it("lets a student in only with their batch, or the words they signed up with", () => {
    expect(checkLoginBatch(student, "13th")).toBe("ok");
    expect(checkLoginBatch(student, "Thirteen")).toBe("ok");
    expect(checkLoginBatch(student, "14th")).toBe("mismatch");
  });

  it("asks for the batch when it is missing (e.g. the teacher form was used)", () => {
    expect(checkLoginBatch(student, undefined)).toBe("required");
  });

  it("takes any batch from a student who is in none", () => {
    const none = { role: "STUDENT", batches: [], batchText: "12" };
    expect(checkLoginBatch(none, "13")).toBe("join");
    expect(checkLoginBatch(none, undefined)).toBe("required");
  });

  it("ignores the batch of teachers and admins", () => {
    const staff = { batches: [], batchText: null };
    expect(checkLoginBatch({ role: "TEACHER", ...staff }, undefined)).toBe("ok");
    expect(checkLoginBatch({ role: "ADMIN", ...staff }, "13")).toBe("ok");
  });
});
