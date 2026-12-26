import { expect, it } from "vitest";
import { batchChoices } from "./labels";

it("shows the code only for batches with the same name", () => {
  const labels = batchChoices([
    { id: "1", name: "13th", code: "B13" },
    { id: "2", name: "14th", code: "CSE-14" },
    { id: "3", name: "14th", code: "EEE-14" },
  ]).map((b) => b.label);
  expect(labels).toEqual(["13th", "14th (CSE-14)", "14th (EEE-14)"]);
});
