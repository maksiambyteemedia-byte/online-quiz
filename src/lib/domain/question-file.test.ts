import { describe, expect, it } from "vitest";
import { readQuestionLines } from "./question-file";
import { examQuestionSchema } from "@/lib/validation/question";

const read = (text: string) =>
  readQuestionLines(text.split("\n").map((line) => ({ text: line }))).questions;
const one = (text: string) => {
  const questions = read(text);
  expect(questions).toHaveLength(1);
  return questions[0]!;
};
const key = (q: { options: { isCorrect: boolean }[] }) =>
  q.options.flatMap((o, i) => (o.isCorrect ? [i] : []));

const MCQ = "1. Capital of France? [2]\nA. Rome\nB. Paris\nC. Bonn";

describe("reading MCQs", () => {
  it("reads question, options, key and marks", () => {
    expect(one(`${MCQ}\nAnswer: B`)).toEqual({
      number: 1,
      type: "SINGLE_CHOICE",
      stem: "Capital of France?",
      options: [
        { text: "Rome", isCorrect: false },
        { text: "Paris", isCorrect: true },
        { text: "Bonn", isCorrect: false },
      ],
      modelAnswer: "",
      marks: "2",
      problems: [],
      pictures: [],
    });
  });

  it.each([
    ["Ans: b", [1]],
    ["Correct answer: (B)", [1]],
    ["Answer - B. Paris", [1]],
    ["Answer: paris", [1]],
    ["Answer: A, C", [0, 2]],
    ["Answer: A and C", [0, 2]],
    ["Answer: AC", []],
    ["Answer: D", []],
    ["Answer: B. Rome", []],
  ])("%s", (line, expected) => {
    const q = one(`${MCQ}\n${line}`);
    expect(key(q)).toEqual(expected);
    expect(q.problems).toHaveLength(expected.length ? 0 : 1);
    expect(q.type).toBe(expected.length > 1 ? "MULTIPLE_CHOICE" : "SINGLE_CHOICE");
  });

  it("reads Bangla numbers, letters and labels without changing the text", () => {
    const q = one("প্রশ্ন ১২। ২০২৪ সালে কী হয়েছিল? [১.৫]\nক) এক\nখ) দুই\nসঠিক উত্তরঃ খ");
    expect(q).toMatchObject({
      number: 12,
      stem: "২০২৪ সালে কী হয়েছিল?".normalize("NFC"),
      marks: "1.5",
    });
    expect(key(q)).toEqual([1]);
  });

  it("reads options that share a line, by columns or tightly", () => {
    const texts = (t: string) => one(t).options.map((o) => o.text);
    expect(texts("1. Q? [1]\nA. x y\tB. z\nC. p    D. q   Answer: C")).toEqual([
      "x y",
      "z",
      "p",
      "q",
    ]);
    expect(texts("1. Q? [1]\n(a) x y (b) z (c) p\nAnswer: c")).toEqual(["x y", "z", "p"]);
    expect(texts("1. Q? [1]\nA. Vitamin B. group\nB. z\nAnswer: B")).toEqual([
      "Vitamin B. group",
      "z",
    ]);
  });

  it("drops control characters", () => {
    expect(one("1. Wh\u0000y\u0007? [1]\nModel answer: So").stem).toBe("Why?");
  });

  it("keeps ordinary words apart from labels", () => {
    const q = one(
      "1. Which clause?\nGroup by clause\nA. Group by\nB. Answer key\nAnswer: A\nMarks: 3",
    );
    expect(q).toMatchObject({ stem: "Which clause?\nGroup by clause", marks: "3", problems: [] });
  });
});

describe("reading written questions", () => {
  it("keeps the lines and numbered lists of a model answer", () => {
    const [a, b] = read(
      "1. Explain. [5]\nModel answer: Two points:\n1. First\n2. Second\n3. Third\n2. Next? [3]\nAnswer: Yes",
    );
    expect(a).toMatchObject({
      type: "ESSAY",
      modelAnswer: "Two points:\n1. First\n2. Second\n3. Third",
      problems: [],
    });
    expect(b).toMatchObject({ number: 2, stem: "Next?", modelAnswer: "Yes", marks: "3" });
  });

  it("puts parts (a), (b) back into the question", () => {
    expect(one("1. Answer both. [4]\n(a) What?\n(b) Why?\nModel answer: Because")).toMatchObject({
      type: "ESSAY",
      stem: "Answer both.\n(a) What?\n(b) Why?",
      options: [],
      marks: "4",
    });
  });

  it("adds up the marks of the parts, but only when every part has them", () => {
    const parts = (b: string) => one(`1. Both:\n(a) What? [2]\n(b) Why?${b}\nModel answer: So`);
    expect(parts(" [1.5]")).toMatchObject({ marks: "3.5", problems: [] });
    expect(parts("")).toMatchObject({ marks: "", problems: ["The marks are missing."] });
  });

  it("joins the broken lines of a PDF with spaces", () => {
    const { questions } = readQuestionLines([
      { text: "1. A long question that", wrapped: true },
      { text: "goes on [2]", wrapped: true },
      { text: "Model answer: some", wrapped: true },
      { text: "text", wrapped: true },
    ]);
    expect(questions[0]).toMatchObject({
      stem: "A long question that goes on",
      modelAnswer: "some text",
    });
  });
});

describe("marks without brackets, and marks of parts added up", () => {
  const written = (end: string) => one(`1. What is a process?${end}\nModel answer: So`);

  it.each([
    [" 5 marks", "5"],
    [" 1 mark", "1"],
    [" - 5 marks", "5"],
    ["\t2.5 marks.", "2.5"],
    ["\n5 marks", "5"],
    [" Marks: 5", "5"],
    [" Mark: 1", "1"],
    [" [2+3]", "5"],
    [" [2 + 3 + 1.5]", "6.5"],
    [" [2+3=5]", "5"],
    [" (2+3 marks)", "5"],
    ["\nMarks: 2+3", "5"],
  ])("reads %j", (end, marks) => {
    expect(written(end)).toMatchObject({ stem: "What is a process?", marks, problems: [] });
  });

  it.each([
    "Find the grade of a student who got 5 marks",
    "Find x if he lost 10 - 5 marks",
    "What is f(2+3)?",
    "Add it: (2+3)",
    "What is it? [2+3=6]",
    "Print this. Full marks: 30",
  ])("leaves %j as it is", (stem) => {
    expect(one(`1. ${stem}\nModel answer: So`)).toMatchObject({
      stem,
      marks: "",
      problems: ["The marks are missing."],
    });
  });

  it("reads them in MCQs and in lettered parts", () => {
    expect(one("1. Q one? 2 marks\nA. x\nB. 5 marks\nAnswer: A")).toMatchObject({
      marks: "2",
      options: [
        { text: "x", isCorrect: true },
        { text: "5 marks", isCorrect: false },
      ],
    });
    expect(one("1. Both:\na) What? 2 marks\nb) Why? Marks: 3\nModel answer: So")).toMatchObject({
      type: "ESSAY",
      marks: "5",
    });
  });

  it("keeps the points of a model answer in it", () => {
    const questions = read(
      "1. Why? [5]\nModel answer: Points:\n1. Definition: 2 marks\n2. Example: 3 marks\n2 marks\n2. How? 4 marks\nModel answer: So",
    );
    expect(questions.map((q) => [q.stem, q.marks])).toEqual([
      ["Why?", "5"],
      ["How?", "4"],
    ]);
    expect(questions[0]!.modelAnswer).toContain("2. Example: 3 marks\n2 marks");
  });
});

describe("what is missing is said, never guessed", () => {
  it.each([
    ["1. Q one?\nA. x\nB. y\nAnswer: A", "The marks are missing."],
    [MCQ, "The correct answer is missing."],
    ["1. Q one? [2]", "The model answer is missing."],
    ["1. Q? [1]\nA. x\nAnswer: A", "An MCQ needs at least two options."],
    ["1. Q? [1]\nA. x\nB.\nAnswer: A", "An option is empty."],
    ["1. Q? [1]\nA. x\nB. X\nAnswer: A", "Two options are the same."],
    ["1. Q? [0]\nModel answer: x", "The marks “0” are not valid."],
  ])("%j", (text, problem) => {
    expect(one(text).problems).toContain(problem);
  });

  it("splits a plain list of questions even without marks", () => {
    expect(read("1. What is a key?\n2. What is a table?\n3. Why?").map((q) => q.number)).toEqual([
      1, 2, 3,
    ]);
  });

  it("does not take (2) in a question for marks, nor 3.14 for a number", () => {
    expect(one("1. What is f(2)?\n3.14 is pi (2)\nModel answer: x").marks).toBe("");
  });
});

it("starts again after a heading and reports text that is no question", () => {
  const { questions, leftOut } = readQuestionLines(
    `Final exam\nSection A: MCQ\n${MCQ}\nAnswer: B\nPart B\n1. Why? [5]\nModel answer: So`
      .split("\n")
      .map((text) => ({ text })),
  );
  expect(questions.map((q) => [q.number, q.type])).toEqual([
    [1, "SINGLE_CHOICE"],
    [1, "ESSAY"],
  ]);
  expect(leftOut).toEqual(["Final exam", "Section A: MCQ", "Part B"]);
});

it("a question without problems passes the check used when saving", () => {
  for (const q of read(`${MCQ}\nAnswer: B\n2. Why is that? [5]\nModel answer: So`)) {
    expect(q.problems).toEqual([]);
    const parsed = examQuestionSchema("WRITTEN_MCQ").safeParse({
      bankId: "b",
      type: q.type,
      stem: q.stem,
      explanation: q.modelAnswer,
      difficulty: "MEDIUM",
      marks: q.marks,
      options: q.options,
    });
    expect(parsed.error?.issues ?? []).toEqual([]);
  }
});

describe("papers that do not follow the template", () => {
  const lines = (text: string) => text.split("\n").map((t) => ({ text: t, wrapped: true }));

  it("takes a) b) that ask something for parts, and the marks from the title or the heading", () => {
    const { questions, leftOut } = readQuestionLines(
      lines(
        "Section A: MCQ — 2 Marks\nAnswer all questions. Each question carries 1 mark.\n1. Which one?\nA. FCFS\nB. SJF\nSection C: Written — 5 Marks\nEach question carries 3 marks.\n8. CPU Scheduling (2 Marks)\nStudy the chart:\na) What is it?\nb) Identify the order.\n9. Deadlock\na) Define it.\n— End of Questions —",
      ),
    );
    expect(questions.map((q) => [q.type, q.marks])).toEqual([
      ["SINGLE_CHOICE", "1"],
      ["ESSAY", "2"],
      ["ESSAY", "3"],
    ]);
    expect(questions[1]!.stem).toBe(
      "CPU Scheduling\nStudy the chart:\na) What is it?\nb) Identify the order.",
    );
    expect(questions[2]!.stem).toBe("Deadlock\na) Define it.");
    expect(leftOut).toContain("— End of Questions —");
  });

  it("keeps an MCQ whose choices are questions when it has a key", () => {
    expect(one("1. Best question? [1]\nA. Why?\nB. How?\nAnswer: A").type).toBe("SINGLE_CHOICE");
  });

  it("drops a (5) after the question only when the heading gives the same marks", () => {
    const stem = (n: number) =>
      readQuestionLines(lines(`Each question carries ${n} marks.\n1. Define it. (5)`)).questions[0]!
        .stem;
    expect([stem(5), stem(2)]).toEqual(["Define it.", "Define it. (5)"]);
  });

  it("does not carry the marks of one section into the next", () => {
    const { questions } = readQuestionLines(
      lines("Section A\nEach question carries 1 mark.\n1. Why?\nSection B\n2. How?"),
    );
    expect(questions.map((q) => q.marks)).toEqual(["1", ""]);
  });

  it("gives a picture to the question it stands under, and leaves page headers out", () => {
    const picture = { kind: "docx", path: "word/media/a.png" } as const;
    const { questions, leftOut } = readQuestionLines([
      { text: "", picture },
      { text: "1. Look [1]" },
      { text: "", picture },
      { text: "UNIVERSITY", aside: true },
      { text: "Model answer: So" },
    ]);
    expect(questions[0]).toMatchObject({ stem: "Look", modelAnswer: "So", pictures: [picture] });
    expect(leftOut).toEqual(["UNIVERSITY"]);
  });
});
