import { startsItem } from "./question-file";

/**
 * Finds the drawings of a PDF page (charts, graphs, diagrams, photos, tables) from the boxes of
 * everything painted on it. Pure: the PDF library only supplies the boxes and the lines of text.
 */

/** In PDF points, y upwards. */
export type Box = [left: number, bottom: number, right: number, top: number];

export type PlacedLine = { text: string; box: Box; size: number };

/** Parts of one drawing are closer together than this. */
const GAP = 14;
const MIN_WIDTH = 45;
const MIN_HEIGHT = 25;
const PADDING = 5;

const width = (b: Box) => b[2] - b[0];
const height = (b: Box) => b[3] - b[1];
const near = (a: Box, b: Box, gap: number) =>
  a[0] - gap <= b[2] && b[0] - gap <= a[2] && a[1] - gap <= b[3] && b[1] - gap <= a[3];
const union = (a: Box, b: Box): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
];

/** Whether the middle of `inner` lies in `outer`. */
export const holds = (outer: Box, inner: Box) => {
  const x = (inner[0] + inner[2]) / 2;
  const y = (inner[1] + inner[3]) / 2;
  return x >= outer[0] && x <= outer[2] && y >= outer[1] && y <= outer[3];
};

/** Question text, not words inside a drawing. */
const isProse = (text: string) => startsItem(text) || text.trim().split(/\s+/).length > 9;

/** A number or a short name next to an axis. */
const isTick = (text: string) => /^[^\s?:;]{1,8}$/.test(text.trim()) && !startsItem(text);

function cluster(boxes: readonly Box[]): Box[] {
  const groups: Box[] = [];
  for (const box of boxes) {
    let merged = box;
    for (let i = groups.length - 1; i >= 0; i--) {
      if (!near(groups[i]!, merged, GAP)) continue;
      merged = union(groups[i]!, merged);
      groups.splice(i, 1);
      i = groups.length; // the larger box may now touch others
    }
    groups.push(merged);
  }
  return groups;
}

export function findFigures(
  painted: readonly Box[],
  lines: readonly PlacedLine[],
  page: Box,
): Box[] {
  const prose = lines.filter((l) => isProse(l.text));
  const framesText = (b: Box) => prose.some((l) => holds(b, l.box));
  const parts = painted
    .map((b): Box => [
      Math.max(b[0], page[0]),
      Math.max(b[1], page[1]),
      Math.min(b[2], page[2]),
      Math.min(b[3], page[3]),
    ])
    .filter((b) => width(b) >= 0 && height(b) >= 0)
    // A frame or a coloured box around questions, and the line under a heading.
    .filter((b) => !framesText(b))
    .filter((b) => !(height(b) < 3 && width(b) > width(page) * 0.7));

  return cluster(parts)
    .filter((b) => width(b) >= MIN_WIDTH && height(b) >= MIN_HEIGHT && !framesText(b))
    .map((figure) => {
      let box = figure;
      for (const line of lines) {
        // Labels that stick out, and the numbers along an axis.
        const inside = holds(figure, line.box);
        const words = line.text.split("\t");
        if (inside || (words.every(isTick) && near(figure, line.box, line.size))) {
          box = union(box, line.box);
        }
      }
      return box;
    })
    .sort((a, b) => b[3] - a[3])
    .map((b): Box => [
      Math.max(page[0], b[0] - PADDING),
      Math.max(page[1], b[1] - PADDING),
      Math.min(page[2], b[2] + PADDING),
      Math.min(page[3], b[3] + PADDING),
    ]);
}

/** Drops what stands at the same place on several pages: a logo or a watermark. */
export function withoutRepeated(pages: readonly Box[][]): Box[][] {
  const same = (a: Box, b: Box) => a.every((v, i) => Math.abs(v - b[i]!) < 2);
  return pages.map((figures, n) =>
    figures.filter((f) => !pages.some((other, m) => m !== n && other.some((o) => same(f, o)))),
  );
}

/** The line a figure follows: the last one above it in the same column; -1 = none. */
export function lineBefore(figure: Box, lines: readonly PlacedLine[]): number {
  let at = -1;
  lines.forEach((l, i) => {
    const sameColumn = l.box[0] < figure[2] && l.box[2] > figure[0];
    if (sameColumn && l.box[1] >= figure[3] - l.size) at = i;
  });
  return at;
}
