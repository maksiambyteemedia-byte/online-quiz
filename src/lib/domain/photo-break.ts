/**
 * Taking a photo of a written answer opens the camera or the file picker, which hides the exam
 * page. That is expected, so it never counts as leaving the exam. Staying away longer than this is
 * recorded for the teacher, because the browser cannot see what else was opened from the camera.
 */
export const PHOTO_BREAK_MS = 2 * 60_000;

/** Whether being away until `returnedAt` is explained by a camera opened at `openedAt`. */
export function isPhotoBreak(openedAt: number | null, returnedAt: number): boolean {
  return openedAt !== null && returnedAt - openedAt <= PHOTO_BREAK_MS;
}
