import { readQuestionLines, type FileQuestion, type FileLine } from "@/lib/domain/question-file";
import { checkUnzippedSize } from "@/lib/questions/spreadsheet/read";
import { readDocx } from "./docx";
import { MAX_PDF_PAGES, readPdf } from "./pdf";

/**
 * Reads the questions of an uploaded Word or PDF file on this server: no AI and no other
 * service. The file is not stored. Whatever cannot be read is said in words a teacher can use.
 */

export const QUESTION_FILE_LIMITS = {
  maxBytes: 4 * 1024 * 1024,
  maxUnzippedBytes: 60 * 1024 * 1024,
} as const;

export type QuestionFileResult =
  | { ok: false; error: string }
  | {
      ok: true;
      questions: FileQuestion[];
      /** What the teacher should look at; the questions can still be used. */
      warnings: string[];
      leftOut: string[];
    };

const fail = (error: string): QuestionFileResult => ({ ok: false, error });

const SCANNED =
  "This PDF is a scan or a photo, so it has no text to read. Type the questions in the Word template and upload that.";
const OLD_BANGLA =
  "This file uses an old Bangla font (Bijoy / SutonnyMJ), which cannot be read. Change the text to Unicode Bangla (for example Avro with Nikosh or Kalpurush) and upload it again.";
const DAMAGED = "The file could not be opened. It may be damaged. Save it again and upload it.";

type Kind = "docx" | "pdf" | "old-word" | "picture" | "other";

/** Decided by the content; the name only tells a Word file from other ZIP files. */
export function detectQuestionFile(fileName: string, bytes: Uint8Array): Kind {
  const starts = (...signature: number[]) => signature.every((b, i) => bytes[i] === b);
  if (Buffer.from(bytes.subarray(0, 1024)).includes("%PDF-")) return "pdf";
  if (starts(0x50, 0x4b, 0x03, 0x04)) return /\.docx$/i.test(fileName) ? "docx" : "other";
  // Old .doc files, and .docx files with a password, are both OLE containers.
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) return "old-word";
  if (starts(0xff, 0xd8) || starts(0x89, 0x50) || /\.(jpe?g|png|webp|heic)$/i.test(fileName))
    return "picture";
  return "other";
}

/** Fonts that draw Bangla over Latin letters. "OMJ" fonts (SutonnyOMJ) are Unicode. */
const isOldBanglaFont = (font: string) => /[^O]MJ$|bijoy/i.test(font.trim());

/** Bijoy text shows as Latin letters mixed with these signs. */
export function looksLikeBijoy(text: string): boolean {
  const signs = text.match(/[†‡ˆ‰Š‹ŒšÿÖØ¨©ª«¬®¯°±²³´µ¶¸¼½¾¿]/g)?.length ?? 0;
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  return letters > 40 && !/\p{Script=Bengali}/u.test(text) && signs / letters > 0.04;
}

/** A vowel sign never follows a space in Bangla, so such a space came from the PDF: "হল ো". */
export const joinBanglaSigns = (text: string) =>
  text.replace(/([\u0985-\u09b9\u09dc-\u09df]) (?=[\u09bc\u09be-\u09cd\u09d7])/g, "$1");

export async function readQuestionFile(
  fileName: string,
  bytes: Uint8Array,
): Promise<QuestionFileResult> {
  if (bytes.length === 0) return fail("The file is empty.");
  if (bytes.length > QUESTION_FILE_LIMITS.maxBytes)
    return fail("The file is larger than 4 MB. Make its pictures smaller or split it.");

  const warnings: string[] = [];
  let lines: FileLine[];
  const kind = detectQuestionFile(fileName, bytes);
  switch (kind) {
    case "old-word":
      return fail(
        "This is an old .doc file or it has a password. Open it in Word, save it as .docx without a password, and upload it again.",
      );
    case "picture":
      return fail("This is a picture. Upload a Word (.docx) or PDF file with typed text.");
    case "other":
      return fail("Upload a Word (.docx) or PDF file.");
    case "docx": {
      const size = checkUnzippedSize(bytes, QUESTION_FILE_LIMITS.maxUnzippedBytes);
      if (size === "too-large") return fail("The file is too large to open.");
      try {
        const doc = readDocx(bytes);
        if ([...doc.fonts].some(isOldBanglaFont)) return fail(OLD_BANGLA);
        lines = doc.lines;
        if (doc.lostPictures > 0)
          warnings.push(
            "The file has a drawing or chart that cannot be copied. Add a screenshot of it to its question.",
          );
        if (doc.equations > 0) warnings.push("The file has equations. Check how they were copied.");
      } catch {
        return fail(DAMAGED);
      }
      break;
    }
    case "pdf": {
      try {
        const pdf = await readPdf(bytes);
        if (!pdf.ok) {
          return fail(
            pdf.reason === "password"
              ? "This PDF has a password. Remove the password and upload it again."
              : `This PDF has more than ${MAX_PDF_PAGES} pages. Split it into smaller files.`,
          );
        }
        if (pdf.lines.length === 0) return fail(SCANNED);
        lines = pdf.lines;
        if (pdf.emptyPages.length > 0)
          warnings.push(
            `No text was found on page ${pdf.emptyPages.join(", ")}. If it is a scan, its questions are missing.`,
          );
      } catch {
        return fail(DAMAGED);
      }
    }
  }

  const text = lines.map((l) => l.text).join("\n");
  if (text.trim() === "") return fail("There is no text in this file.");
  if (looksLikeBijoy(text)) return fail(OLD_BANGLA);
  // Many PDFs store Bangla letters in the order they are drawn, which cannot be told for sure.
  if (kind === "pdf" && /\p{Script=Bengali}/u.test(text))
    warnings.push(
      "Bangla text in a PDF is often read wrongly. Check every question, or upload the Word file instead.",
    );
  else if (text.includes("\ufffd"))
    warnings.push("Some letters could not be read. Check every question.");

  const { questions, leftOut, tooMany } = readQuestionLines(
    lines.map((l) => ({ ...l, text: joinBanglaSigns(l.text) })),
  );
  if (questions.length === 0)
    return fail(
      "No questions were found. Number the questions (1., 2., 3.) as in the Word template.",
    );
  const several = questions.filter((q) => q.pictures.length > 1).map((q) => q.number);
  if (several.length > 0)
    warnings.push(
      `Question ${several.join(", ")} has more than one picture in the file. A question can have one: the first was taken.`,
    );
  if (tooMany)
    warnings.push(`Only the first ${questions.length} questions were read. Split the file.`);
  return { ok: true, questions, warnings, leftOut };
}
