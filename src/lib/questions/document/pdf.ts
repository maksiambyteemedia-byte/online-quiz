import { getDocumentProxy } from "unpdf";
import type { FileLine } from "@/lib/domain/question-file";

export const MAX_PDF_PAGES = 40;

export type PdfText =
  | { ok: true; lines: FileLine[]; emptyPages: number[]; pages: number }
  | { ok: false; reason: "password" | "too-many-pages" };

/** Reads the text of a PDF line by line. A scanned page has no text and is reported as empty. */
export async function readPdf(bytes: Uint8Array): Promise<PdfText> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    // pdf.js takes over the buffer it is given, so it gets a copy.
    pdf = await getDocumentProxy(bytes.slice(), { verbosity: 0 });
  } catch (error) {
    if ((error as Error).name === "PasswordException") return { ok: false, reason: "password" };
    throw error;
  }
  try {
    if (pdf.numPages > MAX_PDF_PAGES) return { ok: false, reason: "too-many-pages" };
    const lines: FileLine[] = [];
    const emptyPages: number[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      const found = pageLines(
        items.flatMap((item) =>
          "str" in item
            ? [
                {
                  text: item.str,
                  x: item.transform[4] as number,
                  y: item.transform[5] as number,
                  width: item.width,
                  size: Math.hypot(item.transform[2] as number, item.transform[3] as number),
                },
              ]
            : [],
        ),
      );
      if (found.length === 0) emptyPages.push(n);
      lines.push(...found.filter((text) => !isPageNumber(text)).map(toLine));
    }
    return { ok: true, lines, emptyPages, pages: pdf.numPages };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export type PdfPiece = { text: string; x: number; y: number; width: number; size: number };

/** Joins the pieces of a page, in reading order, into lines; a wide gap becomes a column break. */
export function pageLines(pieces: readonly PdfPiece[]): string[] {
  const lines: string[] = [];
  let line = "";
  let before: PdfPiece | null = null;
  for (const piece of pieces) {
    if (piece.text === "") continue;
    if (before && piece.text.trim() !== "") {
      const size = Math.max(piece.size, before.size) || 10;
      if (Math.abs(piece.y - before.y) > size * 0.6 || piece.x < before.x - size) {
        lines.push(line);
        line = "";
      } else {
        const gap = piece.x - (before.x + before.width);
        if (gap > size * 1.2) line = `${line.trimEnd()}\t`;
        else if (gap > size * 0.15 && !/\s$/.test(line)) line += " ";
      }
    }
    // Spaces between columns come as pieces of their own; the gap above already covers them.
    if (piece.text.trim() === "") {
      if (line !== "" && !/\s$/.test(line)) line += " ";
      continue;
    }
    line += piece.text;
    before = piece;
  }
  lines.push(line);
  return lines.map((l) => l.trim()).filter(Boolean);
}

const isPageNumber = (text: string) =>
  /^(?:page\s*)?\d{1,3}(?:\s*(?:\/|of)\s*\d{1,3})?$/i.test(text);

/** A PDF breaks a paragraph at the page's edge; only a bullet surely starts a new line. */
const toLine = (text: string): FileLine => ({ text, wrapped: !/^[•●▪◦–-]\s?/.test(text) });
