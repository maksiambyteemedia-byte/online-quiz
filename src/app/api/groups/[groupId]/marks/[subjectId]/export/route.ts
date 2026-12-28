import { getBatchCourseTotals } from "@/features/course-totals/queries";
import type { PartResult } from "@/lib/domain/course-total";
import { tablesToXlsx } from "@/lib/export/table";
import { authorizeRequest } from "@/lib/rbac/guards";
import { audit } from "@/lib/server/audit";
import { clientIpFrom, userAgentFrom } from "@/lib/server/client-ip";
import { attachmentHeaders, authErrorStatus, jsonError, todayStamp } from "@/lib/server/http";
import { limitDownloads } from "@/lib/server/rate-limit";

function percent(part: PartResult): number | string | null {
  if (part.status === "SCORED") return Number(part.percentage);
  if (part.status === "MISSED") return 0;
  return part.status === "WAITING" ? "no result yet" : null;
}

/** GET: class test marks and their average of a batch in one course, as an Excel file (teachers). */
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/groups/[groupId]/marks/[subjectId]/export">,
): Promise<Response> {
  const authz = await authorizeRequest({ permission: "result:export" });
  if (!authz.ok) return jsonError(authErrorStatus(authz.reason), authz.error);
  if (authz.user.role !== "TEACHER") return jsonError(403, "Only teachers can download this.");
  const limited = await limitDownloads(authz.user.id);
  if (limited) return limited;
  const { groupId, subjectId } = await ctx.params;
  const now = new Date();
  const data = await getBatchCourseTotals(groupId, subjectId, now);
  if (!data) return jsonError(404, "Course not found in this batch.");
  const { batch, course } = data;

  const file = await tablesToXlsx([
    {
      name: "Course marks",
      columns: [
        { key: "student", header: "Student", width: 24 },
        { key: "studentNo", header: "Student ID", width: 20 },
        { key: "email", header: "Email", width: 30 },
        { key: "ct1", header: "Class Test 1 (%)", width: 16 },
        { key: "ct2", header: "Class Test 2 (%)", width: 16 },
        { key: "averagePercent", header: "Average (%)", width: 14 },
        { key: "average", header: `Average (out of ${course.classTestPercent})`, width: 20 },
      ],
      rows: data.rows.map(({ student, marks }) => ({
        student: student.name,
        studentNo: student.studentNo,
        email: student.email,
        ct1: percent(marks.parts.CLASS_TEST_1),
        ct2: percent(marks.parts.CLASS_TEST_2),
        averagePercent: marks.average && Number(marks.average.percentage),
        average: marks.average && Number(marks.average.marks),
      })),
    },
  ]);
  await audit({
    actorId: authz.user.id,
    action: "result.export",
    entityType: "Group",
    entityId: batch.id,
    metadata: { format: "xlsx", subjectId: course.id, rows: data.rows.length },
    ip: clientIpFrom(request.headers),
    userAgent: userAgentFrom(request.headers),
  });
  return new Response(file, {
    headers: attachmentHeaders(
      `marks-${course.code.toLowerCase()}-${batch.name.toLowerCase().slice(0, 40)}-${todayStamp(now)}.xlsx`,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ),
  });
}
