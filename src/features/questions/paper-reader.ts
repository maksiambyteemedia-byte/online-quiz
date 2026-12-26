import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  PAPER_SYSTEM_PROMPT,
  paperReplySchema,
  readPaperReply,
  type PaperDraft,
} from "@/lib/domain/question-paper";
import { AI_FALLBACK, AI_MODEL, getAnthropic, pictureBlocks } from "@/lib/server/anthropic";

const TIMEOUT_MS = 240_000;

/** Reads the pages of a question paper. Null when the AI gave no usable reply; never throws. */
export async function readQuestionPaper(
  pages: readonly Uint8Array[],
  allow: { written: boolean },
): Promise<PaperDraft | null> {
  const anthropic = getAnthropic();
  if (!anthropic) return null;
  try {
    // Streamed because a long paper is a long reply; only the finished reply is used.
    const message = await anthropic.beta.messages
      .stream(
        {
          ...AI_FALLBACK,
          model: AI_MODEL,
          max_tokens: 32_000,
          output_config: { effort: "medium", format: betaZodOutputFormat(paperReplySchema) },
          system: PAPER_SYSTEM_PROMPT,
          messages: [
            {
              role: "user",
              content: [
                ...pages.flatMap((data, i) => pictureBlocks(`Page ${i + 1}:`, data)),
                { type: "text", text: "Copy every question from these pages." },
              ],
            },
          ],
        },
        { timeout: TIMEOUT_MS, maxRetries: 0, signal: AbortSignal.timeout(TIMEOUT_MS) },
      )
      .finalMessage();
    if (message.stop_reason !== "end_turn" || !message.parsed_output) {
      console.error("[question-paper] no usable reply:", message.stop_reason);
      return null;
    }
    return readPaperReply(message.parsed_output, allow);
  } catch (error) {
    console.error("[question-paper] failed", error);
    return null;
  }
}
