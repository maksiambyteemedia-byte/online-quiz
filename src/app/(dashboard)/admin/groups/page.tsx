import { PlusIcon, UsersRoundIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DeleteBatchButton } from "@/features/groups/components/delete-batch-dialog";
import { listAllGroups } from "@/features/groups/queries";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "Batches" };

export default async function AdminGroupsPage() {
  await requireRole("ADMIN");
  const groups = await listAllGroups();
  const targets = groups.map(({ id, code, name }) => ({ id, code, name }));

  return (
    <>
      <PageHeader
        title="Batches"
        description="Groups of students, e.g. CSE 52. Students pick their batch when they sign up; teachers invite a whole batch to an exam."
        actions={
          <Button asChild>
            <Link href="/admin/groups/new">
              <PlusIcon aria-hidden /> New batch
            </Link>
          </Button>
        }
      />
      {groups.length === 0 ? (
        <EmptyState
          icon={UsersRoundIcon}
          title="No batches yet"
          description="Create a batch (e.g. CSE 52). Students choose it when they sign up, and teachers can invite the whole batch to an exam."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Batch</TableHead>
              <TableHead className="hidden sm:table-cell">Courses</TableHead>
              <TableHead className="hidden md:table-cell">Created by</TableHead>
              <TableHead className="text-right">Students</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Exams</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Delete</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((g) => (
              <TableRow key={g.id}>
                <TableCell className="whitespace-normal">
                  <Link
                    href={`/admin/groups/${g.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {g.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{g.code}</span>
                  {g.members.length > 0 ? (
                    <span className="block text-xs font-medium">
                      {g.members.length} waiting for approval
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="hidden whitespace-normal text-muted-foreground sm:table-cell">
                  {g.subjects.map((s) => s.subject.code).join(", ") || "—"}
                </TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">
                  {g.createdBy.name}
                </TableCell>
                <TableCell className="text-right tabular-nums">{g._count.members}</TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">
                  {g._count.assignments}
                </TableCell>
                <TableCell className="text-right">
                  <DeleteBatchButton
                    compact
                    targets={targets}
                    batch={{
                      id: g.id,
                      name: g.name,
                      students: g._count.members,
                      exams: g._count.assignments,
                    }}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
