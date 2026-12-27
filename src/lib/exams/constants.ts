import type { ResultsVisibility, ReviewMode } from "@/generated/prisma/enums";

export type { ResultsVisibility, ReviewMode };

export const RESULTS_VISIBILITIES = [
  "IMMEDIATE",
  "AFTER_CLOSE",
  "MANUAL",
] as const satisfies readonly ResultsVisibility[];
/** FULL once also showed correct answers. Older exams still store it; it now means RESPONSES. */
export const REVIEW_MODES = ["NONE", "RESPONSES"] as const satisfies readonly ReviewMode[];

export function currentReviewMode(stored: ReviewMode): (typeof REVIEW_MODES)[number] {
  return stored === "FULL" ? "RESPONSES" : stored;
}

export const RESULTS_VISIBILITY_LABEL: Record<ResultsVisibility, string> = {
  IMMEDIATE: "Automatically, as soon as every answer is marked",
  AFTER_CLOSE: "When the exam window closes",
  MANUAL: "When I release them",
};

export const REVIEW_MODE_LABEL: Record<ReviewMode, string> = {
  NONE: "Score only",
  RESPONSES: "Score and their own answers with marks",
  FULL: "Score and their own answers with marks",
};

export const EXAM_LIMITS = {
  titleMax: 200,
  instructionsMax: 5000,
  durationMax: 600,
  attemptsMax: 10,
  ruleCountMax: 100,
  passMarksMax: 100_000,
} as const;
