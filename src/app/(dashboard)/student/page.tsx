import { CalendarClockIcon, ChevronRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { getStudentOverview } from "@/features/dashboard/queries";
import {
  groupStudentExams,
  StudentExamSection,
} from "@/features/exams/components/student-exam-section";
import { listStudentExams } from "@/features/exams/queries";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "My exams" };

export default async function StudentHomePage() {
  const user = await requireRole("STUDENT");
  const now = new Date();
  const [{ groups, courses, waiting }, exams] = await Promise.all([
    getStudentOverview(user.id),
    listStudentExams(user.id, now),
  ]);
  const { open, upcoming, closed } = groupStudentExams(exams);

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
          ) : (
            "You are not in a batch yet. Your administrator can add you."
          )
        }
      />

      {exams.length === 0 ? (
        <EmptyState
          icon={CalendarClockIcon}
          title="No exams assigned yet"
          description="When a teacher assigns you an exam it will show up here, with its date and time."
        />
      ) : (
        <>
          <StudentExamSection id="open-heading" title="Open now" exams={open} />
          <StudentExamSection id="upcoming-heading" title="Upcoming" exams={upcoming} />
        </>
      )}

      {courses.length > 0 ? (
        <section aria-labelledby="courses-heading" className="my-8">
          <h2 id="courses-heading" className="mb-3 text-lg font-medium">
            My courses
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {courses.map((c) => {
              const active = [...open, ...upcoming].filter((e) => e.subject.id === c.id).length;
              return (
                <li key={c.id}>
                  <Link
                    href={`/student/courses/${c.id}`}
                    className="flex h-full items-center justify-between gap-3 rounded-xl border bg-card p-4 hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium wrap-break-word">{c.name}</span>
                      <span className="block text-sm text-muted-foreground">
                        {c.code}
                        {active > 0 ? ` · ${active} open or upcoming` : ""}
                      </span>
                    </span>
                    <ChevronRightIcon className="size-4 shrink-0" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <StudentExamSection id="closed-heading" title="Past exams" exams={closed} />
    </>
  );
}
