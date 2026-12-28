import "server-only";
import { db } from "@/lib/server/db";

export type DepartmentOption = { id: string; name: string };

export function listDepartments(): Promise<DepartmentOption[]> {
  return db.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
}

export function listDepartmentsWithCounts() {
  return db.department.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, _count: { select: { students: true } } },
  });
}
