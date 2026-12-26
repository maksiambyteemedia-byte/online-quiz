/** What the browser sent for one answer, and what it holds now. */
type Revisions = Readonly<Record<string, number>>;

/**
 * Handles answers the server refused to store (e.g. letters in a numeric answer). Only the
 * revision that was *sent* counts as dealt with: an answer corrected while the request was on
 * its way has a higher revision, so it is still unsent and goes out with the next batch.
 * `errors` holds a message for each answer whose current text is the refused one.
 */
export function applyRejections(input: {
  rejected: ReadonlyArray<{ answerId: string; error: string }>;
  sent: Revisions;
  latest: Revisions;
  acked: Revisions;
}): { acked: Record<string, number>; errors: Record<string, string> } {
  const acked = { ...input.acked };
  const errors: Record<string, string> = {};
  for (const { answerId, error } of input.rejected) {
    const sent = input.sent[answerId];
    if (sent === undefined) continue;
    acked[answerId] = Math.max(acked[answerId] ?? 0, sent);
    if ((input.latest[answerId] ?? 0) <= sent) errors[answerId] = error;
  }
  return { acked, errors };
}
