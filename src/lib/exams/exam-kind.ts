import type { ExamKind } from "@/generated/prisma/enums";
import type { QuestionType } from "@/lib/questions/constants";

export type { ExamKind };

export const EXAM_KINDS = ["MCQ", "WRITTEN_MCQ"] as const satisfies readonly ExamKind[];

export const EXAM_KIND_LABEL: Record<ExamKind, string> = {
  MCQ: "MCQ only",
  WRITTEN_MCQ: "Written + MCQ",
};

export const EXAM_KIND_HINT: Record<ExamKind, string> = {
  MCQ: "Students choose from options.",
  WRITTEN_MCQ: "Students also write answers on paper and upload photos.",
};

/** An MCQ exam cannot hold written questions. Exams without a kind (older ones) allow all. */
export function kindAllows(kind: ExamKind | null, type: QuestionType): boolean {
  return kind !== "MCQ" || type !== "ESSAY";
}

/**
 * The types offered when writing a question inside an exam. The other types still work and can
 * come from the question bank; `current` keeps the type of a question that is being edited.
 */
export function offeredQuestionTypes(
  kind: ExamKind | null,
  current?: QuestionType,
): QuestionType[] {
  const offered: QuestionType[] = ["SINGLE_CHOICE", "MULTIPLE_CHOICE"];
  if (kindAllows(kind, "ESSAY")) offered.push("ESSAY");
  if (current && !offered.includes(current)) offered.push(current);
  return offered;
}
