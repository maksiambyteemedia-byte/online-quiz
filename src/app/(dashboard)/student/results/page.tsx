import { TrophyIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { StudentResultsTable } from "@/features/results/components/student-results-table";
import { listStudentResults } from "@/features/results/queries";
import { requireStudent } from "@/features/auth/student-guard";

export const metadata: Metadata = { title: "My results" };

export default async function StudentResultsPage() {
  const user = await requireStudent();
  const rows = await listStudentResults(user.id, new Date());

  return (
    <>
      <PageHeader
        title="My results"
        description="Every exam you have finished. Scores appear when your teacher's release rule allows."
      />
      {rows.length === 0 ? (
        <EmptyState
          icon={TrophyIcon}
          title="No results yet"
          description="When you finish an exam it is listed here."
          action={
            <Button asChild variant="outline">
              <Link href="/student">Go to my exams</Link>
            </Button>
          }
        />
      ) : (
        <StudentResultsTable rows={rows} />
      )}
    </>
  );
}
