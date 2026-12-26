import { shrinkIfLarge } from "./shrink-in-browser";

/** Uploads a picture from the browser; answers its id, or what went wrong. */
export async function uploadQuestionImage(
  file: File,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const body = new FormData();
    body.append("file", await shrinkIfLarge(file), file.name || "picture");
    const response = await fetch("/api/question-images", { method: "POST", body });
    const json: unknown = await response.json().catch(() => null);
    const data = (json ?? {}) as { ok?: boolean; id?: string; error?: string };
    if (!response.ok || !data.ok || !data.id) {
      return {
        ok: false,
        error: data.error ?? "The picture could not be uploaded. Please try again.",
      };
    }
    return { ok: true, id: data.id };
  } catch {
    return {
      ok: false,
      error: "The picture could not be uploaded. Check your connection and try again.",
    };
  }
}
