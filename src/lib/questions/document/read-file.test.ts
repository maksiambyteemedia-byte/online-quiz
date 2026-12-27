import { readFileSync } from "node:fs";
import { Document as PdfDocument, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import {
  Document,
  LevelFormat,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  type FileChild,
} from "docx";
import { createElement as h } from "react";
import { describe, expect, it } from "vitest";
import { joinBanglaSigns, looksLikeBijoy, readQuestionFile } from "./read-file";

const p = (text: string) => new Paragraph(text);

async function docx(
  children: FileChild[],
  numbering?: ConstructorParameters<typeof Document>[0]["numbering"],
) {
  const bytes = await Packer.toBuffer(new Document({ numbering, sections: [{ children }] }));
  return readQuestionFile("paper.docx", new Uint8Array(bytes));
}

async function pdf(pages: string[][]) {
  const bytes = await renderToBuffer(
    h(
      PdfDocument,
      null,
      pages.map((lines, i) =>
        h(Page, { key: i, style: { padding: 40, fontSize: 12 } }, [
          h(View, { key: "v", style: { height: 1 } }),
          ...lines.map((line, n) => h(Text, { key: n }, line)),
        ]),
      ),
    ),
  );
  return readQuestionFile("paper.pdf", new Uint8Array(bytes));
}

function questionsOf(result: Awaited<ReturnType<typeof readQuestionFile>>) {
  if (!result.ok) throw new Error(result.error);
  return result.questions;
}

describe("Word files", () => {
  it("reads the template teachers download without a problem", async () => {
    const result = await readQuestionFile(
      "question-paper-template.docx",
      new Uint8Array(readFileSync("public/templates/question-paper-template.docx")),
    );
    const questions = questionsOf(result);
    expect(questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5]);
    expect(questions.flatMap((q) => q.problems)).toEqual([]);
    expect(questions.map((q) => q.type)).toEqual([
      "SINGLE_CHOICE",
      "MULTIPLE_CHOICE",
      "SINGLE_CHOICE",
      "ESSAY",
      "ESSAY",
    ]);
    expect(questions[2]!.options[2]).toEqual({ text: "ঢাকা", isCorrect: true });
    expect(result).toMatchObject({ warnings: [] });
  });

  it("works out automatic numbers and letters", async () => {
    const item = (text: string, level: number) =>
      new Paragraph({ text, numbering: { reference: "q", level } });
    const levels = [
      { level: 0, format: LevelFormat.DECIMAL, text: "%1." },
      { level: 1, format: LevelFormat.LOWER_LETTER, text: "%2)" },
    ];
    const questions = questionsOf(
      await docx(
        [
          item("First? [1]", 0),
          item("x", 1),
          item("y", 1),
          p("Answer: b"),
          item("Second? [1]", 0),
          item("z", 1),
          item("w", 1),
          p("Answer: a"),
        ],
        { config: [{ reference: "q", levels }] },
      ),
    );
    expect(questions.map((q) => [q.number, q.options.map((o) => o.isCorrect)])).toEqual([
      [1, [false, true]],
      [2, [true, false]],
    ]);
  });

  it("keeps raised and lowered text and reads options in a table", async () => {
    const row = (...cells: string[]) =>
      new TableRow({ children: cells.map((c) => new TableCell({ children: [p(c)] })) });
    const [q] = questionsOf(
      await docx([
        new Paragraph({
          children: [
            new TextRun("1. H"),
            new TextRun({ text: "2", subScript: true }),
            new TextRun("O and x"),
            new TextRun({ text: "2", superScript: true }),
            new TextRun(" and 2"),
            new TextRun({ text: "ab", superScript: true }),
            new TextRun("? [1]"),
          ],
        }),
        new Table({ rows: [row("A. one", "B. two"), row("C. three", "D. four")] }),
        p("Answer: D"),
      ]),
    );
    expect(q!.stem).toBe("H₂O and x² and 2^(ab)?");
    expect(q!.options.map((o) => o.text)).toEqual(["one", "two", "three", "four"]);
  });

  it("refuses old Bangla fonts with an explanation, but not Unicode ones", async () => {
    const run = (font: string) =>
      docx([
        new Paragraph({ children: [new TextRun({ text: "1. evsjv [1]", font })] }),
        p("Model answer: x"),
      ]);
    expect(await run("SutonnyMJ")).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Bijoy/),
    });
    expect(await run("SutonnyOMJ")).toMatchObject({ ok: true });
  });
});

describe("PDF files", () => {
  it("reads a typed PDF", async () => {
    const questions = questionsOf(
      await pdf([
        ["1. Capital of France? [1]", "A. Rome", "B. Paris", "Answer: B"],
        ["2. Why? [5]", "Model answer: Because.", "2"],
      ]),
    );
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({ stem: "Capital of France?", marks: "1", problems: [] });
    expect(questions[1]).toMatchObject({ modelAnswer: "Because.", problems: [] });
  });

  it("says that a scan has no text, and names a scanned page", async () => {
    expect(await pdf([[]])).toMatchObject({ ok: false, error: expect.stringMatching(/scan/) });
    expect(await pdf([["1. Why? [5]", "Model answer: So"], []])).toMatchObject({
      ok: true,
      warnings: [expect.stringMatching(/page 2/)],
    });
  });
});

describe("files that cannot be read", () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(50).fill(0)]);
  it.each([
    ["empty.docx", new Uint8Array(), /empty/],
    ["old.doc", bytes(0xd0, 0xcf, 0x11, 0xe0), /\.docx without a password/],
    ["photo.jpg", bytes(0xff, 0xd8, 0xff), /picture/],
    ["notes.txt", bytes(0x41), /Word \(\.docx\) or PDF/],
    ["sheet.xlsx", bytes(0x50, 0x4b, 3, 4), /Word \(\.docx\) or PDF/],
    ["broken.docx", bytes(0x50, 0x4b, 3, 4), /damaged/],
    ["broken.pdf", bytes(...Buffer.from("%PDF-1.7")), /damaged/],
    ["big.pdf", new Uint8Array(4 * 1024 * 1024 + 1), /4 MB/],
  ])("%s", async (name, content, message) => {
    expect(await readQuestionFile(name, content)).toMatchObject({
      ok: false,
      error: expect.stringMatching(message),
    });
  });

  it("asks for numbers when there is no question", async () => {
    expect(await docx([p("Just some text")])).toMatchObject({
      ok: false,
      error: expect.stringMatching(/template/),
    });
  });
});

it("recognises Bijoy text and joins vowel signs a PDF set apart", () => {
  expect(looksLikeBijoy("evsjv‡`‡ki ivRavbx †KvbwU? XvKv †`‡ki me‡P‡q eo kni Ges ivRavbx")).toBe(
    true,
  );
  expect(
    looksLikeBijoy("What is the capital of Bangladesh? It is 30°C in Dhaka and very humid."),
  ).toBe(false);
  expect(joinBanglaSigns("ব াংলাদেশের রাজধানী ক োনটি")).toBe("বাংলাদেশের রাজধানী কোনটি");
});
