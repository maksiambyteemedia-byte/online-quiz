"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { StudentQuestion } from "@/lib/exams/student-view";
import { MAX_PHOTOS_PER_ANSWER, type AnswerPhotoView } from "@/lib/images/answer-photo-view";
import { shrinkIfLarge } from "@/lib/images/shrink-in-browser";
import { PendingCount } from "@/lib/pending-count";

/** `busy`: "upload" while uploading, or the id of the photo being removed. */
export type PhotoStatus = { busy: string | null; error: string | null };

/** A stalled upload gives up after this long, so it cannot block submitting forever. */
const UPLOAD_TIMEOUT_MS = 60_000;

/**
 * Photos of handwritten answers for the whole attempt. The state lives here, not in the
 * question's component, because an upload keeps running when the student moves to another
 * question, and submitting must know about it.
 */
export function useAnswerPhotos(attemptId: string, questions: StudentQuestion[]) {
  const [photos, setPhotos] = useState<Record<string, AnswerPhotoView[]>>(() =>
    Object.fromEntries(questions.map((q) => [q.answerId, q.photos])),
  );
  const latest = useRef(photos);
  const [status, setStatus] = useState<Record<string, PhotoStatus>>({});
  const [pending] = useState(() => new PendingCount());

  const change = useCallback(
    (answerId: string, update: (list: AnswerPhotoView[]) => AnswerPhotoView[]) => {
      latest.current = { ...latest.current, [answerId]: update(latest.current[answerId] ?? []) };
      setPhotos(latest.current);
    },
    [],
  );
  const mark = useCallback((answerId: string, next: PhotoStatus) => {
    setStatus((prev) => ({ ...prev, [answerId]: next }));
  }, []);

  const upload = useCallback(
    (answerId: string, files: File[]) =>
      pending.run(async () => {
        mark(answerId, { busy: "upload", error: null });
        let error: string | null = null;
        try {
          const room = MAX_PHOTOS_PER_ANSWER - (latest.current[answerId]?.length ?? 0);
          for (const file of files.slice(0, Math.max(0, room))) {
            const body = new FormData();
            body.append("file", await shrinkIfLarge(file), file.name || "page.jpg");
            const response = await fetch(photosUrl(attemptId, answerId), {
              method: "POST",
              body,
              signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
            });
            const json = (await response.json().catch(() => null)) as {
              photo?: AnswerPhotoView;
              error?: string;
            } | null;
            const photo = json?.photo;
            if (!response.ok || !photo) {
              error = json?.error ?? "The photo could not be uploaded. Please try again.";
              break;
            }
            change(answerId, (list) => [...list, photo]);
          }
        } catch {
          error = "The photo could not be uploaded. Check your connection and try again.";
        }
        mark(answerId, { busy: null, error });
      }),
    [attemptId, change, mark, pending],
  );

  const remove = useCallback(
    (answerId: string, photoId: string) =>
      pending.run(async () => {
        mark(answerId, { busy: photoId, error: null });
        let error: string | null = null;
        try {
          const response = await fetch(
            `${photosUrl(attemptId, answerId)}/${encodeURIComponent(photoId)}`,
            { method: "DELETE", signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) },
          );
          if (response.ok) change(answerId, (list) => list.filter((p) => p.id !== photoId));
          else {
            const json = (await response.json().catch(() => null)) as { error?: string } | null;
            error = json?.error ?? "The photo could not be removed. Please try again.";
          }
        } catch {
          error = "The photo could not be removed. Check your connection and try again.";
        }
        mark(answerId, { busy: null, error });
      }),
    [attemptId, change, mark, pending],
  );

  return useMemo(
    () => ({ photos, status, upload, remove, pending }),
    [photos, status, upload, remove, pending],
  );
}

function photosUrl(attemptId: string, answerId: string): string {
  return `/api/attempts/${encodeURIComponent(attemptId)}/answers/${encodeURIComponent(answerId)}/photos`;
}
