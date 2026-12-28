import { ClipboardCheckIcon } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { ApprovalList } from "@/features/groups/components/approval-list";
import { listWaitingStudents } from "@/features/groups/queries";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "Approvals" };

export default async function ApprovalsPage() {
  await requireRole("ADMIN");
  const { students, batches } = await listWaitingStudents();
  return (
    <>
      <PageHeader
        title="Approvals"
        description="New students. Compare the name, student ID and batch with your own list, then approve or reject."
      />
      {students.length === 0 ? (
        <EmptyState
          icon={ClipboardCheckIcon}
          title="Nobody is waiting"
          description="Students appear here after they sign up."
        />
      ) : (
        <ApprovalList students={students} batches={batches} />
      )}
    </>
  );
}
