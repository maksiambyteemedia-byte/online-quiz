import { COURSE_ROLE_LABEL, TOTAL_PARTS, totalText } from "@/lib/domain/course-total";
import type { StudentCourseTotal } from "../queries";
import { PartMark } from "./part-mark";

/** On a student's course card. The batch is named only when two of them take the course. */
export function CourseTotalSummary({ totals }: { totals: StudentCourseTotal[] }) {
  return totals.map(({ groupId, groupName, total }) => (
    <span key={groupId} className="mt-3 block border-t pt-3 text-sm">
      {totals.length > 1 ? <span className="mb-1 block font-medium">{groupName}</span> : null}
      {TOTAL_PARTS.map((part) => (
        <span key={part} className="flex justify-between gap-3 py-0.5">
          <span>{COURSE_ROLE_LABEL[part]}</span>
          <span className="text-right">
            <PartMark part={total.parts[part]} />
          </span>
        </span>
      ))}
      <span className="flex justify-between gap-3 py-0.5 font-medium">
        <span>Course total</span>
        <span className="text-right tabular-nums">{totalText(total) ?? "No marks yet"}</span>
      </span>
    </span>
  ));
}
