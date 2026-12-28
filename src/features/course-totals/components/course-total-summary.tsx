import { averageText, CLASS_TESTS, COURSE_ROLE_LABEL } from "@/lib/domain/course-total";
import type { StudentCourseTotal } from "../queries";
import { PartMark } from "./part-mark";

/** On a student's course card. The batch is named only when two of them take the course. */
export function CourseTotalSummary({ totals }: { totals: StudentCourseTotal[] }) {
  return totals.map(({ groupId, groupName, marks }) => (
    <span key={groupId} className="mt-3 block border-t pt-3 text-sm">
      {totals.length > 1 ? <span className="mb-1 block font-medium">{groupName}</span> : null}
      {CLASS_TESTS.map((part) => (
        <span key={part} className="flex justify-between gap-3 py-0.5">
          <span>{COURSE_ROLE_LABEL[part]}</span>
          <span className="text-right">
            <PartMark part={marks.parts[part]} />
          </span>
        </span>
      ))}
      <span className="flex justify-between gap-3 py-0.5 font-medium">
        <span>Class test average</span>
        <span className="text-right tabular-nums">
          {averageText(marks) ?? (
            <span className="font-normal text-muted-foreground">After both tests</span>
          )}
        </span>
      </span>
    </span>
  ));
}
