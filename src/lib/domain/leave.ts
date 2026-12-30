/**
 * Leaving a running exam (another tab or app, a minimised window, leaving fullscreen). In an exam
 * with `closeOnLeave` the first time is a warning, the next one closes the exam. The server counts
 * (`recordLeaves`); the browser only reports.
 */
export const LEAVES_ALLOWED = 1;

export function closesExam(leaveCount: number): boolean {
  return leaveCount > LEAVES_ALLOWED;
}

/**
 * Whether a finished attempt is a fail whatever its marks: closed for leaving, in an exam whose
 * teacher chose that. The marks themselves stay as they are.
 */
export function failsForLeaving(submitReason: string | null, failOnLeave: boolean): boolean {
  return failOnLeave && submitReason === "VIOLATION";
}

/**
 * One departure gives several signals: a phone that switches app also leaves fullscreen, a covered
 * window first loses the focus. Signals this close to the end of a leave belong to it.
 */
export const SAME_LEAVE_MS = 3_000;

export type Leave = {
  id: string;
  /** null while the student is still away. */
  endedAt: number | null;
};

/** The leave a signal at `now` belongs to: the current one, or a new one. */
export function leaveFor(last: Leave | null, now: number, newId: () => string): Leave {
  if (last && (last.endedAt === null || now - last.endedAt <= SAME_LEAVE_MS)) return last;
  return { id: newId(), endedAt: null };
}

/** Written when the exam page goes away, to tell a reload from having been elsewhere. */
export type PageLeft = {
  at: number;
  online: boolean;
  /** The leave already reported when the page went away, if any. */
  leaveId: string | null;
  /** The camera or file picker was open: phones may drop the page to free memory for it. */
  photo: boolean;
};

/** Opening the exam again this soon is a slow page load, not a departure. */
export const REOPEN_MS = 10_000;

/** Whether coming back to the exam page counts as having left. Losing the internet never does. */
export function leftThePage(mark: PageLeft | null, now: number, reloaded: boolean): boolean {
  return mark !== null && mark.online && !reloaded && now - mark.at > REOPEN_MS;
}
