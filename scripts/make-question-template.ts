/**
 * Writes the Word template teachers download: public/templates/question-paper-template.docx.
 * Run after changing it: npx tsx scripts/make-question-template.ts
 * `src/lib/questions/document/read-file.test.ts` checks that the file reads without a problem.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { AlignmentType, BorderStyle, Document, Packer, Paragraph, TextRun } from "docx";

const FONT = { ascii: "Calibri", hAnsi: "Calibri", cs: "Nirmala UI", eastAsia: "Calibri" };

const line = (text: string, opts: { bold?: boolean; indent?: boolean; after?: number } = {}) =>
  new Paragraph({
    spacing: { after: opts.after ?? 40 },
    indent: opts.indent ? { left: 360 } : undefined,
    children: [new TextRun({ text, bold: opts.bold })],
  });

const rule = (text: string) =>
  new Paragraph({ bullet: { level: 0 }, spacing: { after: 20 }, children: [new TextRun(text)] });

const heading = (text: string) =>
  new Paragraph({
    spacing: { before: 240, after: 120 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "999999", space: 2 } },
    children: [new TextRun({ text, bold: true, size: 26 })],
  });

const mcq = (question: string, options: string[], answer: string, letters = "ABCD") => [
  line(question, { bold: true }),
  ...options.map((o, i) => line(`${letters[i]}. ${o}`, { indent: true })),
  line(answer, { after: 200 }),
];

const written = (question: string, answer: string[]) => [
  line(question, { bold: true }),
  ...answer.map((a, i) => line(a, { after: i === answer.length - 1 ? 200 : 40 })),
];

const doc = new Document({
  title: "Question paper template",
  creator: "ExamFlow",
  styles: { default: { document: { run: { font: FONT, size: 22 } } } },
  sections: [
    {
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 160 },
          children: [new TextRun({ text: "Question paper", bold: true, size: 32 })],
        }),
        line("How to use this file (this part is not read as a question):", { bold: true }),
        rule("Replace the examples below with your own questions. Keep the same layout."),
        rule("Start every question with its number, and end it with the marks in brackets: [2]"),
        rule("MCQ: write the options with letters, then “Answer:” with the correct letter."),
        rule("Two correct options: write both letters, for example “Answer: A, C”."),
        rule("SAQ: write “Model answer:” and the answer. It may have several lines."),
        rule("Bangla: use a Unicode font (Avro), not Bijoy / SutonnyMJ."),
        rule("Put a picture or graph under its question, one for each question. It is copied too."),
        heading("Section A: MCQ"),
        ...mcq(
          "1. What does SQL stand for? [1]",
          [
            "Simple Question List",
            "Structured Query Language",
            "Standard Query Logic",
            "System Quality Level",
          ],
          "Answer: B",
        ),
        ...mcq(
          "2. Which of these are input devices? [2]",
          ["Keyboard", "Monitor", "Mouse", "Printer"],
          "Answer: A, C",
        ),
        ...mcq(
          "৩. বাংলাদেশের রাজধানী কোনটি? [১]",
          ["খুলনা", "চট্টগ্রাম", "ঢাকা", "সিলেট"],
          "উত্তর: গ",
          "কখগঘ",
        ),
        heading("Section B: SAQ"),
        ...written("4. What is a primary key? Give one example. [5]", [
          "Model answer: A primary key is a column, or a set of columns, that identifies each row of a table. It is unique and never empty.",
          "Example: student_id in a Student table.",
        ]),
        ...written("৫. ডেটাবেজ কী? [৫]", [
          "নমুনা উত্তর: ডেটাবেজ হলো পরস্পর সম্পর্কিত তথ্যের সাজানো সংগ্রহ, যেখান থেকে সহজে তথ্য খোঁজা ও পরিবর্তন করা যায়।",
        ]),
      ],
    },
  ],
});

async function main() {
  mkdirSync("public/templates", { recursive: true });
  writeFileSync("public/templates/question-paper-template.docx", await Packer.toBuffer(doc));
  console.info("Template written.");
}
void main();
