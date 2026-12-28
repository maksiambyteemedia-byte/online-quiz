import { meansBatch, sameBatchText } from "@/lib/groups/batch-text";

/**
 * Whether the batch written at sign-in fits the account. Students write a batch they belong to (one
 * they are still waiting to be approved for counts too), or the words they signed up with. A student
 * in no batch may write any: "join" lets them in and asks an administrator to check it. Other
 * roles have no batch.
 */
export function checkLoginBatch(
  account: {
    role: string;
    batches: readonly { name: string; code: string }[];
    batchText: string | null;
  },
  written: string | undefined,
): "ok" | "join" | "required" | "mismatch" {
  if (account.role !== "STUDENT") return "ok";
  if (written === undefined) return "required";
  if (account.batches.length === 0) return "join";
  return account.batches.some((b) => meansBatch(written, b)) ||
    (account.batchText !== null && sameBatchText(written, account.batchText))
    ? "ok"
    : "mismatch";
}
