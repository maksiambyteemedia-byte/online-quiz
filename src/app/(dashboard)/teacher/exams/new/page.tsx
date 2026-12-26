import { BookOpenIcon } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { ExamSettingsForm } from "@/features/exams/components/exam-settings-form";
import { getNewExamChoices } from "@/features/exams/queries";
import { requireRole } from "@/lib/rbac/guards";
import { firstParam } from "@/lib/search-params";

export const metadata: Metadata = { title: "New exam" };

export default async function NewExamPage({ searchParams }: PageProps<"/teacher/exams/new">) {
  const user = await requireRole("TEACHER");
  const choices = await getNewExamChoices(user.id);
  // "Create exam" on a batch page links here with ?batch=<groupId>&course=<subjectId>.
  const params = await searchParams;
  return (
    <>
      <PageHeader
        title="New exam"
        description="Step 1 of 3: batch, course, type and time. Then write the questions and publish."
      />
      {choices.courses.length === 0 ? (
        <EmptyState
          icon={BookOpenIcon}
          title="No courses yet"
          description="An administrator adds courses to the batches. You can create exams once they do."
        />
      ) : (
        <Card className="max-w-3xl">
          <CardContent>
            <ExamSettingsForm
              mode="create"
              choices={choices}
              defaultGroupId={firstParam(params, "batch")}
              defaultSubjectId={firstParam(params, "course")}
            />
          </CardContent>
        </Card>
      )}
    </>
  );
}
