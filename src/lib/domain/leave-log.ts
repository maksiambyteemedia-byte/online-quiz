import { closesExam } from "./leave";

/** What the teacher reads about one attempt: each departure once, with the consequences. */

export type LogEvent = {
  id: string;
  type: "TAB_HIDDEN" | "WINDOW_BLUR" | "FULLSCREEN_EXIT" | "EXAM_CLOSED" | "EXAM_REOPENED";
  leaveId: string | null;
  counted: boolean;
  photo: boolean;
  occurredAt: Date;
  awayMs: number | null;
  questionPosition: number | null;
};

export type LogEntry = {
  id: string;
  kind: "left" | "photo" | "closed" | "reopened";
  at: Date;
  awayMs: number | null;
  questionPosition: number | null;
  /** The signals of this departure. */
  signals: Array<"TAB_HIDDEN" | "WINDOW_BLUR" | "FULLSCREEN_EXIT">;
  effect: "warning" | "closed" | null;
};

/** Expects the events in the order the server received them. */
export function leaveLog(events: readonly LogEvent[]): LogEntry[] {
  const entries: LogEntry[] = [];
  const byLeave = new Map<string, LogEntry>();
  let leaves = 0;
  for (const e of events) {
    const base = {
      id: e.id,
      at: e.occurredAt,
      awayMs: e.awayMs,
      questionPosition: e.questionPosition,
      signals: [],
      effect: null,
    };
    if (e.type === "EXAM_CLOSED" || e.type === "EXAM_REOPENED") {
      if (e.type === "EXAM_REOPENED") leaves = 0;
      entries.push({ ...base, kind: e.type === "EXAM_CLOSED" ? "closed" : "reopened" });
      continue;
    }
    let entry = e.leaveId === null ? undefined : byLeave.get(e.leaveId);
    if (!entry) {
      entry = { ...base, kind: e.photo ? "photo" : "left" };
      entries.push(entry);
      if (e.leaveId !== null) byLeave.set(e.leaveId, entry);
    }
    if (!entry.signals.includes(e.type)) entry.signals.push(e.type);
    if (e.occurredAt < entry.at) entry.at = e.occurredAt;
    entry.awayMs = Math.max(entry.awayMs ?? 0, e.awayMs ?? 0) || null;
    if (e.counted && entry.effect === null) {
      leaves += 1;
      entry.effect = closesExam(leaves) ? "closed" : "warning";
    }
  }
  return entries;
}
