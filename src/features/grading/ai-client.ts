import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  AI_SYSTEM_PROMPT,
  aiQuestionText,
  aiReplySchema,
  aiStudentText,
  readAiReply,
  type AiVerdict,
} from "@/lib/domain/ai-marking";
import { AI_FALLBACK, AI_MODEL, getAnthropic, pictureBlocks } from "@/lib/server/anthropic";
import type { AiMarkInput, AiMarker } from "./ai-grading-service";

const FAILED: AiVerdict = { ok: false, flag: "FAILED", reason: null, suggestedCents: null };

type Block = Anthropic.Beta.BetaContentBlockParam;

/** The student's name and email are never part of the request. */
function content(input: AiMarkInput): Block[] {
  return [
    { type: "text", text: aiQuestionText(input) },
    ...(input.questionImage
      ? pictureBlocks("Picture shown with the question:", input.questionImage)
      : []),
    ...input.photos.flatMap((data, i) => pictureBlocks(`Student's page ${i + 1}:`, data)),
    { type: "text", text: aiStudentText(input.typed, input.photos.length) },
  ];
}

/** Null when no API key is configured: teachers then mark written answers themselves. */
export function getAiMarker(): AiMarker | null {
  const anthropic = getAnthropic();
  if (!anthropic) return null;

  return async (input) => {
    const message = await anthropic.beta.messages.parse({
      ...AI_FALLBACK,
      model: AI_MODEL,
      max_tokens: 16_000,
      output_config: { effort: "medium", format: betaZodOutputFormat(aiReplySchema) },
      system: AI_SYSTEM_PROMPT,
      messages: [{ role: "user", content: content(input) }],
    });
    if (message.stop_reason !== "end_turn" || !message.parsed_output) {
      console.error("[ai-grading] no usable reply:", message.stop_reason);
      return FAILED;
    }
    return readAiReply(message.parsed_output, input.maxCents);
  };
}
