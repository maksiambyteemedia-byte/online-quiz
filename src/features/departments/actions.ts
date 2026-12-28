"use server";

import { Prisma } from "@/generated/prisma/client";
import { authorizeRequest } from "@/lib/rbac/guards";
import { failure, parseInput, success, type ActionResult } from "@/lib/server/action-result";
import { audit, type AuditAction } from "@/lib/server/audit";
import { db } from "@/lib/server/db";
import { getRequestContext } from "@/lib/server/request-context";
import { departmentSchema } from "@/lib/validation/admin";

const GONE = "This department no longer exists. Reload the page.";

async function log(actorId: string, action: AuditAction, entityId: string, name: string) {
  const { ip, userAgent } = await getRequestContext();
  await audit({
    actorId,
    action,
    entityType: "Department",
    entityId,
    metadata: { name },
    ip,
    userAgent,
  });
}

/** Adds a department, or renames one when an id is given. Administrators only. */
export async function saveDepartmentAction(
  name: string,
  id: string | null = null,
): Promise<ActionResult> {
  const authz = await authorizeRequest({ permission: "user:manage" });
  if (!authz.ok) return failure(authz.error);
  const parsed = parseInput(departmentSchema, { name });
  if (!parsed.ok) return parsed.result;
  try {
    const row = id
      ? await db.department.update({ where: { id: String(id) }, data: parsed.data })
      : await db.department.create({ data: parsed.data });
    await log(authz.user.id, id ? "department.update" : "department.create", row.id, row.name);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") return failure("This department is already in the list.");
      if (error.code === "P2025") return failure(GONE);
    }
    throw error;
  }
  return success(null, id ? "Department renamed." : "Department added.");
}

/** Only a department nobody belongs to can go. */
export async function deleteDepartmentAction(id: string): Promise<ActionResult> {
  const authz = await authorizeRequest({ permission: "user:manage" });
  if (!authz.ok) return failure(authz.error);
  const row = await db.department.findUnique({
    where: { id: String(id) },
    select: { id: true, name: true, _count: { select: { students: true } } },
  });
  if (!row) return failure(GONE);
  const { count } = await db.department.deleteMany({
    where: { id: row.id, students: { none: {} } },
  });
  if (count === 0) return failure("Students belong to this department, so it cannot be deleted.");
  await log(authz.user.id, "department.delete", row.id, row.name);
  return success(null, "Department deleted.");
}
