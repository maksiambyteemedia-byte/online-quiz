import { formatReadable, formatSortable } from "@/lib/datetime-zone";

/**
 * Notification texts and de-duplication keys. Pure, so wording and "send each notice once"
 * rules are unit-tested. The same title and body are shown in the app and used in the email.
 */

export type NotificationMessage = { title: string; body: string; link: string };

export type NotificationKind = "EXAM_ASSIGNED" | "EXAM_STARTING" | "RESULT_PUBLISHED" | "SYSTEM";

export const answersToMarkPrefix = (examId: string) => `to-mark:${examId}:`;

export const dedupeKeys = {
  examAssigned: (examId: string, userId: string) => `exam-assigned:${examId}:${userId}`,
  examStarting: (examId: string, userId: string) => `exam-starting:${examId}:${userId}`,
  resultsPublished: (examId: string, userId: string) => `result-published:${examId}:${userId}`,
  resultMarked: (attemptId: string) => `result-marked:${attemptId}`,
  /** At most one per hour, so changing several marks in a row sends one notice. */
  resultChanged: (attemptId: string, now: Date) =>
    `result-changed:${attemptId}:${Math.floor(now.getTime() / 3_600_000)}`,
  /** At most one per exam and hour, so a whole batch submitting sends one notice. */
  answersToMark: (examId: string, now: Date) =>
    `${answersToMarkPrefix(examId)}${Math.floor(now.getTime() / 3_600_000)}`,
  attemptReopened: (attemptId: string, now: Date) => `reopened:${attemptId}:${now.getTime()}`,
  teacherApproved: (teacherId: string) => `teacher-approved:${teacherId}`,
  batchRequest: (groupId: string, studentId: string, adminId: string) =>
    `batch-request:${groupId}:${studentId}:${adminId}`,
  teacherSignedUp: (teacherId: string, adminId: string) => `teacher-signup:${teacherId}:${adminId}`,
};

/** Label of the email button for each kind. */
export const NOTIFICATION_CTA: Record<NotificationKind, string> = {
  EXAM_ASSIGNED: "Open the exam",
  EXAM_STARTING: "Open the exam",
  RESULT_PUBLISHED: "See your result",
  SYSTEM: "Open KYAU ExamFlow",
};

type ExamInfo = {
  id: string;
  title: string;
  subjectCode: string;
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  /** Total marks as a plain number, e.g. "30". */
  marks: string;
};

function marks(n: string): string {
  return n === "1" ? "1 mark" : `${n} marks`;
}

function minutes(n: number): string {
  return n === 1 ? "1 minute" : `${n} minutes`;
}

export function examAssignedMessage(
  exam: ExamInfo,
  now: Date,
  timeZone: string,
): NotificationMessage {
  const window =
    now.getTime() >= exam.startsAt.getTime()
      ? `It is open now, until ${formatReadable(exam.endsAt, timeZone)}.`
      : `It opens ${formatReadable(exam.startsAt, timeZone)} and closes ${formatReadable(exam.endsAt, timeZone)}.`;
  return {
    title: `New exam: ${exam.title}`,
    body: `${exam.subjectCode} · ${marks(exam.marks)} · ${minutes(exam.durationMinutes)}\n${window}`,
    link: `/student/exams/${exam.id}`,
  };
}

export function examStartingMessage(exam: ExamInfo, timeZone: string): NotificationMessage {
  return {
    title: `Starting soon: ${exam.title}`,
    body: `${exam.subjectCode} · opens ${formatReadable(exam.startsAt, timeZone)} and closes ${formatReadable(exam.endsAt, timeZone)}.\n${marks(exam.marks)} · ${minutes(exam.durationMinutes)} once you start.`,
    link: `/student/exams/${exam.id}`,
  };
}

export function resultsPublishedMessage(exam: {
  id: string;
  title: string;
  subjectCode: string;
}): NotificationMessage {
  return {
    title: `Results available: ${exam.title}`,
    body: `Your result for ${exam.title} (${exam.subjectCode}) is ready to view.`,
    link: `/student/exams/${exam.id}`,
  };
}

/** The teacher reopened an exam that was closed because the student left it. */
export function attemptReopenedMessage(
  exam: { id: string; title: string; subjectCode: string },
  timeLeft: string,
): NotificationMessage {
  return {
    title: `Exam reopened: ${exam.title}`,
    body: `Your teacher reopened ${exam.title} (${exam.subjectCode}). Your answers are kept and you have ${timeLeft} left. The clock starts when you continue.`,
    link: `/student/exams/${exam.id}`,
  };
}

/** Every answer of an attempt is marked, and the student may see the result. */
export function resultMarkedMessage(
  exam: { title: string; subjectCode: string },
  attemptId: string,
): NotificationMessage {
  return {
    title: `Result ready: ${exam.title}`,
    body: `Every answer of ${exam.title} (${exam.subjectCode}) is marked. Your result is ready to view.`,
    link: `/student/results/${attemptId}`,
  };
}

/** A mark changed after the student was told their result. */
export function resultChangedMessage(
  exam: { title: string; subjectCode: string },
  attemptId: string,
): NotificationMessage {
  return {
    title: `Result updated: ${exam.title}`,
    body: `Your marks for ${exam.title} (${exam.subjectCode}) have changed. Open your result to see them.`,
    link: `/student/results/${attemptId}`,
  };
}

/**
 * Which notice a complete, visible result needs. "ready" once per attempt; after that, "changed"
 * when the score is different from what the student was told.
 */
export function resultNotice(input: {
  /** "Result ready" was already sent for this attempt. */
  readySent: boolean;
  /** "Results available" was already sent for the exam (it covers attempts complete by then). */
  publishedSent: boolean;
  /** The result was already complete before the mark that was just saved. */
  wasFinal: boolean;
  scoreChanged: boolean;
}): "ready" | "changed" | null {
  const told = input.readySent || (input.publishedSent && input.wasFinal);
  if (!told) return "ready";
  return input.scoreChanged ? "changed" : null;
}

/** Tells a teacher that students handed in written answers that need a mark. */
export function answersToMarkMessage(exam: {
  id: string;
  title: string;
  subjectCode: string;
}): NotificationMessage {
  return {
    title: `Answers to mark: ${exam.title}`,
    body: `Written answers of ${exam.title} (${exam.subjectCode}) are waiting for your marks. Students see their result when every answer is marked.`,
    link: `/teacher/grading?exam=${exam.id}`,
  };
}

/** Tells admins a self-registered teacher is waiting for approval (they cannot sign in before). */
export function teacherSignedUpMessage(teacher: {
  id: string;
  name: string;
  email: string;
}): NotificationMessage {
  return {
    title: `New teacher: ${teacher.name}`,
    body: `${teacher.name} (${teacher.email}) signed up as a teacher. Approve the account; until then they cannot sign in.`,
    link: `/admin/users/${teacher.id}`,
  };
}

/** Tells admins a student who picked a batch at sign-up is waiting to be let in. */
export function batchRequestMessage(
  student: { name: string; email: string; studentNo: string | null },
  batch: string,
): NotificationMessage {
  return {
    title: `New student to check: ${student.name}`,
    body: `${student.name} (${student.studentNo ? `ID ${student.studentNo}, ` : ""}${student.email}) wrote the batch "${batch}". Check the details and approve them; until then they see no exams.`,
    link: "/admin/approvals",
  };
}

export function teacherApprovedMessage(): NotificationMessage {
  return {
    title: "Your teacher account is approved",
    body: "An administrator approved your account. You can sign in now.",
    link: "/teacher",
  };
}

/** The calendar day in the system timezone, e.g. for grouping a daily run in logs. */
export function dayKey(now: Date, timeZone: string): string {
  return formatSortable(now, timeZone).slice(0, 10);
}

/** Exams starting within the next `hours` hours (and not yet started). */
export function startsWithin(exam: { startsAt: Date }, now: Date, hours = 24): boolean {
  const delta = exam.startsAt.getTime() - now.getTime();
  return delta > 0 && delta <= hours * 60 * 60 * 1000;
}
