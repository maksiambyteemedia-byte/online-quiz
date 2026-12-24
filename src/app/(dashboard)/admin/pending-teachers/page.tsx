import { UsersIcon } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { LocalTime } from "@/components/local-time";
import { PageHeader } from "@/components/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TeacherDecisionButtons } from "@/features/admin/components/teacher-decision-buttons";
import { listPendingTeachers } from "@/features/admin/queries";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "Pending teachers" };

export default async function PendingTeachersPage() {
  await requireRole("ADMIN");
  const teachers = await listPendingTeachers();

  return (
    <>
      <PageHeader
        title="Pending teachers"
        description="Teachers who signed up and confirmed their email. They cannot use the teacher area until you approve them."
      />
      {teachers.length === 0 ? (
        <EmptyState
          icon={UsersIcon}
          title="No teachers waiting"
          description="New teachers appear here after they confirm their email address."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Teacher</TableHead>
              <TableHead className="hidden sm:table-cell">Signed up</TableHead>
              <TableHead className="text-right">Decision</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {teachers.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="whitespace-normal">
                  <span className="font-medium">{t.name}</span>
                  <span className="block text-xs break-all text-muted-foreground">{t.email}</span>
                </TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">
                  <LocalTime iso={t.createdAt.toISOString()} dateStyle="medium" timeStyle="short" />
                </TableCell>
                <TableCell>
                  <TeacherDecisionButtons userId={t.id} name={t.name} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
