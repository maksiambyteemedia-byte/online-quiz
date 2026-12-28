/** The sign-in choice of a student who is in no batch (yet), e.g. one an administrator added. */
export const NO_BATCH = "none";

/**
 * Whether the batch chosen at sign-in fits the account. Students must choose a batch they belong
 * to; one they are still waiting to be approved for counts too. A student in no batch (theirs was
 * deleted, or never chosen) may pick any: "join" lets them in and asks an administrator to approve
 * them for it. Other roles have no batch.
 */
export function checkLoginBatch(
  account: { role: string; groupIds: readonly string[] },
  chosen: string | undefined,
): "ok" | "join" | "required" | "mismatch" {
  if (account.role !== "STUDENT") return "ok";
  if (account.groupIds.length === 0) {
    return chosen === undefined || chosen === NO_BATCH ? "ok" : "join";
  }
  if (chosen === undefined) return "required";
  return account.groupIds.includes(chosen) ? "ok" : "mismatch";
}
