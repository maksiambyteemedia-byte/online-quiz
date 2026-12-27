import { describe, expect, it } from "vitest";
import { leaveLog, type LogEvent } from "./leave-log";

const event = (second: number, over: Partial<LogEvent>): LogEvent => ({
  id: `e${second}`,
  type: "TAB_HIDDEN",
  leaveId: null,
  counted: true,
  photo: false,
  occurredAt: new Date(second * 1000),
  awayMs: null,
  questionPosition: 0,
  ...over,
});

describe("leaveLog", () => {
  it("shows the signals of one departure as one entry, with its longest time", () => {
    const log = leaveLog([
      event(10, { type: "FULLSCREEN_EXIT", leaveId: "a" }),
      event(9, { leaveId: "a", awayMs: 4000 }),
    ]);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      kind: "left",
      at: new Date(9000),
      awayMs: 4000,
      signals: ["FULLSCREEN_EXIT", "TAB_HIDDEN"],
      effect: "warning",
    });
  });

  it("names warning and closing, and starts again after reopening", () => {
    const log = leaveLog([
      event(1, { leaveId: "a" }),
      event(2, { leaveId: "p", photo: true, counted: false }),
      event(3, { leaveId: "b" }),
      event(4, { type: "EXAM_CLOSED", counted: false }),
      event(5, { type: "EXAM_REOPENED", counted: false }),
      event(6, { leaveId: "c" }),
    ]);
    expect(log.map((e) => [e.kind, e.effect])).toEqual([
      ["left", "warning"],
      ["photo", null],
      ["left", "closed"],
      ["closed", null],
      ["reopened", null],
      ["left", "warning"],
    ]);
  });

  it("keeps older events, which have no departure id, apart", () => {
    const log = leaveLog([event(1, { counted: false }), event(2, { counted: false })]);
    expect(log.map((e) => e.effect)).toEqual([null, null]);
  });
});
