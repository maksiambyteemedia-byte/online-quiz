import type { Prisma } from "@/generated/prisma/client";

/**
 * Students an administrator still has to check: on a batch's waiting list, or in no batch at all
 * because what they wrote did not clearly mean one.
 */
export function waitingStudentWhere(): Prisma.UserWhereInput {
  return {
    role: { name: "STUDENT" },
    status: "ACTIVE",
    OR: [
      { groupMemberships: { some: { approvedAt: null } } },
      { batchText: { not: null }, groupMemberships: { none: {} } },
    ],
  };
}
