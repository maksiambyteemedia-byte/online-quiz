import { writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { renderResultPdf, type ResultSlip } from "./result-document";

const slip: ResultSlip = {
  examTitle: "Diagnostic test — Week 1",
  subject: "CSE201 — Database Systems",
  studentName: "Zoë O’Brien 李",
  studentEmail: "zoe@example.test",
  attemptNo: 2,
  startedAt: "Tue, 24 Nov 2026, 09:00 (UTC)",
  submittedAt: "Tue, 24 Nov 2026, 09:40 (UTC)",
  endNote: " (time ran out)",
  score: "11.33",
  maxScore: "18",
  percentage: "62.94",
  passMarks: "9",
  passed: true,
  provisional: false,
  counts: { CORRECT: 4, PARTIAL: 1, INCORRECT: 2, UNANSWERED: 1, PENDING: 1 },
  items: Array.from({ length: 30 }, (_, i) => ({
    number: i + 1,
    stem: `Question ${i + 1}: which statement about x ≤ 5 is true? ${"Long text ".repeat(i % 4 === 0 ? 40 : 2)}`,
    response: i % 5 === 0 ? "" : "Option B; Option C",
    photoCount: i === 5 ? 2 : 0,
    awarded: i % 3 === 0 ? "-0.5" : i % 7 === 0 ? null : "1",
    marks: "1",
    outcome: i % 7 === 0 ? "PENDING" : i % 3 === 0 ? "INCORRECT" : "CORRECT",
    feedback: i === 1 ? "Good — but explain why." : null,
  })),
  generatedAt: "Wed, 25 Nov 2026, 10:00 (UTC)",
};

describe("renderResultPdf", () => {
  it("renders a multi-page PDF, even with characters the font cannot draw", async () => {
    const bytes = await renderResultPdf(slip);
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(Number(/\/Count (\d+)/.exec(text)?.[1])).toBeGreaterThan(1);
    if (process.env.PDF_PREVIEW) writeFileSync(process.env.PDF_PREVIEW, bytes);
  });

  it("draws Bangla with an embedded font and counts photo answers", async () => {
    const bytes = await renderResultPdf({
      ...slip,
      examTitle: "অবজেক্ট ওরিয়েন্টেড প্রোগ্রামিং — Mid Term",
      studentName: "মোঃ সালমান সাজিদ",
      items: [
        {
          number: 1,
          stem: "ক্লাস ও অবজেক্টের মধ্যে পার্থক্য কী? উদাহরণ দিন (২ × ৫ = ১০)।",
          response: "ক্লাস হলো নকশা, object হলো তার বাস্তব রূপ। শ্রেণি, কৃষ্ণ, স্ত্রী, র‍্যাম",
          photoCount: 1,
          awarded: "7",
          marks: "10",
          outcome: "PARTIAL",
          feedback: "ভালো হয়েছে, আরও উদাহরণ দরকার।",
        },
        {
          number: 2,
          stem: "Write the answer on paper.",
          response: "",
          photoCount: 2,
          awarded: "5",
          marks: "5",
          outcome: "CORRECT",
          feedback: null,
        },
      ],
    });
    if (process.env.PDF_PREVIEW) writeFileSync(`${process.env.PDF_PREVIEW}.bangla.pdf`, bytes);
    const { extractText, getDocumentProxy } = await import("unpdf");
    const extracted = await extractText(await getDocumentProxy(bytes), { mergePages: true });
    const text = extracted.text.replace(/\s+/g, " ");
    expect(text).toContain("(2 photos of handwritten work)");
    expect(text).toContain("(and 1 photo of handwritten work)");
    expect(text).toMatch(/\p{Script=Bengali}/u);
    expect(text).not.toContain("?".repeat(2));
    expect(text).not.toContain("(blank)");
  });

  it("puts the parts of joined letters in place", async () => {
    const bytes = Buffer.from(await renderResultPdf({ ...slip, examTitle: "ক্লাস", items: null }));
    let drawn = "";
    for (let at = bytes.indexOf("stream\n"); at !== -1; at = bytes.indexOf("stream\n", at + 1)) {
      try {
        drawn += inflateSync(bytes.subarray(at + 7)).toString("latin1");
      } catch {
        // Not a compressed stream (or the word "endstream").
      }
    }
    // The ল under ক: 801 units to the right, then the font moves it back 771, at 16 points.
    expect(drawn).toMatch(/1 0 0 1 0\.48 [\d.]+ Tm/);
  });

  it("renders a slip without the question list", async () => {
    const bytes = await renderResultPdf({ ...slip, items: null, provisional: true });
    expect(new TextDecoder("latin1").decode(bytes.slice(0, 5))).toBe("%PDF-");
  });
});
