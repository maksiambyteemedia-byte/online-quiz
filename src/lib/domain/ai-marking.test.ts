import { describe, expect, it } from "vitest";
import {
  AI_CLAIM_MS,
  aiNotice,
  aiReplySchema,
  aiStudentText,
  isAiMarkable,
  readAiReply,
} from "./ai-marking";

const reply = { readable: true, confident: true, marks: 3.5, reason: "Good definition." };

describe("readAiReply", () => {
  it("turns a clear reply into a mark", () => {
    expect(readAiReply(reply, 500)).toEqual({ ok: true, cents: 350, reason: "Good definition." });
    expect(readAiReply({ ...reply, marks: 0 }, 500)).toMatchObject({ ok: true, cents: 0 });
    expect(readAiReply({ ...reply, marks: 5 }, 500)).toMatchObject({ ok: true, cents: 500 });
  });

  it("never turns an unreadable answer into a zero", () => {
    expect(readAiReply({ ...reply, readable: false, marks: 0 }, 500)).toEqual({
      ok: false,
      flag: "UNREADABLE",
      reason: "Good definition.",
      suggestedCents: null,
    });
  });

  it("keeps an unsure mark as a suggestion only", () => {
    expect(readAiReply({ ...reply, confident: false }, 500)).toMatchObject({
      ok: false,
      flag: "UNSURE",
      suggestedCents: 350,
    });
  });

  it.each([5.01, -1, Number.NaN, Number.POSITIVE_INFINITY])("refuses the mark %s", (marks) => {
    expect(readAiReply({ ...reply, marks }, 500)).toMatchObject({ ok: false, flag: "FAILED" });
  });

  it("refuses a mark without a reason", () => {
    expect(readAiReply({ ...reply, reason: "  " }, 500)).toMatchObject({ flag: "FAILED" });
  });

  it("needs every field", () => {
    expect(aiReplySchema.safeParse({ marks: 3, reason: "x" }).success).toBe(false);
  });
});

describe("isAiMarkable", () => {
  const ok = { examKind: "WRITTEN_MCQ", questionType: "ESSAY", modelAnswer: "A key." };
  it("needs the new exam kind, a written question and a model answer", () => {
    expect(isAiMarkable(ok)).toBe(true);
    expect(isAiMarkable({ ...ok, examKind: null })).toBe(false);
    expect(isAiMarkable({ ...ok, questionType: "SHORT_ANSWER" })).toBe(false);
    expect(isAiMarkable({ ...ok, modelAnswer: " " })).toBe(false);
  });
});

describe("aiNotice", () => {
  const now = new Date("2026-12-27T10:00:00Z");
  const base = {
    markable: true,
    configured: true,
    flag: null,
    attempts: 0,
    startedAt: null,
    now,
  } as const;

  it("says nothing for answers the AI never marks", () => {
    expect(aiNotice({ ...base, markable: false })).toBeNull();
  });
  it("says nothing when the school runs without AI", () => {
    expect(aiNotice({ ...base, configured: false })).toBeNull();
  });
  it("asks the teacher when flagged", () => {
    expect(aiNotice({ ...base, flag: "UNREADABLE" })?.kind).toBe("teacher");
  });
  it("asks the teacher when the last run died without a word", () => {
    const old = new Date(now.getTime() - AI_CLAIM_MS - 1);
    expect(aiNotice(base)?.kind).toBe("working");
    expect(aiNotice({ ...base, attempts: 3, startedAt: now })?.kind).toBe("working");
    expect(aiNotice({ ...base, attempts: 3, startedAt: old })?.kind).toBe("teacher");
  });
});

describe("aiStudentText", () => {
  it("says what there is to read", () => {
    expect(aiStudentText("  ", 2)).toContain("The 2 photos above are");
    expect(aiStudentText("A key", 0)).toContain("<student_typed_answer>\nA key\n");
  });
});
