/**
 * Students write their batch in their own words ("52", "52nd Batch", "cse 13th"). These rules decide
 * whether that means one of the batches an administrator made. Pure.
 */
type Batch = { name: string; code: string };

const ORDINALS = new Set(["st", "nd", "rd", "th"]);

/** Lower case, split between words and numbers, without "batch" and the th of 13th. */
function words(text: string): string[] {
  const parts =
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/\d+|\p{L}+/gu) ?? [];
  return parts.filter(
    (p, i) => p !== "batch" && !(ORDINALS.has(p) && /^\d+$/.test(parts[i - 1] ?? "")),
  );
}

const isNumber = (word: string) => /^\d+$/.test(word);
const numbers = (list: string[]) => [...new Set(list.filter(isNumber).map(Number))].sort().join();

/** Whether the text says anything besides the word "batch". */
export function namesABatch(text: string): boolean {
  return words(text).length > 0;
}

export function sameBatchText(a: string, b: string): boolean {
  const x = words(a).join(" ");
  return x !== "" && x === words(b).join(" ");
}

function isExact(text: string, batch: Batch): boolean {
  return sameBatchText(text, batch.name) || sameBatchText(text, batch.code);
}

/** "13" also means "CSE 13th Batch": the same number, and nothing the batch's name does not say. */
function isShort(text: string, batch: Batch): boolean {
  const said = words(text);
  if (!said.some(isNumber)) return false;
  const name = words(batch.name);
  const known = new Set([...name, ...words(batch.code)]);
  return numbers(said) === numbers(name) && said.every((w) => known.has(w));
}

export function meansBatch(text: string, batch: Batch): boolean {
  return isExact(text, batch) || isShort(text, batch);
}

/** The one batch the text means; null when none or several fit, so that an administrator decides. */
export function findBatch<T extends Batch>(text: string, batches: readonly T[]): T | null {
  const exact = batches.filter((b) => isExact(text, b));
  if (exact.length > 0) return exact.length === 1 ? exact[0]! : null;
  const short = batches.filter((b) => isShort(text, b));
  return short.length === 1 ? short[0]! : null;
}
