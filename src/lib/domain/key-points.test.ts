import { describe, expect, it } from "vitest";
import {
  answerWords,
  findKeyPoints,
  formatKeyPoint,
  formatKeyPoints,
  keyPointCents,
  parseKeyPoints,
  type KeyPoint,
} from "./key-points";

const points: KeyPoint[] = [
  { phrases: ["photosynthesis", "photo synthesis"], weight: 2 },
  { phrases: ["chlorophyll"], weight: 1 },
  { phrases: ["sunlight", "light energy"], weight: 1 },
];

describe("answerWords", () => {
  it("drops punctuation, folds case and keeps Bangla vowel signs", () => {
    expect(answerWords("Plants use SUNLIGHT, water & CO₂.")).toEqual([
      "plants",
      "use",
      "sunlight",
      "water",
      "co2",
    ]);
    expect(answerWords("সালোকসংশ্লেষণ হয়।")).toEqual(["সালোকসংশ্লেষণ", "হয়"]);
  });
});

describe("findKeyPoints", () => {
  it("finds any phrase of a point as whole words, ignoring case and punctuation", () => {
    expect(findKeyPoints("In Photo-Synthesis, leaves use light energy.", points)).toEqual([
      true,
      false,
      true,
    ]);
  });
  it("does not match inside a longer word", () => {
    expect(findKeyPoints("Chlorophylls are pigments.", points)).toEqual([false, false, false]);
  });
  it("matches word beginnings with a trailing *", () => {
    const stems: KeyPoint[] = [{ phrases: ["photosynth*"], weight: 1 }];
    expect(findKeyPoints("a photosynthetic cell", stems)).toEqual([true]);
    expect(findKeyPoints("photo synthesis", stems)).toEqual([false]);
  });
  it("needs the words of a phrase together and in order", () => {
    expect(findKeyPoints("light gives the plant energy", points)).toEqual([false, false, false]);
  });
  it("works for Bangla answers", () => {
    const bangla: KeyPoint[] = [{ phrases: ["সালোকসংশ্লেষণ"], weight: 1 }];
    expect(findKeyPoints("উদ্ভিদে সালোকসংশ্লেষণ হয়।", bangla)).toEqual([true]);
  });
});

describe("keyPointCents", () => {
  it("gives the weighted share of the marks", () => {
    // 2 + 1 of 4 weight → 3/4 of 10 marks.
    expect(keyPointCents(1000, points, [true, false, true])).toBe(750);
    expect(keyPointCents(1000, points, [true, true, true])).toBe(1000);
    expect(keyPointCents(1000, points, [false, false, false])).toBe(0);
  });
  it("rounds half up to a hundredth of a mark", () => {
    const three: KeyPoint[] = [1, 1, 1].map((weight) => ({ phrases: ["x"], weight }));
    expect(keyPointCents(100, three, [true, false, false])).toBe(33);
    expect(keyPointCents(100, three, [true, true, false])).toBe(67);
    expect(keyPointCents(1, [{ phrases: ["x"], weight: 2 }, ...three.slice(0, 2)], [true])).toBe(1);
  });
  it("is 0 without points", () => {
    expect(keyPointCents(1000, [], [])).toBe(0);
  });
});

describe("text form", () => {
  it("parses lines or semicolons, | alternatives and a weight in brackets", () => {
    expect(
      parseKeyPoints("photosynthesis | photo synthesis (2)\nchlorophyll; sunlight|light energy"),
    ).toEqual(points);
  });
  it("keeps brackets that are not a weight", () => {
    expect(parseKeyPoints("ATP (adenosine triphosphate)")).toEqual([
      { phrases: ["ATP (adenosine triphosphate)"], weight: 1 },
    ]);
  });
  it("passes a non-whole weight on for validation", () => {
    expect(parseKeyPoints("oxygen (2.5)")).toEqual([{ phrases: ["oxygen"], weight: 2.5 }]);
  });
  it("ignores blank lines", () => {
    expect(parseKeyPoints("\n  \n;")).toEqual([]);
  });
  it("round-trips through the text form", () => {
    expect(formatKeyPoint(points[0]!)).toBe("photosynthesis | photo synthesis (2)");
    expect(parseKeyPoints(formatKeyPoints(points))).toEqual(points);
    expect(parseKeyPoints(formatKeyPoints(points, "; "))).toEqual(points);
  });
});
