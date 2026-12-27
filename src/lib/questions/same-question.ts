import { normalizeAnswerText } from "@/lib/domain/text";

/**
 * Two questions are the same when text and options agree. The options count, because many MCQs
 * share a text such as "Choose the correct sentence".
 */
export function sameQuestionKey(q: { stem: string; options: readonly { text: string }[] }): string {
  return JSON.stringify([
    normalizeAnswerText(q.stem),
    ...q.options.map((o) => normalizeAnswerText(o.text)).sort(),
  ]);
}
