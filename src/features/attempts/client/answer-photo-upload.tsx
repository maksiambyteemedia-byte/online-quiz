"use client";

import { CameraIcon, Loader2Icon, Trash2Icon } from "lucide-react";
import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useFileDrop } from "@/hooks/use-file-drop";
import { pickPictures } from "@/lib/images/dropped-files";
import { MAX_PHOTOS_PER_ANSWER, type AnswerPhotoView } from "@/lib/images/answer-photo-view";
import type { PhotoStatus } from "./use-answer-photos";

/**
 * Written answers: the student writes on paper, takes a photo of each page (phone camera or a
 * file) and uploads it here. Photos are stored on the server at once (not in the autosave
 * batch), so they survive a reload; they can be removed until the attempt ends.
 */
export function AnswerPhotoUpload({
  photos,
  status,
  onUpload,
  onRemove,
  onPickerOpen,
  onPickerClose,
  onDragStart,
  onDropped,
}: {
  photos: AnswerPhotoView[];
  status: PhotoStatus;
  onUpload: (files: File[]) => void;
  onRemove: (photoId: string) => void;
  /** The camera or file picker opens: leaving the page for it is expected. */
  onPickerOpen: () => void;
  onPickerClose: () => void;
  /** Photos are dragged in from another window, which is expected in the same way. */
  onDragStart: () => void;
  onDropped: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [dropError, setDropError] = useState<string | null>(null);
  const { busy } = status;
  const error = dropError ?? status.error;
  const full = photos.length >= MAX_PHOTOS_PER_ANSWER;

  // React has no typed onCancel for file inputs, so listen to the element itself.
  useEffect(() => {
    const input = inputRef.current;
    input?.addEventListener("cancel", onPickerClose);
    return () => input?.removeEventListener("cancel", onPickerClose);
  }, [onPickerClose]);

  useFileDrop(inputRef, {
    disabled: busy !== null || full,
    onDragStart,
    onDragCancel: onPickerClose,
    onFiles: (files) => {
      onDropped();
      const picked = pickPictures(files, MAX_PHOTOS_PER_ANSWER - photos.length);
      setDropError(picked.ok ? null : picked.error);
      if (picked.ok) onUpload(picked.files);
    },
  });

  return (
    <section aria-label="Photos of your written answer" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          aria-label="Take or choose photos of your written answer"
          aria-describedby={hintId}
          disabled={busy !== null || full}
          onClick={onPickerOpen}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = ""; // so the same file can be chosen again
            onPickerClose();
            setDropError(null);
            if (files.length > 0) onUpload(files);
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={busy !== null || full}
          onClick={() => inputRef.current?.click()}
        >
          {busy === "upload" ? (
            <Loader2Icon className="animate-spin" aria-hidden />
          ) : (
            <CameraIcon aria-hidden />
          )}
          {busy === "upload" ? "Uploading…" : "Add photo of your paper"}
        </Button>
        <p id={hintId} className="text-xs text-muted-foreground">
          Wrote on paper? Take a clear photo of each page (up to {MAX_PHOTOS_PER_ANSWER}).
          <span className="max-sm:hidden"> On a computer you can also drop photos here.</span>
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {photos.length > 0 ? (
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((photo, index) => (
            <li key={photo.id} className="flex flex-col gap-1.5">
              {/* Not a link: another tab would count as leaving the exam. */}
              <Dialog>
                <DialogTrigger asChild>
                  <button
                    type="button"
                    className="block cursor-zoom-in overflow-hidden rounded-lg border bg-card focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <Image
                      src={photo.src}
                      alt={`Page ${index + 1} of your written answer`}
                      width={photo.width}
                      height={photo.height}
                      unoptimized
                      className="block aspect-[3/4] h-auto w-full object-cover"
                    />
                    <span className="sr-only"> (enlarge)</span>
                  </button>
                </DialogTrigger>
                <DialogContent className="max-h-[92dvh] w-auto max-w-[96vw] overflow-auto p-3 sm:max-w-[96vw]">
                  <DialogTitle className="sr-only">Page {index + 1}</DialogTitle>
                  <Image
                    src={photo.src}
                    alt={`Page ${index + 1}, enlarged`}
                    width={photo.width}
                    height={photo.height}
                    unoptimized
                    className="h-auto max-h-[85dvh] w-auto max-w-full object-contain"
                  />
                </DialogContent>
              </Dialog>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy !== null}
                onClick={() => onRemove(photo.id)}
                aria-label={`Remove page ${index + 1}`}
              >
                {busy === photo.id ? (
                  <Loader2Icon className="animate-spin" aria-hidden />
                ) : (
                  <Trash2Icon aria-hidden />
                )}
                Remove
              </Button>
            </li>
          ))}
        </ol>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {photos.length === 0
          ? "No photos added."
          : `${photos.length} photo${photos.length === 1 ? "" : "s"} added.`}
      </p>
    </section>
  );
}
