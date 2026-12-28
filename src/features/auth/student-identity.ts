import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { findBatch } from "@/lib/groups/batch-text";

type Db = PrismaClient | Prisma.TransactionClient;

export const STUDENT_NO_TAKEN =
  "Another account already uses this student ID. If it is yours, ask your administrator.";
export const NO_DEPARTMENT = "Choose your department from the list";

export function isStudentNoTaken(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    JSON.stringify(error.meta ?? {}).includes("studentNo")
  );
}

/**
 * Whether an ID can be given to an account. A sign-up that never confirmed its email (often a
 * mistyped address) does not keep the ID: it is released for the one who asks now.
 */
export async function claimStudentNo(
  db: Db,
  studentNo: string,
  forUserId: string | null,
): Promise<boolean> {
  const holder = await db.user.findUnique({
    where: { studentNo },
    select: { id: true, emailVerifiedAt: true },
  });
  if (!holder || holder.id === forUserId) return true;
  if (holder.emailVerifiedAt) return false;
  await db.user.updateMany({
    where: { id: holder.id, emailVerifiedAt: null },
    data: { studentNo: null },
  });
  return true;
}

/** The batch a student's words mean, if that is clear. */
export async function batchFor(db: Db, text: string): Promise<{ id: string } | null> {
  const batches = await db.group.findMany({ select: { id: true, name: true, code: true } });
  return findBatch(text, batches);
}
