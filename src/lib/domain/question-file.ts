import { normalizeAnswerText } from "./text";
import { QUESTION_LIMITS as L } from "@/lib/questions/constants";

/**
 * Turns the text lines of a question paper (from a Word or PDF file) into questions. Pure and
 * rule-based: no AI, no network. The layout is the one of the Word template:
 *
 *   1. Question text [2]        a number starts a question; its marks stand in square brackets
 *   A. First option             options are lettered in order (A, B, … or ক, খ, …)
 *   Answer: B                   several letters = several correct options
 *   Model answer: …             for a written question; may go on over several lines
 *
 * Nothing is guessed: whatever is missing or does not fit is reported in `problems`, and the
 * teacher has to settle it before the question can be used.
 */

export type FileQuestion = {
  /** The number printed in the file. */
  number: number;
  type: "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "ESSAY";
  stem: string;
  options: { text: string; isCorrect: boolean }[];
  modelAnswer: string;
  /** "" when the file does not say. */
  marks: string;
  /** Must be fixed before saving. */
  problems: string[];
  /** Where in the file its pictures are; the browser cuts them out and uploads them. */
  pictures: FilePicture[];
};

/** A place on a PDF page (in PDF points, y upwards) or a picture stored inside a Word file. */
export type FilePicture =
  | { kind: "pdf"; page: number; box: [left: number, bottom: number, right: number, top: number] }
  | { kind: "docx"; path: string };

/** `wrapped`: the line may continue the one above it (PDF), so it is joined with a space. */
export type FileLine = {
  text: string;
  wrapped?: boolean;
  /** A picture that stands here instead of text. */
  picture?: FilePicture;
  /** A page header or footer: never part of a question. */
  aside?: boolean;
};

export const MAX_FILE_QUESTIONS = 200;

const BANGLA_LETTERS = "কখগঘঙচছজ";
const COLON = "[:：ঃ=]";

const QUESTION =
  /^(q(?:uestion)?\s*\.?\s*(?:no\s*\.?\s*)?|প্রশ্ন\s*(?:নং\s*)?)?(\d{1,3})\s*[.)।:]\s*(?!\d)(.*)$/iu;
const SECTION =
  /^(?:(?:section|part|group)\s*[-:]?\s*(?:[a-h]|[ivx]{1,4}|\d{1,2})\s*(?:[-–:.(].{0,60})?|(?:বিভাগ|অংশ)\s*[-:]?\s*[^\s:]{1,3}\s*(?:[-–:.(].{0,60})?|(?:mcqs?|saqs?|written|multiple choice questions?|short answer questions?|written questions?)\s*[:.]?)$/iu;
const MODEL_ANSWER = new RegExp(
  `^(?:(?:model|sample)\\s+answer|(?:নমুনা|আদর্শ|মডেল)\\s+উত্তর)\\s*(?:${COLON}|[-–])\\s*(.*)$`,
  "iu",
);
const ANSWER = new RegExp(
  `^(?:(?:correct\\s+)?answers?|correct\\s+options?|ans|(?:সঠিক\\s+)?উত্তর)\\s*\\.?\\s*(?:${COLON}|[-–])\\s*(.*)$`,
  "iu",
);
const UNIT = "(?:marks?|নম্বর|মান)";
/** "5", or the marks of parts: "2+3", "2+3=5". */
const NUM = "\\d+(?:\\.\\d+)?";
const AMOUNT = `${NUM}(?:\\s*\\+\\s*${NUM})*(?:\\s*=\\s*${NUM})?`;
/** A line of its own: "Marks: 5". */
const MARKS_LINE = new RegExp(
  `^(?:marks?|নম্বর|পূর্ণমান)\\s*(?:${COLON}|[-–])\\s*(${AMOUNT})\\s*$`,
  "iu",
);
/** A line of its own: "5 marks". */
const BARE_MARKS_LINE = new RegExp(`^[-–—]?\\s*(${AMOUNT})\\s*${UNIT}\\s*\\.?$`, "iu");
/** "[2]", "[2+3]", "[2 marks]", "(2 marks)": plain "(2)" is left alone, it may be part of the question. */
const MARKS_TAG = new RegExp(
  `(?:^|\\s)(?:\\[\\s*(?:${UNIT}\\s*${COLON}?\\s*)?(${AMOUNT})\\s*${UNIT}?\\s*\\]|\\(\\s*(?:${UNIT}\\s*${COLON}?\\s*(${AMOUNT})|(${AMOUNT})\\s*${UNIT})\\s*\\))\\s*$`,
  "iu",
);
/**
 * Marks without brackets at the end of a line. "Marks: 5" says what it is, unless it is the total of
 * the paper; "5 marks" counts only after a finished sentence or a dash, because "… if he got
 * 5 marks" is part of the question.
 */
const MARKS_IN_WORDS = new RegExp(
  `(?:(?<!\\b(?:full|total|pass|maximum|obtained))\\s[-–—]?\\s*${UNIT}\\s*${COLON}\\s*(${AMOUNT})|(?:(?<=[?.!:;।)\\]])\\s+|(?<!\\d)\\s+[-–—]\\s*)(${AMOUNT})\\s*${UNIT})\\s*\\.?$`,
  "iu",
);

/** "Answer all questions. Each question carries 2 marks." above the questions of a section. */
const EACH_MARKS =
  /(?:each|every|all)\s+(?:questions?|mcqs?|items?)\s+(?:carr(?:y|ies)|is\s+worth|has|have)\s+(?:equal\s+marks?\s*[:(]?\s*)?(\d+(?:\.\d+)?)\s*marks?\b/i;
const INSTRUCTION = new RegExp(
  `^[([]?(?:(?:please\\s+)?(?:answer|attempt|choose|select|tick)\\b[^.:;]{0,80}[.:;,]\\s*)?${EACH_MARKS.source}`,
  "i",
);
const END_OF_PAPER =
  /^[\s*_–—-]*(?:(?:the\s+)?end(?:\s+of\s+(?:the\s+)?(?:questions?|question\s+paper|paper|exam(?:ination)?))?|p\.?\s?t\.?\s?o\.?|please\s+turn\s+over|(?:best\s+of|good)\s+luck)[\s.!*_–—-]*$/i;
/** A part of a written question asks something; the choices of an MCQ do not. */
const ASKS =
  /\?\s*(?:[([].*[)\]])?$|^(?:what|why|how|when|where|which|who|define|explain|identify|describe|calculate|compute|draw|write|compare|discuss|list|state|show|prove|find|determine|mention|differentiate|distinguish|derive|design|give|name|convert|construct|solve|evaluate|justify|illustrate|analy[sz]e|outline|briefly)\b/i;

/** Bangla digits as ASCII, for reading numbers only; the text itself is never changed. */
const asciiDigits = (text: string) =>
  text.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));

const tidy = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    // Some PDFs give NUL and other control characters, which Postgres cannot store.
    .replace(/[^\P{Cc}\t]|[\ufeff\u00ad]/gu, "")
    .trim();

const letterIndex = (letter: string) => {
  const bangla = BANGLA_LETTERS.indexOf(letter);
  return bangla >= 0 ? bangla : letter.toLowerCase().charCodeAt(0) - 97;
};

type Label =
  | { kind: "question"; number: number; explicit: boolean; rest: string }
  | { kind: "option"; index: number; rest: string }
  | { kind: "answer" | "modelAnswer"; rest: string }
  | { kind: "marks"; value: string; bare: boolean }
  | { kind: "section"; each: string }
  | { kind: "text" };

/** Whether a line starts something of its own, so that it cannot be a word inside a drawing. */
export const startsItem = (text: string) => label(tidy(text)).kind !== "text";

function label(text: string): Label {
  // Digits are replaced one for one, so positions in `text` and `plain` are the same.
  const plain = asciiDigits(text);
  const rest = (group: string) => (group === "" ? "" : text.slice(text.length - group.length));
  let m = QUESTION.exec(plain);
  if (m) return { kind: "question", number: Number(m[2]), explicit: !!m[1], rest: rest(m[3]!) };
  m = MODEL_ANSWER.exec(plain);
  if (m) return { kind: "modelAnswer", rest: rest(m[1]!) };
  m = ANSWER.exec(plain);
  if (m) return { kind: "answer", rest: rest(m[1]!) };
  m = MARKS_LINE.exec(plain);
  if (m) return { kind: "marks", value: m[1]!, bare: false };
  m = BARE_MARKS_LINE.exec(plain);
  if (m) return { kind: "marks", value: m[1]!, bare: true };
  if (SECTION.test(plain) || INSTRUCTION.test(plain)) {
    return { kind: "section", each: EACH_MARKS.exec(plain)?.[1] ?? "" };
  }
  m = /^\(?\s*([a-hক-ঘঙচছজ])\s*[).।:]\s*(.*)$/iu.exec(plain);
  if (m) return { kind: "option", index: letterIndex(m[1]!), rest: rest(m[2]!) };
  return { kind: "text" };
}

/** Splits "A. x   B. y" and "D. z   Answer: B" (columns, tabs) into one line per item. */
function splitColumns(line: FileLine): FileLine[] {
  const parts = line.text
    .split(/\t+| {2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const out: FileLine[] = [];
  for (const part of parts) {
    const kind = label(part).kind;
    const starts = kind === "option" || kind === "answer" || kind === "modelAnswer";
    if (out.length === 0) out.push({ ...line, text: part });
    else if (starts || kind === "marks") out.push({ text: part });
    else out[out.length - 1]!.text += ` ${part}`;
  }
  return out.flatMap(splitTightOptions);
}

/** "A. x B. y C. z" with single spaces: only when at least three letters follow each other. */
function splitTightOptions(line: FileLine): FileLine[] {
  const first = label(line.text);
  if (first.kind !== "option") return [line];
  const cuts = [0];
  const letters = /\p{Script=Bengali}/u.test(line.text.replace(/^\(/, "")[0]!)
    ? BANGLA_LETTERS
    : "abcdefgh";
  for (let i = first.index + 1; i < letters.length; i++) {
    const next = new RegExp(`\\s\\(?${letters[i]}\\s?[).।]\\s`, "iu");
    const from = cuts[cuts.length - 1]! + 1;
    const at = line.text.slice(from).search(next);
    if (at < 0) break;
    cuts.push(from + at);
  }
  if (cuts.length < 3) return [line];
  return cuts.map((start, i) => ({
    ...(i === 0 ? line : {}),
    text: line.text.slice(start, cuts[i + 1]).trim(),
  }));
}

type Draft = {
  number: number;
  stem: string;
  options: string[];
  /** Options as they were written, for putting parts (a), (b) back into a written question. */
  optionLines: string[];
  answer: string | null;
  modelAnswer: string | null;
  marks: string;
  pictures: FilePicture[];
  each: string;
};

const addMarks = (list: readonly string[]) =>
  String(Math.round(list.reduce((sum, m) => sum + Number(m) * 100, 0)) / 100);

/** "2+3" is 5. Null when a written total ("2+3=6") does not agree: the teacher decides. */
function amount(written: string): string | null {
  const [sum, total] = written.split("=").map((side) => side.trim());
  if (!sum!.includes("+") && total === undefined) return sum!;
  const added = addMarks(sum!.split("+"));
  return total === undefined || Number(total) === Number(added) ? added : null;
}

type Tag = { text: string; marks: string };

function cutMarks(pattern: RegExp, text: string): Tag | null {
  const m = pattern.exec(asciiDigits(text));
  const marks = m && amount((m[1] ?? m[2] ?? m[3])!);
  return m && marks !== null ? { text: text.slice(0, m.index).trim(), marks } : null;
}

/** Marks in brackets at the end of a line. */
const takeMarks = (text: string) => cutMarks(MARKS_TAG, text);

/** The same, or in words. Not used to decide where a question starts: model answers have such lines. */
const takeAnyMarks = (text: string) => takeMarks(text) ?? cutMarks(MARKS_IN_WORDS, text);

export type FileReading = {
  questions: FileQuestion[];
  /** Text before the first question or under a heading; never silently part of a question. */
  leftOut: string[];
  tooMany: boolean;
};

export function readQuestionLines(input: readonly FileLine[]): FileReading {
  const lines = input
    .map((l) => ({ ...l, text: tidy(l.text) }))
    .filter((l) => l.text !== "" || l.picture)
    .map((l) => (END_OF_PAPER.test(l.text) ? { ...l, aside: true } : l))
    .flatMap((l) => (l.picture || l.aside ? [l] : splitColumns(l)));
  const labels = lines.map((l): Label => (l.picture || l.aside ? { kind: "text" } : label(l.text)));

  /** What the lines up to the next number say about whether this one is a question. */
  const evidence = (from: number) => {
    let tag = takeMarks(lines[from]!.text) !== null;
    for (let i = from + 1; i < lines.length; i++) {
      const kind = labels[i]!.kind;
      if (kind === "question" || kind === "section") break;
      const l = labels[i]!;
      if (l.kind === "marks" && l.bare) continue;
      if (kind === "option" || kind === "answer" || kind === "modelAnswer" || kind === "marks") {
        return { tag, any: true };
      }
      tag ||= takeMarks(lines[i]!.text) !== null;
    }
    return { tag, any: tag };
  };

  const drafts: Draft[] = [];
  const leftOut: string[] = [];
  let current: Draft | null = null;
  let last = 0;
  /** Last number of a list inside the current question ("1. … 2. …" in a model answer). */
  let inner = 0;
  let restart = false;
  /** Marks of every question of this section, as its heading says. */
  let each = "";

  // Marks end a line, so what follows them does not go on with it.
  const append = (before: string, line: FileLine) =>
    before === ""
      ? line.text
      : before + (line.wrapped && !takeAnyMarks(before) ? " " : "\n") + line.text;

  const startsQuestion = (i: number, l: Extract<Label, { kind: "question" }>): boolean => {
    if (!current || l.explicit || restart) return true;
    const e = evidence(i);
    // Inside a numbered list, the next number is a question only with marks of its own.
    if (inner > 0 && l.number === inner + 1 && !(e.tag && l.number === last + 1)) {
      return e.any && takeAnyMarks(current.stem) === null && l.number === last + 1;
    }
    if (l.number === last + 1) return e.any || current.modelAnswer === null;
    return e.any && (l.number === 1 || l.number > last);
  };

  lines.forEach((line, i) => {
    const l = labels[i]!;
    if (line.picture) {
      current?.pictures.push(line.picture);
      return;
    }
    if (line.aside) {
      leftOut.push(line.text);
      return;
    }
    if (l.kind === "section") {
      // The instruction under a heading belongs to that heading.
      if (current || l.each) each = l.each;
      current = null;
      restart = true;
      leftOut.push(line.text);
      return;
    }
    if (l.kind === "question") {
      if (startsQuestion(i, l)) {
        current = {
          number: l.number,
          stem: l.rest,
          options: [],
          optionLines: [],
          answer: null,
          modelAnswer: null,
          marks: "",
          pictures: [],
          each,
        };
        drafts.push(current);
        last = l.number;
        inner = 0;
        restart = false;
        return;
      }
      inner = l.number;
    }
    if (!current) {
      leftOut.push(line.text);
      return;
    }
    const q = current;
    const writing = q.modelAnswer !== null;
    // "2 marks" inside a model answer says what a point of it is worth.
    const lineMarks = l.kind === "marks" && !(l.bare && writing) ? amount(l.value) : null;
    if (lineMarks !== null && q.marks === "") {
      q.marks = lineMarks;
    } else if (l.kind === "modelAnswer" && !writing) {
      q.modelAnswer = l.rest;
    } else if (l.kind === "answer" && !writing && q.answer === null) {
      // Without options, "Answer:" gives the model answer of a written question.
      if (q.options.length === 0) q.modelAnswer = l.rest;
      else q.answer = l.rest;
    } else if (
      l.kind === "option" &&
      !writing &&
      q.answer === null &&
      l.index === q.options.length
    ) {
      q.options.push(l.rest);
      q.optionLines.push(line.text);
    } else if (writing) {
      q.modelAnswer = append(q.modelAnswer!, line);
    } else if (q.answer !== null) {
      q.answer = append(q.answer, line);
    } else if (q.options.length > 0) {
      const at = q.options.length - 1;
      q.options[at] = append(q.options[at]!, line);
      q.optionLines[at] = append(q.optionLines[at]!, line);
    } else {
      q.stem = append(q.stem, line);
    }
  });

  return {
    questions: drafts.slice(0, MAX_FILE_QUESTIONS).map(finish),
    leftOut,
    tooMany: drafts.length > MAX_FILE_QUESTIONS,
  };
}

/** Which options an answer such as "B", "A and C", "(খ) ঢাকা" or "Dhaka" means; null = unclear. */
function readKey(answer: string, options: readonly string[]): number[] | null {
  const text = answer.trim();
  const inRange = (keys: number[]) =>
    keys.length > 0 && keys.every((k) => k >= 0 && k < options.length) ? keys : null;

  const list = /^\(?[a-hক-ঘঙচছজ]\)?\.?(?:\s*(?:,|&|\/|;|and|ও|এবং|\s)\s*\(?[a-hক-ঘঙচছজ]\)?\.?)*$/iu;
  if (list.test(text)) {
    const letters = text.replace(/and|এবং|ও/giu, " ").match(/[a-hক-ঘঙচছজ]/giu) ?? [];
    return inRange([...new Set(letters.map(letterIndex))]);
  }
  const same = options.flatMap((o, i) =>
    normalizeAnswerText(o) === normalizeAnswerText(text) ? [i] : [],
  );
  if (same.length === 1) return same;
  // "B. Dhaka": the letter and the text must agree, otherwise the teacher decides.
  const both = /^\(?([a-hক-ঘঙচছজ])\s*[).।:-]\s*(.+)$/iu.exec(text);
  if (both) {
    const key = letterIndex(both[1]!);
    const option = options[key];
    if (option !== undefined && normalizeAnswerText(option) === normalizeAnswerText(both[2]!)) {
      return [key];
    }
  }
  return null;
}

function finish(d: Draft): FileQuestion {
  const problems: string[] = [];
  let { stem, marks, modelAnswer } = d;
  let options = d.options;

  // Marks stand at the end of the question text (of any of its lines, if only one has them).
  const stemLines = stem.split("\n");
  const take = stemLines.some((text) => takeMarks(text)) ? takeMarks : takeAnyMarks;
  const tagged = stemLines.map((text) => ({ text, tag: take(text) }));
  if (tagged.filter((l) => l.tag).length === 1) {
    stem = tagged.map((l) => l.tag?.text ?? l.text).join("\n");
    if (marks === "") marks = tagged.find((l) => l.tag)!.tag!.marks;
  }

  // "a) What is …? b) Explain …" without a key are the parts of a written question.
  const asking = options.filter((o) => ASKS.test(takeAnyMarks(o)?.text ?? o.trim())).length;
  const parts = !d.answer?.trim() && options.length > 0 && asking * 2 > options.length;
  const written = modelAnswer !== null || options.length === 0 || parts;
  if (written && options.length > 0) {
    // Parts (a), (b), … of a written question, not choices. Their marks stay in the text; when
    // the question has none of its own and every part does, it is worth their sum.
    stem = [stem, ...d.optionLines].join("\n");
    const partMarks = d.optionLines.map((l) => takeAnyMarks(l)?.marks);
    if (marks === "" && partMarks.every((m) => m !== undefined)) marks = addMarks(partMarks);
    options = [];
  }
  if (marks === "" && d.each !== "") {
    marks = d.each;
    // "… with an example. (5)": the heading confirms that this number is the marks.
    const repeated = /\s\((\d+(?:\.\d+)?)\)$/.exec(stem);
    if (repeated && Number(repeated[1]) === Number(marks)) stem = stem.slice(0, repeated.index);
  }
  stem = stem.trim();
  modelAnswer = (modelAnswer ?? "").trim();

  if (stem === "") problems.push("The question text is missing.");
  if (stem.length > L.stemMax) problems.push("The question text is too long.");

  let keys: number[] = [];
  if (written) {
    if (modelAnswer === "") problems.push("The model answer is missing.");
    if (modelAnswer.length > L.explanationMax) problems.push("The model answer is too long.");
  } else {
    if (options.length < L.optionMin) problems.push("An MCQ needs at least two options.");
    if (options.some((o) => o.trim() === "")) problems.push("An option is empty.");
    if (options.some((o) => o.length > L.optionTextMax)) problems.push("An option is too long.");
    const texts = options.map((o) => normalizeAnswerText(o)).filter(Boolean);
    if (new Set(texts).size < texts.length) problems.push("Two options are the same.");
    if (!d.answer?.trim()) problems.push("The correct answer is missing.");
    else {
      const read = readKey(d.answer, options);
      if (read) keys = read;
      else problems.push(`The answer “${d.answer.trim().slice(0, 60)}” does not match an option.`);
    }
  }

  const value = Number(marks);
  if (marks === "") problems.push("The marks are missing.");
  else if (!(value > 0) || value > L.marksMax || !/^\d+(\.\d{1,2})?$/.test(marks)) {
    problems.push(`The marks “${marks}” are not valid.`);
    marks = "";
  } else marks = String(value);

  return {
    number: d.number,
    type: written ? "ESSAY" : keys.length > 1 ? "MULTIPLE_CHOICE" : "SINGLE_CHOICE",
    stem,
    options: options.map((text, i) => ({ text: text.trim(), isCorrect: keys.includes(i) })),
    modelAnswer: written ? modelAnswer : "",
    marks,
    problems,
    pictures: d.pictures,
  };
}
