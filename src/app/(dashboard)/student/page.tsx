import {
  CalendarClockIcon,
  ClipboardCheckIcon,
  ClipboardListIcon,
  PlayIcon,
  TrophyIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { getStudentCourseTotals } from "@/features/course-totals/queries";
import { CoursePerformance } from "@/features/dashboard/components/course-performance";
import { getStudentOverview } from "@/features/dashboard/queries";
import {
  groupStudentExams,
  StudentExamCards,
} from "@/features/exams/components/student-exam-section";
import { listStudentExams } from "@/features/exams/queries";
import { StudentResultsTable } from "@/features/results/components/student-results-table";
import { listStudentResults } from "@/features/results/queries";
import { performance } from "@/lib/domain/student-progress";
import { requireStudent } from "@/features/auth/student-guard";
import { firstParam } from "@/lib/search-params";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "My exams" };

const TABS = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "upcoming", label: "Upcoming" },
  { key: "completed", label: "Completed" },
] as const;

const tabHref = (key: string) => (key === "all" ? "/student" : `/student?tab=${key}`);

export default async function StudentHomePage({ searchParams }: PageProps<"/student">) {
  const user = await requireStudent();
  const now = new Date();
  const tabKey = firstParam(await searchParams, "tab");
  const tab = TABS.find((t) => t.key === tabKey) ?? TABS[0];
  // First, because it closes and marks attempts whose time ran out.
  const results = await listStudentResults(user.id, now);
  const [{ groups, courses, waiting, batchText }, exams, totals] = await Promise.all([
    getStudentOverview(user.id),
    listStudentExams(user.id, now),
    getStudentCourseTotals(user.id, now),
  ]);
  const grouped = groupStudentExams(exams);
  const progress = performance(
    results.map((r) => ({
      examId: r.exam.id,
      course: r.exam.subject,
      percentage: r.result?.status === "FINAL" ? Number(r.result.percentage) : null,
    })),
  );
  const inProgress = grouped.active.filter((e) => e.state === "IN_PROGRESS").length;

  return (
    <>
      <PageHeader
        welcome
        title={`Welcome, ${user.name.split(" ")[0]}`}
        description={
          groups.length > 0 ? (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              Your batch:
              {groups.map((g) => (
                <Badge key={g.id} variant="secondary">
                  {g.name}
                </Badge>
              ))}
            </span>
          ) : waiting.length > 0 ? (
            `Waiting for an administrator to approve you for ${waiting.map((g) => g.name).join(", ")}.`
          ) : batchText ? (
            `Waiting for an administrator to check your batch (${batchText}).`
          ) : (
            "You are not in a batch yet. Sign out and write your batch when you sign in, or ask your administrator."
          )
        }
      />

      <section aria-label="Summary" className="mb-8 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Active exams"
          value={grouped.active.length}
          hint={inProgress > 0 ? `${inProgress} in progress` : undefined}
          icon={PlayIcon}
        />
        <StatCard label="Upcoming" value={grouped.upcoming.length} icon={CalendarClockIcon} />
        <StatCard label="Completed" value={grouped.completed.length} icon={ClipboardCheckIcon} />
        <StatCard
          label="Average score"
          value={progress.average === null ? "—" : `${progress.average}%`}
          hint={
            progress.exams > 0
              ? `${progress.exams} exam${progress.exams === 1 ? "" : "s"} marked`
              : "No results yet"
          }
          icon={TrophyIcon}
        />
      </section>

      <section aria-labelledby="exams-heading" className="mb-8">
        <h2 id="exams-heading" className="mb-3 text-lg font-medium">
          My exams
        </h2>
        {exams.length === 0 ? (
          <EmptyState
            icon={CalendarClockIcon}
            title="No exams assigned yet"
            description="When a teacher assigns you an exam it will show up here, with its date and time."
          />
        ) : (
          <>
            <nav aria-label="Exam status" className="mb-4 flex overflow-x-auto border-b">
              {TABS.map((t) => {
                const active = t.key === tab.key;
                return (
                  <Link
                    key={t.key}
                    href={tabHref(t.key)}
                    scroll={false}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-11 shrink-0 items-center border-b-2 px-2.5 text-sm font-medium sm:px-4",
                      active
                        ? "border-primary text-foreground"
                        : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t.label}{" "}
                    <span className="ml-1 text-xs text-muted-foreground tabular-nums">
                      {grouped[t.key].length}
                    </span>
                  </Link>
                );
              })}
            </nav>
            {grouped[tab.key].length === 0 ? (
              <EmptyState icon={ClipboardListIcon} title={`No ${tab.label.toLowerCase()} exams`} />
            ) : (
              <StudentExamCards exams={grouped[tab.key]} />
            )}
          </>
        )}
      </section>

      {results.length > 0 ? (
        <section aria-labelledby="results-heading" className="mb-8">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 id="results-heading" className="text-lg font-medium">
              Previous results
            </h2>
            <Link
              href="/student/results"
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
            >
              See all results
            </Link>
          </div>
          <div className="rounded-xl border bg-card">
            <StudentResultsTable rows={results.slice(0, 5)} />
          </div>
        </section>
      ) : null}

      <CoursePerformance courses={courses} byCourse={progress.byCourse} totals={totals} />
    </>
  );
}
