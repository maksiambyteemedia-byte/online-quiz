"use client";

import { DownloadIcon, FileUpIcon, Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { useBlockStrayDrops, useFileDrop } from "@/hooks/use-file-drop";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { addFileQuestionsAction } from "@/features/exams/actions";
import { centsToMarks, marksToCents, sumCents } from "@/lib/domain/marks";
import type { ExamKind } from "@/lib/exams/exam-kind";
import { QUESTION_LIMITS } from "@/lib/questions/constants";
import {
  reviewErrors,
  reviewToInput,
  toReviewQuestion,
  withPicture,
  type QuestionFilePreview,
  type ReviewErrors,
  type ReviewQuestion,
} from "../file-review";
import { copyPictures } from "../file-pictures";
import { QuestionImageField } from "./question-image-field";

const TEMPLATE = "/templates/question-paper-template.docx";
const MAX_BYTES = 4 * 1024 * 1024;
const NO_ERRORS: ReviewErrors = {};

/**
 * A Word or PDF file → the questions found in it, all on one page → the teacher fixes what was
 * read wrongly → everything is added to the exam at once. Nothing is saved before that.
 */
export function QuestionFileImport({
  examId,
  examKind,
}: {
  examId: string;
  examKind: ExamKind | null;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<QuestionFilePreview | null>(null);
  const [questions, setQuestions] = useState<ReviewQuestion[]>([]);
  const [saving, startSaving] = useTransition();
  const [saved, setSaved] = useState(false);
  /** Counts the files read, so that pictures of an earlier file are not put into this one. */
  const fileCount = useRef(0);

  // The preview lives only on this page: ask before a reload or closed tab loses it.
  const unsaved = preview !== null && !saved;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  useEffect(() => {
    if (!preview) return;
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [preview]);

  const errors = useMemo(
    () => reviewErrors(questions, examKind, preview?.inExam ?? []),
    [questions, examKind, preview],
  );

  const change = useCallback(
    (key: string, patch: Partial<ReviewQuestion>) =>
      setQuestions((list) => list.map((q) => (q.key === key ? { ...q, ...patch } : q))),
    [],
  );
  const remove = useCallback(
    (key: string) => setQuestions((list) => list.filter((q) => q.key !== key)),
    [],
  );

  const read = async (file: File) => {
    setError(null);
    if (file.size > MAX_BYTES) {
      setError("The file is larger than 4 MB. Make its pictures smaller or split it.");
      return;
    }
    setReading(true);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch(`/api/exams/${encodeURIComponent(examId)}/question-file`, {
        method: "POST",
        body,
      });
      const json = (await response.json().catch(() => null)) as {
        preview?: QuestionFilePreview;
        error?: string;
      } | null;
      if (response.ok && json?.preview) {
        setFileName(file.name);
        const found = json.preview.questions.map(toReviewQuestion);
        setQuestions(found);
        setPreview(json.preview);
        const current = ++fileCount.current;
        const wanted = found.flatMap(({ key, picture }) => (picture ? [{ key, picture }] : []));
        if (wanted.length > 0)
          void copyPictures(file, wanted, (key, imageId) => {
            if (fileCount.current !== current) return;
            setQuestions((list) => list.map((q) => (q.key === key ? withPicture(q, imageId) : q)));
          });
      } else setError(json?.error ?? "The file could not be read. Please try again.");
    } catch {
      setError("The file could not be sent. Check your connection and try again.");
    }
    setReading(false);
  };

  useBlockStrayDrops();
  useFileDrop(inputRef, {
    disabled: reading,
    onFiles: (files) => {
      if (files.length === 1) void read(files[0]!);
      else setError("Drop one file at a time.");
    },
  });

  const save = () => {
    setError(null);
    if (errors.size > 0) {
      const first = listRef.current?.querySelector('[data-slot="field-error"]');
      first?.scrollIntoView({ block: "center" });
      first
        ?.closest('[data-slot="field"], fieldset')
        ?.querySelector<HTMLElement>("input, textarea, button")
        ?.focus({ preventScroll: true });
      return;
    }
    startSaving(async () => {
      try {
        const result = await addFileQuestionsAction(examId, questions.map(reviewToInput));
        if (!result.ok) return setError(result.error);
        setSaved(true);
        toast.success(result.message);
        router.push(`/teacher/exams/${examId}/edit`);
        router.refresh();
      } catch {
        setError("The questions could not be saved. Check your connection and try again.");
      }
    });
  };

  const picker = (
    <input
      ref={inputRef}
      type="file"
      accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      className="sr-only"
      tabIndex={-1}
      aria-label="Question file"
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void read(file);
      }}
    />
  );

  if (!preview) {
    return (
      <Card data-drop-area>
        <CardContent className="flex flex-col gap-5">
          {picker}
          <div className="flex flex-col items-start gap-2">
            <h2 className="font-semibold">1. Write your questions in the Word template</h2>
            <p className="text-sm text-muted-foreground">
              It shows where the marks, the correct answer and the model answer go.
            </p>
            <Button asChild variant="outline">
              <a href={TEMPLATE} download>
                <DownloadIcon aria-hidden /> Download Word template
              </a>
            </Button>
          </div>
          <div className="flex flex-col items-start gap-2">
            <h2 className="font-semibold">2. Upload the file</h2>
            <p className="text-sm text-muted-foreground">
              Word (.docx) or PDF, up to 4 MB, with its pictures and graphs. For Bangla use Word.
              You check everything before it is saved.
              <span className="max-sm:hidden"> You can also drop the file here.</span>
            </p>
            <Button type="button" disabled={reading} onClick={() => inputRef.current?.click()}>
              {reading ? (
                <Loader2Icon className="animate-spin" aria-hidden />
              ) : (
                <FileUpIcon aria-hidden />
              )}
              {reading ? "Reading the file…" : "Choose file"}
            </Button>
          </div>
          {error ? <FormAlert variant="error">{error}</FormAlert> : null}
        </CardContent>
      </Card>
    );
  }

  const count = questions.length;
  const copying = questions.some((q) => q.picture);
  const total = centsToMarks(
    sumCents(questions.map((q) => (errors.get(q.key)?.marks ? 0 : marksToCents(q.marks)))),
  );
  const notes = [
    ...preview.warnings,
    ...(preview.writtenLeftOut > 0
      ? [
          `${preview.writtenLeftOut} written ${preview.writtenLeftOut === 1 ? "question was" : "questions were"} left out, because this exam is MCQ only.`,
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      {picker}
      <div>
        <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold outline-none">
          Check the questions
        </h2>
        <p className="text-sm break-words text-muted-foreground">
          {fileName}: compare with your file and fix what was read wrongly.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-2"
          disabled={saving || saved || reading}
          onClick={() => inputRef.current?.click()}
        >
          {reading ? "Reading the file…" : "Upload another file instead"}
        </Button>
      </div>
      {notes.length > 0 ? (
        <FormAlert variant="info">
          {notes.map((note) => (
            <span key={note} className="block">
              {note}
            </span>
          ))}
        </FormAlert>
      ) : null}
      {preview.leftOut.length > 0 ? (
        <details className="rounded-lg border bg-card px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">
            Text that was not read as a question ({preview.leftOut.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-1 break-words text-muted-foreground">
            {preview.leftOut.map((text, i) => (
              <li key={i}>{text}</li>
            ))}
          </ul>
        </details>
      ) : null}

      <div ref={listRef} className="flex flex-col gap-4">
        {questions.map((q) => (
          <QuestionCard
            key={q.key}
            question={q}
            errors={errors.get(q.key) ?? NO_ERRORS}
            onChange={change}
            onRemove={remove}
          />
        ))}
      </div>

      <div className="sticky bottom-0 z-10 flex flex-col gap-3 rounded-t-xl border bg-card px-4 py-3 shadow-lg">
        {error ? <FormAlert variant="error">{error}</FormAlert> : null}
        <div className="flex items-center justify-between gap-3">
          <p role="status" className="text-sm">
            {copying ? (
              "Copying the pictures…"
            ) : errors.size > 0 ? (
              <span className="font-medium text-destructive">
                {errors.size} of {count} {count === 1 ? "question needs" : "questions need"} fixing.
              </span>
            ) : count > 0 ? (
              `${count} ${count === 1 ? "question" : "questions"} ready, ${total} ${total === "1" ? "mark" : "marks"}.`
            ) : (
              "No questions left. Upload a file."
            )}
          </p>
          <div className="flex shrink-0 flex-col">
            <Button
              type="button"
              disabled={saving || saved || reading || copying || count === 0}
              onClick={save}
            >
              {saving ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
              {errors.size > 0 ? "Show what to fix" : "Add all to exam"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

const QuestionCard = memo(function QuestionCard({
  question: q,
  errors,
  onChange,
  onRemove,
}: {
  question: ReviewQuestion;
  errors: ReviewErrors;
  onChange: (key: string, patch: Partial<ReviewQuestion>) => void;
  onRemove: (key: string) => void;
}) {
  const id = (name: string) => `${q.key}-${name}`;
  const set = (patch: Partial<ReviewQuestion>) => onChange(q.key, patch);
  const setOption = (key: string, patch: Partial<ReviewQuestion["options"][number]>) =>
    set({ options: q.options.map((o) => (o.key === key ? { ...o, ...patch } : o)) });
  const invalid = (name: string) => (errors[name] ? true : undefined);
  const message = (name: string) => (errors[name] ? <FieldError>{errors[name]}</FieldError> : null);

  return (
    <Card data-drop-area role="group" aria-label={`Question ${q.number}`}>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>
          <h3>
            Question {q.number}{" "}
            <span className="text-sm font-normal text-muted-foreground">
              {q.written ? "Written" : "MCQ"}
            </span>
          </h3>
        </CardTitle>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onRemove(q.key)}
          aria-label={`Remove question ${q.number}`}
        >
          <Trash2Icon aria-hidden /> Remove
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {q.notes.map((note) => (
          <p key={note} className="text-sm break-words text-muted-foreground">
            In the file: {note}
          </p>
        ))}
        <Field data-invalid={invalid("stem")}>
          <FieldLabel htmlFor={id("stem")}>Question text</FieldLabel>
          <Textarea
            id={id("stem")}
            rows={2}
            value={q.stem}
            aria-invalid={invalid("stem")}
            onChange={(e) => set({ stem: e.target.value })}
          />
          {message("stem")}
        </Field>

        {q.written ? (
          <Field data-invalid={invalid("explanation")}>
            <FieldLabel htmlFor={id("answer")}>Model answer</FieldLabel>
            <Textarea
              id={id("answer")}
              rows={3}
              value={q.modelAnswer}
              aria-invalid={invalid("explanation")}
              onChange={(e) => set({ modelAnswer: e.target.value })}
            />
            {message("explanation")}
          </Field>
        ) : (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">Options (tick the correct one)</legend>
            {q.options.map((o, i) => {
              const letter = String.fromCharCode(65 + i);
              return (
                <div key={o.key} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      checked={o.isCorrect}
                      onCheckedChange={(on) => setOption(o.key, { isCorrect: on === true })}
                      aria-label={`Option ${letter} is correct`}
                    />
                    <span className="w-4 text-sm text-muted-foreground" aria-hidden>
                      {letter}
                    </span>
                    <Input
                      value={o.text}
                      aria-label={`Option ${letter}`}
                      aria-invalid={invalid(`options.${i}.text`)}
                      className={o.isCorrect ? "border-primary" : undefined}
                      onChange={(e) => setOption(o.key, { text: e.target.value })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => set({ options: q.options.filter((x) => x.key !== o.key) })}
                      aria-label={`Remove option ${letter}`}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                  {message(`options.${i}.text`)}
                </div>
              );
            })}
            {message("options")}
            {q.options.length < QUESTION_LIMITS.optionMax ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() =>
                  set({
                    options: [
                      ...q.options,
                      { key: crypto.randomUUID(), text: "", isCorrect: false },
                    ],
                  })
                }
              >
                <PlusIcon aria-hidden /> Add option
              </Button>
            ) : null}
          </fieldset>
        )}

        <Field data-invalid={invalid("marks")} className="max-w-32">
          <FieldLabel htmlFor={id("marks")}>Marks</FieldLabel>
          <Input
            id={id("marks")}
            inputMode="decimal"
            value={q.marks}
            aria-invalid={invalid("marks")}
            onChange={(e) => set({ marks: e.target.value })}
          />
          {message("marks")}
        </Field>

        <details open={q.imageId !== "" || q.picture !== null || undefined}>
          <summary className="cursor-pointer text-sm font-medium">Picture (optional)</summary>
          <div className="mt-3">
            {q.picture ? (
              <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2Icon className="size-4 animate-spin" aria-hidden /> Copying the picture from
                the file…
              </p>
            ) : null}
            <QuestionImageField
              imageId={q.imageId}
              onImageChange={(imageId) => set({ imageId })}
              altRegistration={{
                value: q.imageAlt,
                onChange: (e) => set({ imageAlt: e.target.value }),
              }}
              altError={errors.imageAlt}
            />
          </div>
        </details>
      </CardContent>
    </Card>
  );
});
