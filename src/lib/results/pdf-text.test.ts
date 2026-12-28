import { describe, expect, it } from "vitest";
import { pdfRuns, pdfSafe, truncate } from "./pdf-text";

describe("pdfSafe", () => {
  it("keeps Latin text, accents and Windows-1252 punctuation", () => {
    expect(pdfSafe("Café — “quoted” 25 €")).toBe("Café — “quoted” 25 €");
  });

  it("maps common symbols and normalises compatibility characters", () => {
    expect(pdfSafe("−0.5 ≤ x ≥ 2 → ok")).toBe("-0.5 <= x >= 2 -> ok");
    expect(pdfSafe("１２３")).toBe("123");
  });

  it("replaces characters the font cannot draw and keeps newlines", () => {
    expect(pdfSafe("Hello 世界\r\nnext\tline")).toBe("Hello ??\nnext line");
    expect(pdfSafe("smile 😀")).toBe("smile ?");
  });
});

describe("pdfRuns", () => {
  it("separates Bangla from text the built-in font draws", () => {
    expect(pdfRuns("ক্লাস = class, ১০।")).toEqual([
      { text: "ক্লাস", bangla: true },
      { text: " = class, ", bangla: false },
      { text: "১০।", bangla: true },
    ]);
    expect(pdfRuns("plain 世")).toEqual([{ text: "plain ?", bangla: false }]);
    expect(pdfRuns("")).toEqual([]);
  });

  it("keeps a joiner inside its word", () => {
    expect(pdfRuns("র\u200d্যাম")).toEqual([{ text: "র\u200d্যাম", bangla: true }]);
  });
});

describe("truncate", () => {
  it("leaves short text alone and cuts long text at a word", () => {
    expect(truncate("short", 10)).toBe("short");
    expect(truncate("the quick brown fox jumps", 15)).toBe("the quick…");
  });
});
