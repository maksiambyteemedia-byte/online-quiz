/** Shows what the website reads from a file: npx tsx scripts/read-question-file.ts <file> */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { readQuestionFile } from "../src/lib/questions/document/read-file";

async function main() {
  const path = process.argv[2];
  if (!path) throw new Error("Give the path of a .docx or .pdf file.");
  const result = await readQuestionFile(basename(path), new Uint8Array(readFileSync(path)));
  if (!result.ok) return console.info(`NOT READ: ${result.error}`);
  for (const w of result.warnings) console.info(`NOTE: ${w}`);
  for (const q of result.questions) {
    console.info(`\n${q.number}. [${q.type}, marks ${q.marks || "?"}] ${q.stem}`);
    q.options.forEach((o, i) =>
      console.info(`   ${o.isCorrect ? "✔" : " "} ${String.fromCharCode(65 + i)}. ${o.text}`),
    );
    if (q.modelAnswer) console.info(`   Model answer: ${q.modelAnswer}`);
    for (const p of q.pictures) console.info(`   [picture] ${JSON.stringify(p)}`);
    for (const p of q.problems) console.info(`   !! ${p}`);
  }
  console.info(`\n${result.questions.length} questions read.`);
}
void main();
