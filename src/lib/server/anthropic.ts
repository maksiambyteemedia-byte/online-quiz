import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { getEnv } from "@/lib/env";

/** The Claude API client. The key is read here, on the server only, and never sent out. */

export const AI_MODEL = "claude-opus-5-6";

/** A declined request is retried on the model Anthropic recommends for it. */
export const AI_FALLBACK = {
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
} satisfies Pick<Anthropic.Beta.MessageCreateParams, "betas" | "fallbacks">;

let client: Anthropic | undefined;

export function isAiConfigured(): boolean {
  return getEnv().ANTHROPIC_API_KEY !== undefined;
}

/** Null when no API key is configured. */
export function getAnthropic(): Anthropic | null {
  const apiKey = getEnv().ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  client ??= new Anthropic({ apiKey, authToken: null, timeout: 90_000, maxRetries: 1 });
  return client;
}

/** A labelled picture (all stored pictures are WebP). */
export function pictureBlocks(
  label: string,
  data: Uint8Array,
): Anthropic.Beta.BetaContentBlockParam[] {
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
