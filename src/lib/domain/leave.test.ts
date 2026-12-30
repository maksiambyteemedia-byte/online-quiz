import { describe, expect, it } from "vitest";
import { closesExam, failsForLeaving, leaveFor, leftThePage, type PageLeft } from "./leave";

describe("failsForLeaving", () => {
  it("only when the teacher chose it and the exam was closed for leaving", () => {
    expect(failsForLeaving("VIOLATION", true)).toBe(true);
    expect(failsForLeaving("VIOLATION", false)).toBe(false);
    for (const reason of ["STUDENT", "TIMEOUT", "SYSTEM", null])
      expect(failsForLeaving(reason, true)).toBe(false);
  });
});

describe("closesExam", () => {
  it("warns once, then closes", () => {
    expect([0, 1, 2, 3].map(closesExam)).toEqual([false, false, true, true]);
  });
});

describe("leaveFor", () => {
  const fresh = () => "new";
  it("starts a leave", () => {
    expect(leaveFor(null, 1_000, fresh)).toEqual({ id: "new", endedAt: null });
  });
  it("keeps signals during a leave, or right after it, together", () => {
    const away = { id: "a", endedAt: null };
    expect(leaveFor(away, 9_999_999, fresh)).toBe(away);
    const back = { id: "a", endedAt: 1_000 };
    expect(leaveFor(back, 4_000, fresh)).toBe(back);
  });
  it("counts a later departure separately", () => {
    expect(leaveFor({ id: "a", endedAt: 1_000 }, 4_001, fresh).id).toBe("new");
  });
});

describe("leftThePage", () => {
  const mark: PageLeft = { at: 0, online: true, leaveId: null, photo: false };
  it("is true for a page opened again after a while", () => {
    expect(leftThePage(mark, 10_001, false)).toBe(true);
  });
  it("is false without a mark, after a reload, a quick return or lost internet", () => {
    expect(leftThePage(null, 60_000, false)).toBe(false);
    expect(leftThePage(mark, 60_000, true)).toBe(false);
    expect(leftThePage(mark, 10_000, false)).toBe(false);
    expect(leftThePage({ ...mark, online: false }, 60_000, false)).toBe(false);
  });
});
