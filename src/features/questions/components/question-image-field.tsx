"use client";

import { ImagePlusIcon, Loader2Icon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import Image from "next/image";
import { useId, useRef, useState, type ComponentProps } from "react";
import { useFileDrop } from "@/hooks/use-file-drop";
import { pickPictures } from "@/lib/images/dropped-files";
import { useFieldId } from "@/hooks/use-field-id";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldSet,
  FieldLegend,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { questionImageSrc } from "@/lib/images/question-image-view";
import { uploadQuestionImage } from "@/lib/images/upload-question-image";
import { QUESTION_LIMITS } from "@/lib/questions/constants";

/** Picture for a question: upload, preview, replace or remove, plus its required description. */
export function QuestionImageField({
  imageId,
  onImageChange,
  altRegistration,
  altError,
}: {
  imageId: string;
  onImageChange: (imageId: string) => void;
  altRegistration: ComponentProps<"input">;
  altError?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const fid = useFieldId();
  const fileInputId = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = () => inputRef.current?.click();

  const upload = async (file: File) => {
    setError(null);
    setUploading(true);
    const result = await uploadQuestionImage(file);
    if (result.ok) onImageChange(result.id);
    else setError(result.error);
    setUploading(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  // A picture dropped or pasted anywhere in the question belongs to it.
  useFileDrop(inputRef, {
    disabled: uploading,
    paste: true,
    onFiles: (files) => {
      inputRef.current?.closest("details")?.setAttribute("open", "");
      const picked = pickPictures(files, 1);
      if (picked.ok) void upload(picked.files[0]!);
      else setError(picked.error);
    },
  });

  return (
    <FieldSet>
      <FieldLegend variant="label">
        Picture <span className="font-normal text-muted-foreground">(optional)</span>
      </FieldLegend>
      <input
        ref={inputRef}
        id={fileInputId}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label="Choose a picture for the question"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
        }}
      />

      {imageId ? (
        <div className="flex flex-col gap-3">
          <Image
            src={questionImageSrc(imageId)}
            alt="Picture attached to this question"
            width={800}
            height={600}
            unoptimized
            loading="eager"
            className="h-auto max-h-64 w-auto max-w-full rounded-lg border bg-card object-contain"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={choose} disabled={uploading}>
              <RefreshCwIcon aria-hidden /> Replace picture
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onImageChange("")}
              disabled={uploading}
            >
              <Trash2Icon aria-hidden /> Remove picture
            </Button>
          </div>
          <Field data-invalid={altError ? true : undefined}>
            <FieldLabel htmlFor={fid("imageAlt")}>Describe the picture</FieldLabel>
            <Input
              id={fid("imageAlt")}
              maxLength={QUESTION_LIMITS.imageAltMax}
              aria-invalid={altError ? true : undefined}
              placeholder="e.g. Circuit with two resistors in series and a 12 V battery"
              {...altRegistration}
            />
            <FieldDescription>
              Read aloud to students who use a screen reader, so they get the same question.
            </FieldDescription>
            {altError ? <FieldError>{altError}</FieldError> : null}
          </Field>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed p-4">
          <Button type="button" variant="outline" onClick={choose} disabled={uploading}>
            <ImagePlusIcon aria-hidden /> Add a picture
          </Button>
          <p className="text-sm text-muted-foreground">
            A diagram, graph or photo shown under the question. JPG, PNG or WebP; phone photos are
            shrunk automatically.
            <span className="max-sm:hidden">
              {" "}
              You can also drop a picture on the question, or copy one and press Ctrl+V.
            </span>
          </p>
        </div>
      )}

      {uploading ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" aria-hidden /> Uploading the picture…
        </p>
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </FieldSet>
  );
}
