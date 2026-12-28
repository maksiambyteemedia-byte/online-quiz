import { ArrowLeftIcon, PlusIcon, SettingsIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LocalTime } from "@/components/local-time";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExamPhaseBadge } from "@/features/exams/components/exam-phase-badge";
import { getTeacherGroup } from "@/features/groups/queries";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "Batch" };

export default async function BatchPage({ params }: PageProps<"/teacher/groups/[groupId]">) {
  const user = await requireRole("TEACHER");
  const { groupId } = await params;
  const batch = await getTeacherGroup(user, groupId, new Date());
  if (!batch) notFound();

  return (
    <>
      <PageHeader
        title={batch.name}
        description={
          <Link
            href="/teacher/groups"
            className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
          >
            <ArrowLeftIcon className="size-3.5" aria-hidden /> All batches
          </Link>
        }
        actions={
          batch.isMine ? (
            <Button asChild variant="outline">
              <Link href={`/teacher/groups/${batch.id}/manage`}>
                <SettingsIcon aria-hidden /> Manage batch
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Courses ({batch.courses.length})</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {batch.courses.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  This batch has no courses yet. Ask an administrator to add them.
                </p>
              ) : (
                <ul className="divide-y">
                  {batch.courses.map((c) => (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="font-medium wrap-break-word">{c.name}</p>
                        <p className="text-sm text-muted-foreground">{c.code}</p>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/teacher/groups/${batch.id}/marks/${c.id}`}>
                            Marks<span className="sr-only"> in {c.name}</span>
                          </Link>
                        </Button>
                        <Button asChild size="sm">
                          <Link href={`/teacher/exams/new?batch=${batch.id}&course=${c.id}`}>
                            <PlusIcon aria-hidden /> Create exam
                            <span className="sr-only"> in {c.name}</span>
                          </Link>
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>My exams for this batch ({batch.exams.length})</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {batch.exams.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No exams yet. Choose a course above to create one.
                </p>
              ) : (
                <ul className="divide-y">
                  {batch.exams.map((e) => (
                    <li
                      key={e.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/teacher/exams/${e.id}`}
                          className="font-medium wrap-break-word underline-offset-4 hover:underline"
                        >
                          {e.title}
                        </Link>
                        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                          {e.subject.code}
                          <LocalTime iso={e.startsAt.toISOString()} timeStyle="short" />
                          <ExamPhaseBadge phase={e.phase} />
                        </p>
                      </div>
                      <Button asChild size="sm" variant="outline" className="shrink-0">
                        {e.status === "DRAFT" ? (
                          <Link href={`/teacher/exams/${e.id}/edit`}>
                            Edit<span className="sr-only"> {e.title}</span>
                          </Link>
                        ) : (
                          <Link href={`/teacher/exams/${e.id}/results`}>
                            Results<span className="sr-only"> of {e.title}</span>
                          </Link>
                        )}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="min-w-0 self-start">
          <CardHeader>
            <CardTitle>
              <h2>Students ({batch.students.length})</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {batch.students.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No approved students yet. An administrator approves students who join.
              </p>
            ) : (
              <ul className="divide-y">
                {batch.students.map((s) => (
                  <li key={s.id} className="py-2 first:pt-0 last:pb-0">
                    <p className="text-sm font-medium wrap-break-word">{s.name}</p>
                    {s.studentNo ? (
                      <p className="text-sm text-muted-foreground tabular-nums">ID {s.studentNo}</p>
                    ) : null}
                    <p className="text-sm wrap-anywhere text-muted-foreground">{s.email}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
