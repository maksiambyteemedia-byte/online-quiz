import {
  CalendarClockIcon,
  ClipboardCheckIcon,
  ClipboardListIcon,
  PlusIcon,
  UsersRoundIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { listTeacherExams } from "@/features/exams/queries";
import { BatchCards } from "@/features/groups/components/batch-cards";
import { listTeacherGroups } from "@/features/groups/queries";
import { countPendingGrading } from "@/features/results/queries";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "Teacher overview" };

export default async function TeacherOverviewPage() {
  const user = await requireRole("TEACHER");
  const [batches, exams, toGrade] = await Promise.all([
    listTeacherGroups(user),
    listTeacherExams(user, new Date()),
    countPendingGrading(user),
  ]);
  const firstName = user.name.split(" ")[0];

  const upcoming = exams.filter((e) => e.phase === "SCHEDULED" || e.phase === "OPEN").length;
  const drafts = exams.filter((e) => e.phase === "DRAFT").length;

  return (
    <>
      <PageHeader
        welcome
        title={`Welcome, ${firstName}`}
        description="Open a batch, choose a course and create an exam. All its students are invited."
        actions={
          <Button asChild>
            <Link href="/teacher/exams/new">
              <PlusIcon aria-hidden /> New exam
            </Link>
          </Button>
        }
      />

      <section
        aria-label="At a glance"
        className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4"
      >
        <StatCard label="Batches" value={batches.length} icon={UsersRoundIcon} />
        <Link
          href="/teacher/exams"
          className="rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <StatCard
            label="Upcoming or open exams"
            value={upcoming}
            hint={
              drafts > 0 ? `${drafts} draft${drafts === 1 ? "" : "s"} not published` : undefined
            }
            icon={CalendarClockIcon}
          />
        </Link>
        <Link
          href="/teacher/exams?tab=closed"
          className="rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <StatCard
            label="Finished exams"
            value={exams.filter((e) => e.phase === "CLOSED").length}
            hint="Open one to see its results"
            icon={ClipboardListIcon}
          />
        </Link>
        <Link
          href="/teacher/grading"
          className="rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <StatCard
            label="Written answers to mark"
            value={toGrade}
            hint={toGrade === 0 ? "All caught up" : "Everything else is graded automatically"}
            icon={ClipboardCheckIcon}
          />
        </Link>
      </section>

      <section aria-labelledby="batches-heading">
        <h2 id="batches-heading" className="mb-3 text-lg font-medium">
          Batches
        </h2>
        {batches.length === 0 ? (
          <EmptyState
            icon={UsersRoundIcon}
            title="No batches yet"
            description="An administrator creates the batches and their courses. They appear here."
          />
        ) : (
          <BatchCards groups={batches} />
        )}
      </section>
    </>
  );
}
