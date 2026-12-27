import { describe, expect, it } from "vitest";
import { readQuestionLines } from "@/lib/domain/question-file";
import { sameQuestionKey } from "@/lib/questions/same-question";
import { reviewErrors, reviewToInput, toReviewQuestion } from "./file-review";

const review = (text: string) =>
  readQuestionLines(text.split("\n").map((line) => ({ text: line }))).questions.map(
    toReviewQuestion,
  );
const MCQ = "1. Capital of France? [2]\nA. Rome\nB. Paris\nAnswer: B";
const errorsOf = (text: string, kind: "MCQ" | "WRITTEN_MCQ" = "WRITTEN_MCQ") =>
  [...reviewErrors(review(text), kind, []).values()][0];

describe("checking an uploaded file", () => {
  it("finds nothing wrong with complete questions", () => {
    expect(
      reviewErrors(review(`${MCQ}\n2. Why? [5]\nModel answer: So`), "WRITTEN_MCQ", []).size,
    ).toBe(0);
  });

  it.each([
    ["1. Capital? [2]\nA. x\nB. y", { options: "Tick the correct option" }],
    ["1. Capital?\nA. x\nB. y\nAnswer: A", { marks: expect.any(String) }],
    ["1. Capital? [2]\nA. x\nB.\nAnswer: A", { "options.1.text": "Option text is required" }],
    ["1. Capital? [2]\nA. x\nAnswer: A", { options: "Add at least 2 options" }],
    ["1. Why so? [2]", { explanation: "Write the model answer" }],
    ["1. [2]\nModel answer: x", { stem: expect.any(String) }],
  ])("%j", (text, expected) => {
    expect(errorsOf(text)).toEqual(expected);
  });

  it("reports a missing key together with missing marks", () => {
    expect(Object.keys(errorsOf("1. Capital?\nA. x\nB. y")!).sort()).toEqual(["marks", "options"]);
  });

  it("refuses a question twice, but not the same text with other options", () => {
    const again = review(`${MCQ}\n${MCQ}`);
    expect([...reviewErrors(again, "MCQ", []).keys()]).toEqual(["q1"]);
    expect([
      ...reviewErrors(again.slice(0, 1), "MCQ", [sameQuestionKey(again[0]!)]).keys(),
    ]).toEqual(["q0"]);
    const other = review(`${MCQ}\n${MCQ.replace("Rome", "Bonn")}`);
    expect(reviewErrors(other, "MCQ", []).size).toBe(0);
  });

  it("makes several ticks a multiple choice question", () => {
    const [q] = review(MCQ);
    expect(reviewToInput(q!)).toMatchObject({ type: "SINGLE_CHOICE" });
    q!.options[0]!.isCorrect = true;
    expect(reviewToInput(q!)).toMatchObject({ type: "MULTIPLE_CHOICE", scoringMode: "PARTIAL" });
  });

  it("keeps an answer that fits no option as a note", () => {
    expect(review(MCQ.replace("Answer: B", "Answer: D"))[0]!.notes).toEqual([
      "The answer “D” does not match an option.",
    ]);
  });
});
