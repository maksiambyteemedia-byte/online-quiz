import { describe, expect, it } from "vitest";
import {
  answersToMarkMessage,
  dayKey,
  dedupeKeys,
  examAssignedMessage,
  examStartingMessage,
  resultChangedMessage,
  resultMarkedMessage,
  resultNotice,
  resultsPublishedMessage,
  startsWithin,
  teacherSignedUpMessage,
} from "./messages";

const exam = {
  id: "e1",
  title: "SQL quiz",
  subjectCode: "CSE301",
  startsAt: new Date("2026-12-01T03:00:00Z"),
  endsAt: new Date("2026-12-01T05:00:00Z"),
  durationMinutes: 45,
  marks: "30",
};

describe("notification messages", () => {
  it("describes an upcoming exam in the system timezone", () => {
    const m = examAssignedMessage(exam, new Date("2026-11-25T00:00:00Z"), "Asia/Dhaka");
    expect(m.title).toBe("New exam: SQL quiz");
    expect(m.body).toContain("CSE301 · 30 marks · 45 minutes");
    expect(m.body).toContain("opens Tue, 1 Dec 2026, 09:00 (Asia/Dhaka)");
    expect(m.body).toContain("closes Tue, 1 Dec 2026, 11:00 (Asia/Dhaka)");
    expect(m.link).toBe("/student/exams/e1");
  });

  it("says when an assigned exam is already open", () => {
    const m = examAssignedMessage(exam, new Date("2026-12-01T03:30:00Z"), "UTC");
    expect(m.body).toContain("It is open now, until Tue, 1 Dec 2026, 05:00 (UTC).");
  });

  it("builds the starting-soon and results texts", () => {
    expect(examStartingMessage(exam, "UTC").title).toBe("Starting soon: SQL quiz");
    expect(examStartingMessage({ ...exam, durationMinutes: 1 }, "UTC").body).toContain(
      "1 minute once",
    );
    expect(resultsPublishedMessage(exam)).toEqual({
      title: "Results available: SQL quiz",
      body: "Your result for SQL quiz (CSE301) is ready to view.",
      link: "/student/exams/e1",
    });
  });

  it("has one dedupe key per kind, exam and user", () => {
    expect(dedupeKeys.examAssigned("e1", "u1")).toBe("exam-assigned:e1:u1");
    expect(dedupeKeys.examStarting("e1", "u1")).not.toBe(dedupeKeys.examAssigned("e1", "u1"));
    expect(dedupeKeys.resultsPublished("e1", "u2")).toBe("result-published:e1:u2");
    expect(dedupeKeys.teacherSignedUp("t1", "a1")).toBe("teacher-signup:t1:a1");
    expect(dedupeKeys.resultMarked("a9")).toBe("result-marked:a9");
  });

  it("tells the teacher about waiting answers at most once an hour per exam", () => {
    expect(answersToMarkMessage(exam)).toMatchObject({
      title: "Answers to mark: SQL quiz",
      link: "/teacher/grading?exam=e1",
    });
    const key = (time: string) => dedupeKeys.answersToMark("e1", new Date(time));
    expect(key("2026-12-01T03:59:00Z")).toBe(key("2026-12-01T03:01:00Z"));
    expect(key("2026-12-01T04:01:00Z")).not.toBe(key("2026-12-01T03:59:00Z"));
  });

  it("tells a student their result is ready", () => {
    expect(resultMarkedMessage(exam, "a9")).toEqual({
      title: "Result ready: SQL quiz",
      body: "Every answer of SQL quiz (CSE301) is marked. Your result is ready to view.",
      link: "/student/results/a9",
    });
  });

  it("tells a student about a changed mark, once an hour at most", () => {
    expect(resultChangedMessage(exam, "a9").title).toBe("Result updated: SQL quiz");
    const at = (time: string) => dedupeKeys.resultChanged("a9", new Date(`2026-12-01T${time}Z`));
    expect(at("10:01:00")).toBe(at("10:59:00"));
    expect(at("10:59:00")).not.toBe(at("11:00:00"));
  });

  it("chooses between ready, changed and nothing", () => {
    const base = { readySent: false, publishedSent: false, wasFinal: false, scoreChanged: false };
    expect(resultNotice(base)).toBe("ready");
    expect(resultNotice({ ...base, readySent: true })).toBeNull();
    expect(resultNotice({ ...base, readySent: true, scoreChanged: true })).toBe("changed");
    // "Results available" went out while this attempt still waited: it is only ready now.
    expect(resultNotice({ ...base, publishedSent: true, scoreChanged: true })).toBe("ready");
    expect(resultNotice({ ...base, publishedSent: true, wasFinal: true, scoreChanged: true })).toBe(
      "changed",
    );
    expect(resultNotice({ ...base, publishedSent: true, wasFinal: true })).toBeNull();
  });

  it("asks admins to approve a new teacher", () => {
    const m = teacherSignedUpMessage({ id: "t1", name: "Rahim Uddin", email: "rahim@uni.edu" });
    expect(m.title).toBe("New teacher: Rahim Uddin");
    expect(m.body).toContain("rahim@uni.edu");
    expect(m.body).toContain("Approve the account");
    expect(m.link).toBe("/admin/users/t1");
  });

  it("finds exams starting within the next day", () => {
    const now = new Date("2026-11-30T04:00:00Z");
    expect(startsWithin(exam, now)).toBe(true);
    expect(startsWithin(exam, new Date("2026-11-30T02:59:00Z"))).toBe(false);
    expect(startsWithin(exam, new Date("2026-12-01T03:00:00Z"))).toBe(false);
  });

  it("computes the local day", () => {
    expect(dayKey(new Date("2026-11-24T23:30:00Z"), "Asia/Dhaka")).toBe("2026-11-25");
  });
});
