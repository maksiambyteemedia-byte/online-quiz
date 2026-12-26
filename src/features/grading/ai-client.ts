import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  AI_SYSTEM_PROMPT,
  aiQuestionText,
  aiReplySchema,
  aiStudentText,
  readAiReply,
  type AiVerdict,
} from "@/lib/domain/ai-marking";
import { getEnv } from "@/lib/env";
import type { AiMarkInput, AiMarker } from "./ai-grading-service";

/** The only place that talks to the Claude API. The key is read on the server, never sent out. */

const MODEL = "claude-opus-5-6";
const REQUEST_TIMEOUT_MS = 90_000;

const FAILED: AiVerdict = { ok: false, flag: "FAILED", reason: null, suggestedCents: null };

type Block = Anthropic.Beta.BetaContentBlockParam;

function picture(label: string, data: Uint8Array): Block[] {
  return [
    { type: "text", text: label },
    {
      type: "image",
      source: {
        type: "base64",
        media_type: "image/webp",
        data: Buffer.from(data).toString("base64"),
      },
    },
  ];
}

/** The student's name and email are never part of the request. */
function content(input: AiMarkInput): Block[] {
  return [
    { type: "text", text: aiQuestionText(input) },
    ...(input.questionImage
      ? picture("Picture shown with the question:", input.questionImage)
      : []),
    ...input.photos.flatMap((data, i) => picture(`Student's page ${i + 1}:`, data)),
    { type: "text", text: aiStudentText(input.typed, input.photos.length) },
  ];
}

let client: Anthropic | undefined;

export function isAiConfigured(): boolean {
  return getEnv().ANTHROPIC_API_KEY !== undefined;
}

/** Null when no API key is configured: teachers then mark written answers themselves. */
export function getAiMarker(): AiMarker | null {
  const apiKey = getEnv().ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  client ??= new Anthropic({
    apiKey,
    authToken: null,
    timeout: REQUEST_TIMEOUT_MS,
    maxRetries: 1,
  });
  const anthropic = client;

  return async (input) => {
    const message = await anthropic.beta.messages.parse({
      model: MODEL,
      max_tokens: 16_000,
      // A declined request is retried on the model Anthropic recommends for it.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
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
