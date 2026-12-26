import { describe, expect, it } from "vitest";
import { readPaperReply, type PaperReply } from "./question-paper";

type Item = PaperReply["questions"][number];
const mcq = (over: Partial<Item> = {}): Item => ({
  kind: "MCQ",
  text: " 2 + 2 = ? ",
  options: ["3", "4"],
  correctOptions: [],
  modelAnswer: "",
  marks: 1,
  hasPicture: false,
  unclear: "",
  ...over,
});
const written = (over: Partial<Item> = {}) =>
  mcq({ kind: "WRITTEN", text: "Explain.", options: [], ...over });
const read = (...questions: Item[]) => readPaperReply({ questions }, { written: true }).questions;

describe("readPaperReply", () => {
  it("leaves the key, model answer and marks to the teacher when the paper has none", () => {
    const [a, b] = read(mcq({ marks: 0 }), written({ marks: 0 }));
    expect(a).toMatchObject({ type: "SINGLE_CHOICE", stem: "2 + 2 = ?", marks: "" });
    expect(a!.options.some((o) => o.isCorrect)).toBe(false);
    expect(a!.notes).toHaveLength(2);
    expect(b).toMatchObject({ type: "ESSAY", modelAnswer: "", marks: "", options: [] });
    expect(b!.notes).toHaveLength(2);
  });

  it("uses a key shown on the paper and asks to check it", () => {
    const [one, two] = read(
      mcq({ correctOptions: [2], marks: 1.5 }),
      mcq({ options: ["a", "b", "c"], correctOptions: [1, 3] }),
    );
    expect(one!.options).toEqual([
      { text: "3", isCorrect: false },
      { text: "4", isCorrect: true },
    ]);
    expect(one!.marks).toBe("1.5");
    expect(one!.notes).toEqual(["The correct answer was read from the paper. Check it."]);
    expect(two!.type).toBe("MULTIPLE_CHOICE");
  });

  it("ignores a key or marks that cannot be right", () => {
    for (const correctOptions of [[0], [5], [1, 9], [1.5]]) {
      expect(read(mcq({ correctOptions }))[0]!.options.every((o) => !o.isCorrect)).toBe(true);
    }
    expect(read(mcq({ marks: -2 }), mcq({ marks: 5000 })).map((q) => q.marks)).toEqual(["", ""]);
  });

  it("drops blank options without moving the key", () => {
    const [q] = read(mcq({ options: ["", "x", "y"], correctOptions: [3] }));
    expect(q!.options).toEqual([
      { text: "x", isCorrect: false },
      { text: "y", isCorrect: true },
    ]);
  });

  it("reports unclear text and pictures, and skips empty questions", () => {
    const result = read(mcq({ text: "  " }), written({ hasPicture: true, unclear: "last word" }));
    expect(result).toHaveLength(1);
    expect(result[0]!.notes.slice(0, 2)).toEqual([
      "Hard to read: last word",
      "This question has a picture on the paper. Add it below.",
    ]);
  });

  it("counts written questions left out of an MCQ only exam", () => {
    const draft = readPaperReply({ questions: [mcq(), written()] }, { written: false });
    expect(draft.questions).toHaveLength(1);
    expect(draft.leftOut).toBe(1);
  });
});
