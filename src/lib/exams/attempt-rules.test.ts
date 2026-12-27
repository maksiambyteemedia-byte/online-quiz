import { describe, expect, it } from "vitest";
import {
  canReopenAttempt,
  canStartAttempt,
  proctorBatchSchema,
  saveBatchSchema,
} from "./attempt-rules";

describe("canStartAttempt", () => {
  const base = {
    phase: "OPEN" as const,
    attemptsUsed: 0,
    maxAttempts: 1,
    hasActiveAttempt: false,
    closedForLeaving: false,
  };

  it("allows a first attempt while the exam is open", () => {
    expect(canStartAttempt(base)).toEqual({ ok: true });
  });

  it.each([
    [{ hasActiveAttempt: true }, "IN_PROGRESS"],
    [{ phase: "SCHEDULED" as const }, "NOT_OPEN_YET"],
    [{ phase: "CLOSED" as const }, "CLOSED"],
    [{ phase: "ARCHIVED" as const }, "CLOSED"],
    [{ attemptsUsed: 1 }, "NO_ATTEMPTS_LEFT"],
    [{ attemptsUsed: 1, maxAttempts: 3, closedForLeaving: true }, "LEFT_EXAM"],
  ])("%j → %s", (over, reason) => {
    expect(canStartAttempt({ ...base, ...over })).toMatchObject({ ok: false, reason });
  });

  it("allows a second attempt when two are permitted", () => {
    expect(canStartAttempt({ ...base, attemptsUsed: 1, maxAttempts: 2 })).toEqual({ ok: true });
  });
});

describe("request schemas", () => {
  it("validates autosave batches", () => {
    expect(
      saveBatchSchema.safeParse({
        answers: [
          { answerId: "a1", revision: 3, response: null, flagged: false, timeSpentMs: 1000 },
        ],
      }).success,
    ).toBe(true);
    expect(
      saveBatchSchema.safeParse({
        answers: [{ answerId: "a1", revision: -1, response: null, flagged: false, timeSpentMs: 0 }],
      }).success,
    ).toBe(false);
  });

  it("validates proctor event batches", () => {
    const event = {
      type: "TAB_HIDDEN",
      leaveId: "leave-0001",
      occurredAt: new Date().toISOString(),
    };
    expect(
      proctorBatchSchema.safeParse({
        answers: [],
        events: [{ ...event, awayMs: 1200 }],
      }).success,
    ).toBe(true);
    expect(
      proctorBatchSchema.safeParse({
        events: [{ ...event, type: "SCREENSHOT" }],
      }).success,
    ).toBe(false);
    expect(proctorBatchSchema.safeParse({ events: [] }).success).toBe(false);
  });
});

describe("canReopenAttempt", () => {
  const now = new Date("2026-12-28T09:00:00Z");
  const exam = { status: "PUBLISHED", endsAt: new Date("2026-12-28T10:00:00Z") };
  it("allows an exam closed for leaving, until the window ends", () => {
    expect(canReopenAttempt({ submitReason: "VIOLATION", exam }, now)).toEqual({ ok: true });
    expect(canReopenAttempt({ submitReason: "VIOLATION", exam }, exam.endsAt).ok).toBe(false);
  });
  it("refuses attempts that ended in another way, or an archived exam", () => {
    expect(canReopenAttempt({ submitReason: "STUDENT", exam }, now).ok).toBe(false);
    expect(canReopenAttempt({ submitReason: null, exam }, now).ok).toBe(false);
    const archived = { ...exam, status: "ARCHIVED" };
    expect(canReopenAttempt({ submitReason: "VIOLATION", exam: archived }, now).ok).toBe(false);
  });
});
