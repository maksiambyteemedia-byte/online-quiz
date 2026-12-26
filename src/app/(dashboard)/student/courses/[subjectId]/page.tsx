import { ArrowLeftIcon, CalendarClockIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { getStudentCourse } from "@/features/dashboard/queries";
import {
  groupStudentExams,
  StudentExamSection,
} from "@/features/exams/components/student-exam-section";
import { listStudentExams } from "@/features/exams/queries";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "Course" };

export default async function StudentCoursePage({
  params,
}: PageProps<"/student/courses/[subjectId]">) {
  const user = await requireRole("STUDENT");
  const { subjectId } = await params;
  const [course, allExams] = await Promise.all([
    getStudentCourse(user.id, subjectId),
    listStudentExams(user.id, new Date()),
  ]);
  if (!course) notFound();
  const exams = allExams.filter((e) => e.subject.id === course.id);
  const { open, upcoming, closed } = groupStudentExams(exams);

  return (
    <>
      <PageHeader
        title={course.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Link
              href="/student"
              className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
            >
              <ArrowLeftIcon className="size-3.5" aria-hidden /> My exams
            </Link>
            <span aria-hidden>·</span>
            {course.code}
          </span>
        }
      />
      {exams.length === 0 ? (
        <EmptyState
          icon={CalendarClockIcon}
          title="No exams in this course yet"
          description="You get a notification when your teacher publishes one."
        />
      ) : (
        <>
          <StudentExamSection id="open-heading" title="Open now" exams={open} />
          <StudentExamSection id="upcoming-heading" title="Upcoming" exams={upcoming} />
          <StudentExamSection id="closed-heading" title="Past exams" exams={closed} />
        </>
      )}
    </>
  );
}
