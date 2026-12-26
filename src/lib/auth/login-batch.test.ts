import { describe, expect, it } from "vitest";
import { checkLoginBatch, NO_BATCH } from "./login-batch";

const student = { role: "STUDENT", groupIds: ["g13"] };

describe("checkLoginBatch", () => {
  it("lets a student in only with a batch they belong to", () => {
    expect(checkLoginBatch(student, "g13")).toBe("ok");
    expect(checkLoginBatch(student, "g14")).toBe("mismatch");
    expect(checkLoginBatch(student, NO_BATCH)).toBe("mismatch");
  });

  it("asks for the batch when it is missing (e.g. the teacher form was used)", () => {
    expect(checkLoginBatch(student, undefined)).toBe("required");
  });

  it("lets a student without any batch in, but not with someone else's", () => {
    const none = { role: "STUDENT", groupIds: [] };
    expect(checkLoginBatch(none, NO_BATCH)).toBe("ok");
    expect(checkLoginBatch(none, undefined)).toBe("ok");
    expect(checkLoginBatch(none, "g13")).toBe("mismatch");
  });

  it("ignores the batch of teachers and admins", () => {
    expect(checkLoginBatch({ role: "TEACHER", groupIds: [] }, undefined)).toBe("ok");
    expect(checkLoginBatch({ role: "ADMIN", groupIds: [] }, "g13")).toBe("ok");
  });
});
