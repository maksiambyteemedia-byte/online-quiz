import { ArrowLeftIcon, ClipboardListIcon, DownloadIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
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
import { PartMark } from "@/features/course-totals/components/part-mark";
import { getBatchCourseTotals } from "@/features/course-totals/queries";
import { averageText, CLASS_TESTS, COURSE_ROLE_LABEL } from "@/lib/domain/course-total";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "Course marks" };

export default async function CourseMarksPage({
  params,
}: PageProps<"/teacher/groups/[groupId]/marks/[subjectId]">) {
  await requireRole("TEACHER");
  const { groupId, subjectId } = await params;
  const data = await getBatchCourseTotals(groupId, subjectId, new Date());
  if (!data) notFound();
  const { batch, course, rows } = data;

  return (
    <>
      <PageHeader
        title={`${course.name}: marks`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Link
              href={`/teacher/groups/${batch.id}`}
              className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
            >
              <ArrowLeftIcon className="size-3.5" aria-hidden /> {batch.name}
            </Link>
            <span aria-hidden>·</span>
            {course.code}
          </span>
        }
        actions={
          rows.length > 0 && data.hasExams ? (
            <Button asChild variant="outline">
              <a href={`/api/groups/${batch.id}/marks/${course.id}/export`}>
                <DownloadIcon aria-hidden /> Excel
              </a>
            </Button>
          ) : null
        }
      />
      <p className="mb-4 max-w-prose text-sm text-muted-foreground">
        The average of the two class tests, out of {course.classTestPercent}, appears when both have
        a result. A test that was not taken counts as 0 once it has closed. Results that students
        cannot see yet are not counted.
      </p>
      {!data.hasExams ? (
        <EmptyState
          icon={ClipboardListIcon}
          title="No class test yet"
          description="In an exam's settings, choose Class Test 1 or Class Test 2 under “Counts as”."
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={ClipboardListIcon}
          title="No approved students yet"
          description="An administrator approves students who join."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead>Average</TableHead>
              {CLASS_TESTS.map((part) => (
                <TableHead key={part}>{COURSE_ROLE_LABEL[part]}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ student, marks }) => (
              <TableRow key={student.id}>
                <TableCell className="min-w-32 whitespace-normal">
                  <span className="block font-medium wrap-break-word">{student.name}</span>
                  {student.studentNo ? (
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      ID {student.studentNo}
                    </span>
                  ) : null}
                  <span className="block text-xs wrap-anywhere text-muted-foreground">
                    {student.email}
                  </span>
                </TableCell>
                <TableCell className="font-medium tabular-nums">
                  {averageText(marks) ?? "—"}
                </TableCell>
                {CLASS_TESTS.map((part) => (
                  <TableCell key={part}>
                    <PartMark part={marks.parts[part]} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
