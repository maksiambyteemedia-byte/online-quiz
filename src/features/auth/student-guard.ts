import "server-only";
import { redirect } from "next/navigation";
import type { CurrentUser } from "@/lib/rbac/access";
import { requireRole } from "@/lib/rbac/guards";
import { db } from "@/lib/server/db";

/**
 * For the student's own pages: accounts older than the student ID give it first. Exam pages do not
 * use this, so nobody is interrupted during an exam.
 */
export async function requireStudent(): Promise<CurrentUser> {
  const user = await requireRole("STUDENT");
  const row = await db.user.findUnique({ where: { id: user.id }, select: { studentNo: true } });
  if (!row?.studentNo) redirect("/student/details");
  return user;
}
