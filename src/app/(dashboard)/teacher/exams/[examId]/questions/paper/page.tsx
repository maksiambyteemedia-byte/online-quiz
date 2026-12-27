import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FormAlert } from "@/components/forms/form-alert";
import { PageHeader } from "@/components/page-header";
import { getExamQuestionContext } from "@/features/exams/queries";
import { PaperImport } from "@/features/questions/components/paper-import";
import { requireRole } from "@/lib/rbac/guards";
import { isAiConfigured } from "@/lib/server/anthropic";

export const metadata: Metadata = { title: "Upload question paper" };

export default async function QuestionPaperPage({
  params,
}: PageProps<"/teacher/exams/[examId]/questions/paper">) {
  const user = await requireRole("TEACHER");
  const { examId } = await params;
  const context = await getExamQuestionContext(user, examId, null, new Date());
  if (!context) notFound();
  if (!context.permissions.canEditQuestions) redirect(`/teacher/exams/${examId}/edit`);

  return (
    <>
      <PageHeader
        title="Upload question paper"
        description={
          <Link
            href={`/teacher/exams/${examId}/edit`}
            className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
          >
            <ArrowLeftIcon className="size-3.5" aria-hidden /> {context.exam.title} ·{" "}
            {context.exam.subject.code}
          </Link>
        }
      />
      {isAiConfigured() ? (
        <PaperImport examId={examId} examKind={context.exam.kind} />
      ) : (
        <FormAlert variant="info">
          Reading photos is not set up yet. Ask the administrator to add the AI key, or go back and
          upload a Word or PDF file.
        </FormAlert>
      )}
    </>
  );
}
