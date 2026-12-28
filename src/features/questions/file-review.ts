import type { FilePicture, FileQuestion } from "@/lib/domain/question-file";
import type { ExamKind } from "@/lib/exams/exam-kind";
import { sameQuestionKey } from "@/lib/questions/same-question";
import { examQuestionSchema } from "@/lib/validation/question";

/** The check of an uploaded question file before it is saved. Pure, so it is unit-tested. */

export type QuestionFilePreview = {
  questions: FileQuestion[];
  warnings: string[];
  leftOut: string[];
  /** Written questions that do not fit an "MCQ only" exam. */
  writtenLeftOut: number;
  /** `sameQuestionKey` of the questions the exam already has. */
  inExam: string[];
};

export type ReviewQuestion = {
  key: string;
  /** The number in the file, so the teacher finds it there. */
  number: number;
  written: boolean;
  stem: string;
  options: { key: string; text: string; isCorrect: boolean }[];
  modelAnswer: string;
  marks: string;
  imageId: string;
  imageAlt: string;
  /** The picture the file has for this question, until it is copied. */
  picture: FilePicture | null;
  /** What the file said that could not be used, for example an answer that fits no option. */
  notes: string[];
};

export function toReviewQuestion(q: FileQuestion, index: number): ReviewQuestion {
  return {
    key: `q${index}`,
    number: q.number,
    written: q.type === "ESSAY",
    stem: q.stem,
    options: q.options.map((o, i) => ({ ...o, key: `o${i}` })),
    modelAnswer: q.modelAnswer,
    marks: q.marks,
    imageId: "",
    imageAlt: "",
    picture: q.pictures[0] ?? null,
    notes: q.problems.filter((p) => p.includes("“")),
  };
}

export const PICTURE_LOST =
  "The picture could not be copied from the file. Add a screenshot of it below.";

/** Puts a copied picture (null = failed) into its question, unless the teacher chose another. */
export function withPicture(q: ReviewQuestion, imageId: string | null): ReviewQuestion {
  if (!q.picture) return q;
  const done = { ...q, picture: null };
  if (q.imageId) return done;
  if (!imageId) return { ...done, notes: [...q.notes, PICTURE_LOST] };
  // A start for the description, which is required; the teacher can say more.
  const title = q.stem.split("\n")[0]!.trim().slice(0, 120);
  return {
    ...done,
    imageId,
    imageAlt: q.imageAlt || `Picture for question ${q.number}: ${title}`,
  };
}

/** The input of the shared question schema; several correct options make it multiple choice. */
export function reviewToInput(q: ReviewQuestion): Record<string, unknown> {
  const common = {
    bankId: "exam",
    stem: q.stem,
    difficulty: "MEDIUM",
    marks: q.marks,
    topicIds: [],
    imageId: q.imageId,
    imageAlt: q.imageId ? q.imageAlt : "",
  };
  if (q.written) return { ...common, type: "ESSAY", explanation: q.modelAnswer };
  const options = q.options.map(({ text, isCorrect }) => ({ text, isCorrect }));
  return options.filter((o) => o.isCorrect).length > 1
    ? { ...common, type: "MULTIPLE_CHOICE", scoringMode: "PARTIAL", options }
    : { ...common, type: "SINGLE_CHOICE", options };
}

/** Field ("stem", "marks", "options", "options.1.text", …) → what is wrong with it. */
export type ReviewErrors = Record<string, string>;

export function reviewErrors(
  questions: readonly ReviewQuestion[],
  kind: ExamKind | null,
  inExam: readonly string[],
): Map<string, ReviewErrors> {
  const schema = examQuestionSchema(kind);
  const seen = new Set(inExam);
  const out = new Map<string, ReviewErrors>();
  for (const q of questions) {
    const errors: ReviewErrors = {};
    const parsed = schema.safeParse(reviewToInput(q));
    for (const issue of parsed.error?.issues ?? []) {
      errors[issue.path.join(".")] ??= issue.message;
    }
    // Shown even while other fields are wrong; the schema looks at the key only after them.
    if (!q.written && !q.options.some((o) => o.isCorrect)) {
      errors.options = "Tick the correct option";
    }
    const key = sameQuestionKey({ stem: q.stem, options: q.written ? [] : q.options });
    if (q.stem.trim() && seen.has(key)) errors.stem ??= "This question is already in the exam";
    seen.add(key);
    if (Object.keys(errors).length > 0) out.set(q.key, errors);
  }
  return out;
}
