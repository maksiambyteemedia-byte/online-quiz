import { describe, expect, it } from "vitest";
import { draftToInput, emptyDraft } from "./draft";

const draft = (options: Array<[string, boolean]>) =>
  draftToInput({
    ...emptyDraft(),
    options: options.map(([text, isCorrect]) => ({ text, isCorrect })),
  }).options as Array<{ text: string }>;

describe("draftToInput", () => {
  it("leaves out option boxes the teacher did not use", () => {
    expect(
      draft([
        ["Yes", true],
        ["No", false],
        ["", false],
        ["  ", false],
      ]).map((o) => o.text),
    ).toEqual(["Yes", "No"]);
  });

  it("keeps gaps, an empty correct option and at least two boxes, so they are reported", () => {
    expect(
      draft([
        ["Yes", true],
        ["", false],
        ["No", false],
      ]),
    ).toHaveLength(3);
    expect(
      draft([
        ["Yes", false],
        ["No", false],
        ["", true],
      ]),
    ).toHaveLength(3);
    expect(
      draft([
        ["", false],
        ["", false],
        ["", false],
      ]),
    ).toHaveLength(2);
  });
});
