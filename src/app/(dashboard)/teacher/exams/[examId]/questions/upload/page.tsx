import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { getExamQuestionContext } from "@/features/exams/queries";
import { QuestionFileImport } from "@/features/questions/components/question-file-import";
import { requireRole } from "@/lib/rbac/guards";

export const metadata: Metadata = { title: "Upload questions" };

export default async function UploadQuestionsPage({
  params,
}: PageProps<"/teacher/exams/[examId]/questions/upload">) {
  const user = await requireRole("TEACHER");
  const { examId } = await params;
  const context = await getExamQuestionContext(user, examId, null, new Date());
  if (!context) notFound();
  if (!context.permissions.canEditQuestions) redirect(`/teacher/exams/${examId}/edit`);

  return (
    <>
      <PageHeader
        title="Upload questions"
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
      <QuestionFileImport examId={examId} examKind={context.exam.kind} />
    </>
  );
}
