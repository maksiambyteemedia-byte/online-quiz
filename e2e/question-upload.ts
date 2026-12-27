import { expect, type Page } from "@playwright/test";
import { Document, Packer, Paragraph } from "docx";

export const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A Word file with one paragraph per line. */
export async function word(lines: string[]) {
  const doc = new Document({ sections: [{ children: lines.map((l) => new Paragraph(l)) }] });
  return { name: "paper.docx", mimeType: DOCX, buffer: await Packer.toBuffer(doc) };
}

/** From the exam page to the preview of an uploaded file. */
export async function openPreview(page: Page, lines: string[]) {
  await page.getByRole("link", { name: "Upload Word or PDF" }).click();
  await expect(page).toHaveURL(/\/questions\/upload$/);
  await page.getByLabel("Question file").setInputFiles(await word(lines));
  await expect(page.getByRole("heading", { name: "Check the questions" })).toBeVisible();
}

export async function addAll(page: Page) {
  await page.getByRole("button", { name: "Add all to exam" }).click();
  await expect(page).toHaveURL(/\/edit$/, { timeout: 15_000 });
}
