import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { CourseTotalSummary } from "@/features/course-totals/components/course-total-summary";
import type { StudentCourseTotal } from "@/features/course-totals/queries";
import type { performance } from "@/lib/domain/student-progress";

type Course = { id: string; code: string; name: string };
type ByCourse = ReturnType<typeof performance>["byCourse"];

function CourseBody({ course, stats }: { course: Course; stats: ReturnType<ByCourse["get"]> }) {
  return (
    <>
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block font-medium wrap-break-word">{course.name}</span>
          <span className="block text-sm text-muted-foreground">
            {course.code} ·{" "}
            {stats ? `${stats.exams} exam${stats.exams === 1 ? "" : "s"} marked` : "No results yet"}
          </span>
        </span>
        {stats ? (
          <span className="shrink-0 text-right">
            <span className="block text-lg font-medium tabular-nums">{stats.average}%</span>
            <span className="block text-xs text-muted-foreground">average</span>
          </span>
        ) : null}
      </span>
      {/* The number above says the same, so the bar is decoration. */}
      <span aria-hidden className="mt-3 block h-2 overflow-hidden rounded-full bg-muted">
        <span
          className="block h-full rounded-full bg-(--area)"
          style={{ width: `${Math.min(100, Math.max(0, stats?.average ?? 0))}%` }}
        />
      </span>
    </>
  );
}

/** The courses of the student's batches, and any other course they have a result in. */
export function CoursePerformance({
  courses,
  byCourse,
  totals,
}: {
  courses: Course[];
  byCourse: ByCourse;
  /** Class test marks per course, where the course has such exams. */
  totals: Map<string, StudentCourseTotal[]>;
}) {
  const current = new Set(courses.map((c) => c.id));
  const former = [...byCourse.values()].map((s) => s.course).filter((c) => !current.has(c.id));
  if (courses.length + former.length === 0) return null;
  return (
    <section aria-labelledby="courses-heading" className="mb-8">
      <h2 id="courses-heading" className="text-lg font-medium">
        My courses and performance
      </h2>
      <p className="mb-3 text-sm text-muted-foreground">
        Averages use your best attempt in each exam whose result is out. The class test average
        appears when both class tests are marked.
      </p>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {courses.map((c) => (
          <li key={c.id}>
            <Link
              href={`/student/courses/${c.id}`}
              className="block h-full rounded-xl border bg-card p-4 hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <CourseBody course={c} stats={byCourse.get(c.id)} />
              <CourseTotalSummary totals={totals.get(c.id) ?? []} />
              <span className="mt-3 flex items-center gap-1 text-sm font-medium text-primary">
                See exams <ChevronRightIcon className="size-4" aria-hidden />
              </span>
            </Link>
          </li>
        ))}
        {former.map((c) => (
          <li key={c.id} className="rounded-xl border bg-card p-4">
            <CourseBody course={c} stats={byCourse.get(c.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
