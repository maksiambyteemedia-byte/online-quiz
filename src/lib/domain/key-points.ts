import { normalizeAnswerText } from "./text";

/**
 * Key points: automatic marking of typed written answers (Phase 12). Pure functions only.
 *
 * A key point is one idea a good answer contains, written as one or more phrases that mean the
 * same ("photosynthesis | photo synthesis"). It counts as found when any of its phrases appears
 * in the answer as whole words, in order. Matching ignores case, extra spaces and punctuation,
 * and folds compatibility characters (NFKC); a word ending in * matches every word that starts
 * with it ("photosynth*" finds "photosynthesis" and "photosynthetic").
 *
 * Each point has a weight (1–10, default 1). The answer earns the question's marks times the
 * weight of the points it contains divided by the weight of all points, rounded half up to a
 * hundredth of a mark.
 */
export type KeyPoint = { phrases: string[]; weight: number };

export const KEY_POINT_LIMITS = {
  pointsMax: 20,
  phrasesMax: 10,
  phraseMax: 100,
  weightMax: 10,
} as const;

type PhraseWord = { stem: string; prefix: boolean };

/** Words of an answer: letters, digits and combining marks (Bangla vowel signs). */
export function answerWords(text: string): string[] {
  return normalizeAnswerText(text)
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean);
}

/** Words of a phrase; a trailing * turns a word into a prefix. */
export function phraseWords(phrase: string): PhraseWord[] {
  return normalizeAnswerText(phrase)
    .split(/[^\p{L}\p{N}\p{M}*]+/u)
    .map((word) => ({ stem: word.replace(/\*/g, ""), prefix: word.endsWith("*") }))
    .filter((word) => word.stem.length > 0);
}

function containsPhrase(answer: readonly string[], phrase: readonly PhraseWord[]): boolean {
  if (phrase.length === 0) return false;
  for (let start = 0; start + phrase.length <= answer.length; start++) {
    const matches = phrase.every((word, offset) => {
      const given = answer[start + offset] ?? "";
      return word.prefix ? given.startsWith(word.stem) : given === word.stem;
    });
    if (matches) return true;
  }
  return false;
}

/** For each key point, whether the answer contains it. */
export function findKeyPoints(answerText: string, points: readonly KeyPoint[]): boolean[] {
  const answer = answerWords(answerText);
  return points.map((point) =>
    point.phrases.some((phrase) => containsPhrase(answer, phraseWords(phrase))),
  );
}

/** marks × found weight ÷ total weight, in hundredths of a mark, rounded half up. */
export function keyPointCents(
  marksCents: number,
  points: readonly KeyPoint[],
  found: readonly boolean[],
): number {
  const total = points.reduce((sum, point) => sum + point.weight, 0);
  if (total <= 0) return 0;
  const earned = points.reduce((sum, point, i) => sum + (found[i] ? point.weight : 0), 0);
  return Math.floor((2 * marksCents * earned + total) / (2 * total));
}

/** "photosynthesis | photo synthesis (2)"; a weight of 1 is not written. */
export function formatKeyPoint(point: KeyPoint): string {
  const phrases = point.phrases.join(" | ");
  return point.weight === 1 ? phrases : `${phrases} (${point.weight})`;
}

/** One point per line (editor) or "; " between points (spreadsheet cells). */
export function formatKeyPoints(points: readonly KeyPoint[], separator = "\n"): string {
  return points.map(formatKeyPoint).join(separator);
}

/**
 * Reads the text form: points on separate lines or separated by ";", phrases separated by
 * "|", and an optional weight in brackets at the end. The result is checked by the question
 * schema afterwards, so a bad weight such as "(2.5)" is passed on for it to report.
 */
export function parseKeyPoints(text: string): KeyPoint[] {
  return text
    .split(/\r?\n|;/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const weighted = /^(.*?)\s*\(\s*(\d+(?:[.,]\d+)?)\s*\)$/.exec(part);
      const body = weighted ? (weighted[1] ?? "") : part;
      const weight = weighted ? Number((weighted[2] ?? "").replace(",", ".")) : 1;
      const phrases = body
        .split("|")
        .map((phrase) => phrase.trim())
        .filter(Boolean);
      return { phrases, weight };
    });
}
