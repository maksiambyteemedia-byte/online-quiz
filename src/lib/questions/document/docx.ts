import { DOMParser, type Document, type Element } from "@xmldom/xmldom";
import { strFromU8, unzipSync } from "fflate";
import type { FileLine, FilePicture } from "@/lib/domain/question-file";

/**
 * Reads the text of a Word file line by line, as Word shows it. Automatic numbers ("1.", "A.")
 * are not stored as text in a .docx, so they are worked out from the numbering definitions.
 */

const RELS = "word/_rels/document.xml.rels";
const PARTS = ["word/document.xml", "word/numbering.xml", "word/styles.xml", RELS] as const;

/** Stored pictures a browser can open; Word may also store drawings as EMF or WMF. */
const PICTURE = /^word\/media\/[\w.-]+\.(?:png|jpe?g|gif|bmp|webp)$/i;

export type DocxText = {
  lines: FileLine[];
  /** Pictures, charts and drawings that cannot be taken out of the file. */
  lostPictures: number;
  equations: number;
  /** Fonts of the visible text. */
  fonts: Set<string>;
};

const isElement = (node: unknown): node is Element =>
  (node as { nodeType?: number } | null)?.nodeType === 1;
const children = (el: Element | null | undefined): Element[] =>
  el ? Array.from(el.childNodes).filter(isElement) : [];
const child = (el: Element | null | undefined, name: string) =>
  children(el).find((c) => c.nodeName === name);
const val = (el: Element | null | undefined, name = "w:val") => el?.getAttribute(name) ?? null;

function parseXml(bytes: Uint8Array | undefined): Document | null {
  if (!bytes) return null;
  const xml = strFromU8(bytes);
  // Word never writes a DOCTYPE; refusing it rules out entity tricks.
  if (/<!DOCTYPE/i.test(xml)) throw new Error("Unexpected DOCTYPE");
  return new DOMParser({
    onError: (level, message) => {
      if (level !== "warning") throw new Error(message);
    },
  }).parseFromString(xml, "text/xml");
}

// ───────────────────────────── Automatic numbers ─────────────────────────────

type Level = { format: string; pattern: string; start: number };

function readNumbering(doc: Document | null) {
  const abstract = new Map<string, Map<number, Level>>();
  const levelsByNum = new Map<string, Map<number, Level>>();
  const abstractOf = new Map<string, string>();
  const readLevel = (lvl: Element): Level => ({
    format: val(child(lvl, "w:numFmt")) ?? "decimal",
    pattern: val(child(lvl, "w:lvlText")) ?? "",
    start: Number(val(child(lvl, "w:start")) ?? 1),
  });
  for (const el of children(doc?.documentElement)) {
    if (el.nodeName === "w:abstractNum") {
      const levels = new Map<number, Level>();
      for (const lvl of children(el).filter((c) => c.nodeName === "w:lvl")) {
        levels.set(Number(val(lvl, "w:ilvl")), readLevel(lvl));
      }
      abstract.set(val(el, "w:abstractNumId") ?? "", levels);
    }
  }
  const restarts = new Map<string, Map<number, number>>();
  for (const el of children(doc?.documentElement)) {
    if (el.nodeName !== "w:num") continue;
    const id = val(el, "w:numId") ?? "";
    const abstractId = val(child(el, "w:abstractNumId")) ?? "";
    const levels = new Map(abstract.get(abstractId));
    const starts = new Map<number, number>();
    for (const o of children(el).filter((c) => c.nodeName === "w:lvlOverride")) {
      const ilvl = Number(val(o, "w:ilvl"));
      const lvl = child(o, "w:lvl");
      if (lvl) levels.set(ilvl, readLevel(lvl));
      const start = val(child(o, "w:startOverride"));
      if (start !== null) starts.set(ilvl, Number(start));
    }
    levelsByNum.set(id, levels);
    abstractOf.set(id, abstractId);
    restarts.set(id, starts);
  }

  // Lists that share one definition go on counting together, unless one restarts.
  const counters = new Map<string, number[]>();
  const seen = new Set<string>();
  return (numId: string, ilvl: number): string => {
    const levels = levelsByNum.get(numId);
    const level = levels?.get(ilvl);
    if (!levels || !level) return "";
    const key = abstractOf.get(numId)!;
    const counts = counters.get(key) ?? [];
    counters.set(key, counts);
    if (!seen.has(numId)) {
      seen.add(numId);
      for (const [at, start] of restarts.get(numId)!) counts[at] = start - 1;
    }
    counts[ilvl] = (counts[ilvl] ?? level.start - 1) + 1;
    counts.length = ilvl + 1; // deeper levels start again
    if (level.format === "bullet") return "•";
    if (level.format === "none") return "";
    return level.pattern.replace(/%(\d)/g, (_, n: string) => {
      const at = Number(n) - 1;
      const of = levels.get(at);
      return of ? formatNumber(counts[at] ?? of.start, of.format) : "";
    });
  };
}

function formatNumber(n: number, format: string): string {
  if (format === "upperLetter" || format === "lowerLetter") {
    const letter = String.fromCharCode(65 + ((n - 1) % 26)).repeat(Math.ceil(n / 26));
    return format === "upperLetter" ? letter : letter.toLowerCase();
  }
  if (format === "upperRoman" || format === "lowerRoman") {
    const steps: [number, string][] = [
      [50, "l"],
      [40, "xl"],
      [10, "x"],
      [9, "ix"],
      [5, "v"],
      [4, "iv"],
      [1, "i"],
    ];
    let rest = n;
    let roman = "";
    for (const [value, sign] of steps) {
      while (rest >= value) {
        roman += sign;
        rest -= value;
      }
    }
    return format === "upperRoman" ? roman.toUpperCase() : roman;
  }
  return String(n);
}

// ───────────────────────────── Styles ─────────────────────────────

function readStyles(doc: Document | null) {
  const styles = new Map<string, Element>();
  let defaultParagraph: string | null = null;
  for (const el of children(doc?.documentElement)) {
    if (el.nodeName !== "w:style") continue;
    const id = val(el, "w:styleId");
    if (!id) continue;
    styles.set(id, el);
    if (val(el, "w:type") === "paragraph" && val(el, "w:default") === "1") defaultParagraph = id;
  }
  const defaults = child(
    child(child(doc?.documentElement, "w:docDefaults"), "w:rPrDefault"),
    "w:rPr",
  );
  /** The style and everything it is based on, nearest first. */
  const chain = (id: string | null): Element[] => {
    const out: Element[] = [];
    for (let at = id; at && out.length < 20; at = val(child(styles.get(at), "w:basedOn"))) {
      const style = styles.get(at);
      if (!style) break;
      out.push(style);
    }
    return out;
  };
  const font = (rPr: Element | undefined) =>
    val(child(rPr, "w:rFonts"), "w:ascii") || val(child(rPr, "w:rFonts"), "w:hAnsi") || null;
  return {
    paragraphFont: (id: string | null) =>
      chain(id ?? defaultParagraph)
        .map((s) => font(child(s, "w:rPr")))
        .find(Boolean) ?? font(defaults),
    runFont: (rPr: Element | undefined) =>
      font(rPr) ??
      chain(val(child(rPr, "w:rStyle")))
        .map((s) => font(child(s, "w:rPr")))
        .find(Boolean) ??
      null,
    numbering: (id: string | null) =>
      chain(id ?? defaultParagraph)
        .map((s) => child(child(s, "w:pPr"), "w:numPr"))
        .find(Boolean),
  };
}

// ───────────────────────────── Text ─────────────────────────────

const SUPER: Record<string, string> = Object.fromEntries(
  [..."0123456789+-=()n"].map((c, i) => [c, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ"][i]!]),
);
const SUB: Record<string, string> = Object.fromEntries(
  [..."0123456789+-=()"].map((c, i) => [c, [..."₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎"][i]!]),
);

/** x² must not become x2: raised and lowered text is kept as such. */
function shifted(text: string, position: string | null): string {
  const map = position === "superscript" ? SUPER : position === "subscript" ? SUB : null;
  if (!map || text.trim() === "") return text;
  // "1st", "2nd": raised for looks only.
  if (map === SUPER && /^(?:st|nd|rd|th)$/i.test(text.trim())) return text;
  if ([...text].every((c) => map[c])) return [...text].map((c) => map[c]).join("");
  return `${map === SUPER ? "^" : "_"}(${text})`;
}

/** Skipped with everything inside: removed text, and the copy of a text box for old versions. */
const SKIP = new Set(["w:del", "w:moveFrom", "mc:Fallback", "w:instrText", "w:rPr", "w:pPr"]);

/** A text box is read as text; any other shape, chart or diagram is lost. */
const hasTextBoxOnly = (drawing: Element) =>
  drawing.getElementsByTagName("wps:txbx").length > 0 &&
  drawing.getElementsByTagName("wps:wsp").length === 1;

export function readDocx(bytes: Uint8Array): DocxText {
  const files = unzipSync(bytes, {
    filter: (file) => (PARTS as readonly string[]).includes(file.name),
  });
  const doc = parseXml(files["word/document.xml"]);
  const body = child(doc?.documentElement, "w:body");
  if (!body) throw new Error("Not a Word document");
  const nextNumber = readNumbering(parseXml(files["word/numbering.xml"]));
  const styles = readStyles(parseXml(files["word/styles.xml"]));

  const media = new Map<string, string>();
  for (const el of children(parseXml(files[RELS])?.documentElement)) {
    const target = el.getAttribute("Target") ?? "";
    const path = target.startsWith("/") ? target.slice(1) : `word/${target}`;
    if (PICTURE.test(path)) media.set(el.getAttribute("Id") ?? "", path);
  }

  const out: DocxText = { lines: [], lostPictures: 0, equations: 0, fonts: new Set() };

  const text = (value: string): FileLine => ({ text: value });

  const paragraph = (p: Element): FileLine[] => {
    const pPr = child(p, "w:pPr");
    const styleId = val(child(pPr, "w:pStyle"));
    const baseFont = styles.paragraphFont(styleId);
    const boxes: FileLine[] = [];
    const pictures: FilePicture[] = [];
    let line = "";

    const walk = (el: Element, run: { font: string | null; position: string | null }) => {
      for (const node of children(el)) {
        const name = node.nodeName;
        if (SKIP.has(name)) continue;
        if (name === "w:r") {
          const rPr = child(node, "w:rPr");
          if (child(rPr, "w:vanish")) continue;
          walk(node, {
            font: styles.runFont(rPr) ?? baseFont,
            position: val(child(rPr, "w:vertAlign")),
          });
        } else if (name === "w:t") {
          const t = node.textContent ?? "";
          if (t.trim() && run.font) out.fonts.add(run.font);
          line += shifted(t, run.position);
        } else if (name === "w:tab") line += "\t";
        else if (name === "w:br" || name === "w:cr") line += "\n";
        else if (name === "w:noBreakHyphen") line += "-";
        else if (name === "m:oMath") {
          out.equations++;
          line += node.textContent ?? "";
        } else if (name === "w:txbxContent") boxes.push(...blocks(node));
        else {
          const drawn = name === "a:graphicData" && !/\/picture$/.test(val(node, "uri") ?? "");
          if (name === "a:blip" || name === "v:imagedata") {
            const id = val(node, name === "a:blip" ? "r:embed" : "r:id") ?? "";
            const path = media.get(id);
            if (path) pictures.push({ kind: "docx", path });
            else out.lostPictures++;
          } else if (drawn && !hasTextBoxOnly(node)) out.lostPictures++;
          walk(node, run);
        }
      }
    };
    walk(p, { font: baseFont, position: null });

    if (line.trim() !== "") {
      const numPr = child(pPr, "w:numPr") ?? styles.numbering(styleId);
      const numId = val(child(numPr, "w:numId"));
      if (numId && numId !== "0") {
        const number = nextNumber(numId, Number(val(child(numPr, "w:ilvl")) ?? 0));
        if (number) line = `${number} ${line.trimStart()}`;
      }
    }
    return [
      ...line.split("\n").map(text),
      ...boxes,
      ...pictures.map((picture) => ({ text: "", picture })),
    ];
  };

  const blocks = (parent: Element): FileLine[] =>
    children(parent).flatMap((el) => {
      if (el.nodeName === "w:p") return paragraph(el);
      if (el.nodeName === "w:tbl") return children(el).flatMap(row);
      if (["w:sdt", "w:sdtContent", "w:ins", "w:customXml", "w:smartTag"].includes(el.nodeName))
        return blocks(el);
      return [];
    });

  /** A row whose cells are single lines reads as one line; otherwise cell after cell. */
  const row = (tr: Element): FileLine[] => {
    if (tr.nodeName !== "w:tr") return blocks(tr);
    const cells = children(tr)
      .flatMap((c) => (c.nodeName === "w:sdt" ? children(child(c, "w:sdtContent")) : [c]))
      .filter((c) => c.nodeName === "w:tc")
      .map((c) => blocks(c).filter((l) => l.picture || l.text.trim() !== ""));
    const words = cells.map((c) => c.filter((l) => !l.picture));
    return words.every((c) => c.length <= 1)
      ? [
          text(words.flatMap((c) => c.map((l) => l.text.trim())).join("\t")),
          ...cells.flat().filter((l) => l.picture),
        ]
      : cells.flat();
  };

  out.lines = blocks(body);
  return out;
}
