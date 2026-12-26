import { PlusIcon, UsersRoundIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { BatchCards } from "@/features/groups/components/batch-cards";
import { listTeacherGroups } from "@/features/groups/queries";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "Batches" };

export default async function GroupsPage() {
  const user = await requireRole("TEACHER");
  const groups = await listTeacherGroups(user);

  return (
    <>
      <PageHeader
        title="Batches"
        description="Open a batch to see its students and courses, and to create an exam."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/teacher/classes">My courses</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/teacher/groups/new">
                <PlusIcon aria-hidden /> New batch
              </Link>
            </Button>
          </>
        }
      />
      {groups.length === 0 ? (
        <EmptyState
          icon={UsersRoundIcon}
          title="No batches yet"
          description="An administrator creates the batches and their courses. They appear here."
        />
      ) : (
        <BatchCards groups={groups} />
      )}
    </>
  );
}
