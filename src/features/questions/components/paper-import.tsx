"use client";

import { CameraIcon, Loader2Icon, SparklesIcon, XIcon } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MAX_PAPER_PHOTOS, type PaperDraft } from "@/lib/domain/question-paper";
import type { ExamKind } from "@/lib/exams/exam-kind";
import { questionImageSrc } from "@/lib/images/question-image-view";
import { uploadQuestionImage } from "@/lib/images/upload-question-image";
import { draftFromPaper } from "../draft";
import { QuestionForm } from "./question-form";

type Busy = "upload" | "read" | null;

/**
 * Photos of a question paper → drafts from the AI → the teacher checks them one by one in the
 * normal question form. Only "Add to exam" saves anything.
 */
export function PaperImport({ examId, examKind }: { examId: string; examKind: ExamKind | null }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<PaperDraft | null>(null);
  const [index, setIndex] = useState(0);
  const [added, setAdded] = useState(0);

  const total = draft?.questions.length ?? 0;
  const current = draft?.questions[index];
  const unfinished = busy === "read" || current !== undefined;

  // Drafts live only on this page: ask before a reload or closed tab loses them.
  useEffect(() => {
    if (!unfinished) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unfinished]);

  // Each next question starts at the top, also for screen readers.
  useEffect(() => {
    if (!draft) return;
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [draft, index]);

  const addPhotos = async (files: File[]) => {
    setError(null);
    setBusy("upload");
    const room = MAX_PAPER_PHOTOS - photos.length;
    let problem = files.length > room ? `Use at most ${MAX_PAPER_PHOTOS} photos.` : null;
    for (const file of files.slice(0, room)) {
      const result = await uploadQuestionImage(file);
      if (!result.ok) {
        problem = result.error;
        break;
      }
      setPhotos((list) => [...list, result.id]);
    }
    setError(problem);
    setBusy(null);
  };

  const read = async () => {
    setError(null);
    setBusy("read");
    try {
      const response = await fetch(`/api/exams/${encodeURIComponent(examId)}/paper-draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageIds: photos }),
      });
      const json = (await response.json().catch(() => null)) as {
        draft?: PaperDraft;
        error?: string;
      } | null;
      if (response.ok && json?.draft) setDraft(json.draft);
      else setError(json?.error ?? "The paper could not be read. Please try again.");
    } catch {
      setError("The paper could not be read. Check your connection and try again.");
    }
    setBusy(null);
  };

  const next = () => setIndex((i) => i + 1);
  const finish = () => {
    router.push(`/teacher/exams/${examId}/edit`);
    router.refresh();
  };

  if (draft && !current) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-4">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
            All questions checked
          </h2>
          <p>
            {added} of {total} added to the exam.
          </p>
          <Button onClick={finish}>Back to the exam</Button>
        </CardContent>
      </Card>
    );
  }

  if (draft && current) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
            Question {index + 1} of {total}
          </h2>
          <span role="status" className="text-sm text-muted-foreground">
            {added} added
          </span>
        </div>
        {draft.leftOut > 0 && index === 0 ? (
          <FormAlert variant="info">
            {draft.leftOut} written {draft.leftOut === 1 ? "question was" : "questions were"} left
            out, because this exam is MCQ only.
          </FormAlert>
        ) : null}
        <FormAlert variant="info">
          <span className="block font-medium">Check with your paper before you add it.</span>
          {current.notes.map((note) => (
            <span key={note} className="block break-words">
              {note}
            </span>
          ))}
        </FormAlert>
        <details className="rounded-lg border px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">Show the paper</summary>
          <div className="mt-3 flex flex-col gap-3">
            {photos.map((id, i) => (
              <PaperPhoto key={id} id={id} page={i + 1} className="h-auto w-full" />
            ))}
          </div>
        </details>
        <QuestionForm
          key={index}
          mode="create"
          initial={draftFromPaper(current)}
          banks={[]}
          subjects={[]}
          examId={examId}
          examKind={examKind}
          review={{
            onSaved: () => {
              setAdded((n) => n + 1);
              next();
            },
            onSkip: next,
          }}
        />
      </div>
    );
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Take a photo of each page, straight and in good light. The AI copies the questions, then
          you check them one by one. The photos are sent to Anthropic (Claude).
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-label="Photos of the question paper"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = "";
            if (files.length > 0) void addPhotos(files);
          }}
        />
        {photos.length > 0 ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map((id, i) => (
              <li key={id} className="relative">
                <PaperPhoto
                  id={id}
                  page={i + 1}
                  className="aspect-[3/4] w-full object-cover object-top"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className="absolute top-1.5 right-1.5"
                  disabled={busy !== null}
                  onClick={() => setPhotos((list) => list.filter((p) => p !== id))}
                  aria-label={`Remove page ${i + 1}`}
                >
                  <XIcon />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        {error ? <FormAlert variant="error">{error}</FormAlert> : null}
        {busy ? (
          <p role="status" className="flex items-center gap-2 text-sm">
            <Loader2Icon className="size-4 shrink-0 animate-spin" aria-hidden />
            {busy === "upload"
              ? "Uploading…"
              : "Reading the paper. This can take 1 to 3 minutes. Keep this page open."}
          </p>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant={photos.length > 0 ? "outline" : "default"}
            disabled={busy !== null || photos.length >= MAX_PAPER_PHOTOS}
            onClick={() => inputRef.current?.click()}
          >
            <CameraIcon aria-hidden /> {photos.length > 0 ? "Add another page" : "Add photos"}
          </Button>
          {photos.length > 0 ? (
            <Button type="button" disabled={busy !== null} onClick={() => void read()}>
              <SparklesIcon aria-hidden /> Read questions
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function PaperPhoto({ id, page, className }: { id: string; page: number; className: string }) {
  return (
    <Image
      src={questionImageSrc(id)}
      alt={`Page ${page} of the question paper`}
      width={900}
      height={1200}
      unoptimized
      className={`rounded-lg border bg-card ${className}`}
    />
  );
}
