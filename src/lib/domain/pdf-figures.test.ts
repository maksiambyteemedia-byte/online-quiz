import { describe, expect, it } from "vitest";
import { findFigures, lineBefore, withoutRepeated, type Box, type PlacedLine } from "./pdf-figures";

const PAGE: Box = [0, 0, 595, 842];
const line = (text: string, x: number, y: number, w = text.length * 6): PlacedLine => ({
  text,
  box: [x, y, x + w, y + 9],
  size: 12,
});
const STEM = line("1. Study the chart and answer:", 50, 700);
const PART = line("a) What is it?", 50, 560);

describe("findFigures", () => {
  it("joins the parts of a drawing and takes in the numbers along its axis", () => {
    const bars: Box[] = [
      [80, 620, 180, 650],
      [180, 620, 280, 650],
      [80, 612, 80, 620],
    ];
    const found = findFigures(bars, [STEM, line("0\t2\t4", 78, 600, 205), PART], PAGE);
    expect(found).toHaveLength(1);
    expect(found[0]![1]).toBe(595);
    expect(found[0]![3]).toBe(655);
    expect(lineBefore(found[0]!, [STEM, PART])).toBe(0);
  });

  it("keeps the drawing inside a frame that also holds the question", () => {
    const found = findFigures(
      [
        [40, 540, 555, 720],
        [80, 610, 280, 660],
      ],
      [STEM, PART],
      PAGE,
    );
    expect(found).toEqual([[75, 605, 285, 665]]);
  });

  it("leaves out rules, small marks, and boxes around options", () => {
    const boxes: Box[] = [
      [50, 690, 545, 690.5],
      [50, 500, 58, 508],
      [50, 550, 300, 580],
    ];
    expect(findFigures(boxes, [STEM, PART], PAGE)).toEqual([]);
  });
});

it("a logo on every page is no picture of a question", () => {
  const logo: Box = [50, 780, 110, 830];
  expect(withoutRepeated([[logo], [logo, [80, 600, 280, 660]]])).toEqual([
    [],
    [[80, 600, 280, 660]],
  ]);
});
