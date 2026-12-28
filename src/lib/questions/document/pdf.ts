import { getDocumentProxy, getResolvedPDFJS } from "unpdf";
import {
  findFigures,
  holds,
  lineBefore,
  withoutRepeated,
  type Box,
  type PlacedLine,
} from "@/lib/domain/pdf-figures";
import { startsItem, type FileLine } from "@/lib/domain/question-file";

export const MAX_PDF_PAGES = 40;

export type PdfText =
  | { ok: true; lines: FileLine[]; emptyPages: number[]; pages: number }
  | { ok: false; reason: "password" | "too-many-pages" };

type Pdf = Awaited<ReturnType<typeof getDocumentProxy>>;
type PdfPage = Awaited<ReturnType<Pdf["getPage"]>>;

/**
 * Reads the text of a PDF line by line, and where its drawings are. A scanned page has no text
 * and is reported as empty.
 */
export async function readPdf(bytes: Uint8Array): Promise<PdfText> {
  let pdf: Pdf;
  try {
    // pdf.js takes over the buffer it is given, so it gets a copy.
    pdf = await getDocumentProxy(bytes.slice(), { verbosity: 0 });
  } catch (error) {
    if ((error as Error).name === "PasswordException") return { ok: false, reason: "password" };
    throw error;
  }
  try {
    if (pdf.numPages > MAX_PDF_PAGES) return { ok: false, reason: "too-many-pages" };
    const pages: { pieces: PdfPiece[]; figures: Box[] }[] = [];
    const emptyPages: number[] = [];
    let view: Box = [0, 0, 0, 0];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      const pieces = items.flatMap((item): PdfPiece[] =>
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
      );
      const lines = placedLines(pieces);
      if (lines.length === 0) emptyPages.push(n);
      // Without its drawings the text is still worth reading.
      const painted = lines.length === 0 ? [] : await paintedBoxes(page).catch(() => []);
      pages.push({ pieces, figures: findFigures(painted, lines, page.view as Box) });
      view = page.view as Box;
    }

    const figures = withoutRepeated(pages.map((p) => p.figures));
    const texts = pages.map((p, i) =>
      placedLines(
        p.pieces.filter(
          (piece) =>
            !figures[i]!.some((f) =>
              holds(f, [piece.x, piece.y, piece.x + piece.width, piece.y + piece.size * 0.7]),
            ),
        ),
      ).filter((l) => !isPageNumber(l.text)),
    );
    const isAside = pageHeadings(texts, view);
    const lines = texts.flatMap((page, i) => {
      const at = figures[i]!.map((f) => lineBefore(f, page));
      const picturesAfter = (n: number) =>
        figures[i]!.filter((_, f) => at[f] === n).map((box): FileLine => ({
          text: "",
          picture: { kind: "pdf", page: i + 1, box },
        }));
      return [
        ...picturesAfter(-1),
        ...page.flatMap((line, n) => [
          isAside(i, n) ? { text: line.text, aside: true } : toLine(line.text),
          ...picturesAfter(n),
        ]),
      ];
    });
    return { ok: true, lines, emptyPages, pages: pdf.numPages };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

// ───────────────────────────── Text ─────────────────────────────

export type PdfPiece = { text: string; x: number; y: number; width: number; size: number };

/** Joins the pieces of a page, in reading order, into lines; a wide gap becomes a column break. */
function placedLines(pieces: readonly PdfPiece[]): PlacedLine[] {
  const lines: PlacedLine[] = [];
  let line = "";
  let box: Box | null = null;
  let size = 0;
  let before: PdfPiece | null = null;
  const finish = () => {
    if (box && line.trim() !== "") lines.push({ text: line.trim(), box, size });
    line = "";
    box = null;
    size = 0;
  };
  for (const piece of pieces) {
    if (piece.text === "") continue;
    if (before && piece.text.trim() !== "") {
      const larger = Math.max(piece.size, before.size) || 10;
      if (Math.abs(piece.y - before.y) > larger * 0.6 || piece.x < before.x - larger) finish();
      else {
        const gap = piece.x - (before.x + before.width);
        if (gap > larger * 1.2) line = `${line.trimEnd()}\t`;
        else if (gap > larger * 0.15 && !/\s$/.test(line)) line += " ";
      }
    }
    // Spaces between columns come as pieces of their own; the gap above already covers them.
    if (piece.text.trim() === "") {
      if (line !== "" && !/\s$/.test(line)) line += " ";
      continue;
    }
    line += piece.text;
    const top = piece.y + piece.size * 0.8;
    box = box
      ? [
          Math.min(box[0], piece.x),
          Math.min(box[1], piece.y),
          Math.max(box[2], piece.x + piece.width),
          Math.max(box[3], top),
        ]
      : [piece.x, piece.y, piece.x + piece.width, top];
    size = Math.max(size, piece.size);
    before = piece;
  }
  finish();
  return lines;
}

export const pageLines = (pieces: readonly PdfPiece[]): string[] =>
  placedLines(pieces).map((l) => l.text);

const isPageNumber = (text: string) =>
  /^(?:page\s*)?\d{1,3}(?:\s*(?:\/|of)\s*\d{1,3})?$/i.test(text);

/**
 * Headers and footers: text repeated at the edge of several pages, together with larger text
 * right under such a header. On the first page they stand before the questions anyway.
 */
function pageHeadings(
  pages: readonly PlacedLine[][],
  view: Box,
): (page: number, line: number) => boolean {
  const key = (text: string) => text.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ");
  const isEdge = (page: readonly PlacedLine[], n: number) => n < 3 || n >= page.length - 2;
  const seen = new Map<string, number>();
  for (const page of pages) {
    for (const k of new Set(page.filter((_, n) => isEdge(page, n)).map((l) => key(l.text)))) {
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
  }
  const sizes = pages
    .flat()
    .map((l) => l.size)
    .sort((a, b) => a - b);
  const usual = sizes[Math.floor(sizes.length / 2)] ?? 0;
  const asides = pages.map((page) => {
    const out = new Set<number>();
    const left = Math.min(...page.map((l) => l.box[0]));
    const right = view[2] + view[0] - left;
    page.forEach((l, n) => {
      const repeated =
        l.text.length > 3 &&
        isEdge(page, n) &&
        seen.get(key(l.text))! > 1 &&
        !/^\W*\d/.test(l.text);
      const next = page[n + 1];
      const centred = Math.abs(l.box[0] + l.box[2] - (left + right)) < 20 && l.box[0] > left + 20;
      const titleBelow =
        n > 0 &&
        n < 4 &&
        out.has(n - 1) &&
        (l.size > usual * 1.05 || (centred && next !== undefined && startsItem(next.text)));
      if (repeated || titleBelow) out.add(n);
    });
    return out;
  });
  return (page, line) => asides[page]!.has(line);
}

/** A PDF breaks a paragraph at the page's edge; only a bullet surely starts a new line. */
const toLine = (text: string): FileLine => ({ text, wrapped: !/^[•●▪◦–-]\s?/.test(text) });

// ───────────────────────────── Drawings ─────────────────────────────

type Matrix = [number, number, number, number, number, number];

const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

function placed(m: Matrix, [x0, y0, x1, y1]: ArrayLike<number> & Iterable<number>): Box {
  const xs = [x0!, x1!].flatMap((x) => [y0!, y1!].map((y) => m[0] * x + m[2] * y + m[4]));
  const ys = [x0!, x1!].flatMap((x) => [y0!, y1!].map((y) => m[1] * x + m[3] * y + m[5]));
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** The boxes of all visible shapes and pictures of a page. */
async function paintedBoxes(page: PdfPage): Promise<Box[]> {
  const { OPS } = await getResolvedPDFJS();
  const { fnArray, argsArray } = await page.getOperatorList();
  const fills = new Set([OPS.fill, OPS.eoFill]);
  const pictures = new Set([
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject,
  ]);
  const boxes: Box[] = [];
  const stack: { m: Matrix; white: boolean }[] = [];
  let now = { m: [1, 0, 0, 1, 0, 0] as Matrix, white: false };
  fnArray.forEach((op, i) => {
    const args = argsArray[i] as unknown[] | null;
    if (op === OPS.save) stack.push({ ...now });
    else if (op === OPS.restore || op === OPS.paintFormXObjectEnd) now = stack.pop() ?? now;
    else if (op === OPS.transform) now.m = times(now.m, args as Matrix);
    else if (op === OPS.paintFormXObjectBegin) {
      stack.push({ ...now });
      if (args?.[0]) now.m = times(now.m, Array.from(args[0] as Iterable<number>) as Matrix);
    } else if (op === OPS.setFillRGBColor) now.white = /^#f{6}$/i.test(String(args?.[0]));
    else if (op === OPS.constructPath) {
      const [paint, , extent] = args as [number, unknown, Float32Array | null];
      // White on white paper, and paths that only cut off others, are not seen.
      if (!extent || paint === OPS.endPath || (fills.has(paint) && now.white)) return;
      boxes.push(placed(now.m, extent));
    } else if (pictures.has(op)) boxes.push(placed(now.m, [0, 0, 1, 1]));
  });
  return boxes.filter((b) => b.every(Number.isFinite));
}
