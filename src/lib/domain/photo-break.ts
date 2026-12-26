/**
 * Taking a photo of a written answer opens the camera or the file picker, which hides the exam
 * page. That is expected, so it is not an integrity event, but only for a short time: a student
 * who stays away longer after opening the camera is recorded as usual.
 */
export const PHOTO_BREAK_MS = 2 * 60_000;

/** Whether being away until `returnedAt` is explained by a camera opened at `openedAt`. */
export function isPhotoBreak(openedAt: number | null, returnedAt: number): boolean {
  return openedAt !== null && returnedAt - openedAt <= PHOTO_BREAK_MS;
}
