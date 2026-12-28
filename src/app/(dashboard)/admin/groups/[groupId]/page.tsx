import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GroupForm } from "@/features/groups/components/group-form";
import { MembersPanel } from "@/features/groups/components/members-panel";
import { getGroupForManage, listMoveTargets } from "@/features/groups/queries";
import { listAllSubjectsForForms } from "@/features/admin/queries";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "Batch" };

export default async function AdminGroupPage({ params }: PageProps<"/admin/groups/[groupId]">) {
  const user = await requireRole("ADMIN");
  const { groupId } = await params;
  const [group, subjects, moveTargets] = await Promise.all([
    getGroupForManage(user, groupId),
    listAllSubjectsForForms(),
    listMoveTargets(groupId),
  ]);
  if (!group) notFound();
  const courses = group.subjects.map((s) => s.subject);
  const editable = new Set(subjects.map((s) => s.id));

  return (
    <>
      <PageHeader
        title={group.name}
        description={
          <Link
            href="/admin/groups"
            className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
          >
            <ArrowLeftIcon className="size-3.5" aria-hidden /> All batches
          </Link>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Students ({group.members.length})</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <MembersPanel group={group} canApprove moveTargets={moveTargets} />
          </CardContent>
        </Card>
        <Card className="self-start">
          <CardHeader>
            <CardTitle>
              <h2>Details</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <GroupForm
              basePath="/admin/groups"
              groupId={group.id}
              subjects={subjects.map(({ id, code, name }) => ({ id, code, name }))}
              initial={{
                name: group.name,
                code: group.code,
                description: group.description ?? "",
                subjectIds: courses.filter((c) => editable.has(c.id)).map((c) => c.id),
              }}
              keptCourses={courses.filter((c) => !editable.has(c.id))}
              remove={{
                batch: {
                  id: group.id,
                  name: group.name,
                  students: group.members.length,
                  exams: group._count.assignments,
                },
                targets: moveTargets,
              }}
            />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
