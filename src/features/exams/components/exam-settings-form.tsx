"use client";

import { LockIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  get,
  set,
  useForm,
  useWatch,
  type FieldErrors,
  type Path,
  type Resolver,
} from "react-hook-form";
import { toast } from "sonner";
import { useFieldId } from "@/hooks/use-field-id";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useIsClient } from "@/hooks/use-is-client";
import { localValueToIso, nextFullHour, toDateTimeLocalValue } from "@/lib/datetime-local";
import {
  EXAM_LIMITS,
  RESULTS_VISIBILITIES,
  RESULTS_VISIBILITY_LABEL,
  REVIEW_MODES,
  REVIEW_MODE_LABEL,
} from "@/lib/exams/constants";
import { EXAM_KIND_HINT, EXAM_KIND_LABEL, EXAM_KINDS, type ExamKind } from "@/lib/exams/exam-kind";
import { COURSE_ROLES, COURSE_ROLE_LABEL, type CourseRole } from "@/lib/domain/course-total";
import { LIMITED_EDITABLE_FIELDS, type SettingsLock } from "@/lib/exams/phase";
import { createExamSchema, examSettingsSchema } from "@/lib/validation/exam";
import { createExamAction, updateExamSettingsAction } from "../actions";
import type { NewExamChoices } from "../queries";

/** Settings as plain values; dates are ISO instants. */
export type SettingsValues = {
  kind: ExamKind | "";
  courseRole: CourseRole;
  title: string;
  instructions: string;
  durationMinutes: string;
  startsAt: string;
  endsAt: string;
  passMarks: string;
  negativeMarkPercent: string;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  requireFullscreen: boolean;
  closeOnLeave: boolean;
  failOnLeave: boolean;
  maxAttempts: string;
  resultsVisibility: (typeof RESULTS_VISIBILITIES)[number];
  reviewMode: (typeof REVIEW_MODES)[number];
};

/** Form state: like SettingsValues but dates in the browser's datetime-local format. */
type FormValues = SettingsValues & { groupId: string; subjectId: string };

const NO_CHOICES: NewExamChoices = { batches: [], courses: [] };

export function defaultSettings(now: Date): SettingsValues {
  return {
    kind: "",
    courseRole: "OTHER",
    title: "",
    instructions: "",
    durationMinutes: "60",
    // Open as soon as it is published, with a day to write the questions and take it.
    startsAt: now.toISOString(),
    endsAt: nextFullHour(now, 24).toISOString(),
    passMarks: "0",
    negativeMarkPercent: "0",
    shuffleQuestions: true,
    shuffleOptions: true,
    requireFullscreen: true,
    closeOnLeave: true,
    failOnLeave: false,
    maxAttempts: "1",
    resultsVisibility: "IMMEDIATE",
    reviewMode: "RESPONSES",
  };
}

type Props = {
  mode: "create" | "edit";
  examId?: string;
  initial?: SettingsValues;
  /** Create mode: the batches (with their courses) and courses to choose from. */
  choices?: NewExamChoices;
  lock?: SettingsLock;
  /** Published: the questions are frozen, so the exam type is only shown. */
  kindFixed?: boolean;
  /** Shown next to the pass mark, e.g. the current total of a draft. */
  totalMarksHint?: string;
  /** An older exam that may have shown the answer key to students after it closed. */
  answersShown?: boolean;
  /** Create mode: preselected when they are among the choices. */
  defaultGroupId?: string;
  defaultSubjectId?: string;
};

/** Fields kept under "More settings" so the first screen stays short. */
const ADVANCED_FIELDS = [
  "negativeMarkPercent",
  "maxAttempts",
  "shuffleQuestions",
  "shuffleOptions",
  "requireFullscreen",
  "closeOnLeave",
  "failOnLeave",
  "resultsVisibility",
  "reviewMode",
] as const;

/** The form needs the viewer's timezone, so it only renders in the browser. */
export function ExamSettingsForm(props: Props) {
  const isClient = useIsClient();
  if (!isClient) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading settings">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );
  }
  return <SettingsFormInner {...props} />;
}

function coursesOf(choices: NewExamChoices, groupId: string) {
  return choices.batches.find((b) => b.id === groupId)?.courses ?? choices.courses;
}

function toInput(v: FormValues, mode: Props["mode"]) {
  const { groupId, subjectId, ...rest } = v;
  const base = {
    ...rest,
    startsAt: localValueToIso(v.startsAt),
    endsAt: localValueToIso(v.endsAt),
  };
  return mode === "create" ? { ...base, groupId, subjectId } : base;
}

function SettingsFormInner({
  mode,
  examId,
  initial,
  choices = NO_CHOICES,
  lock = "none",
  kindFixed = false,
  totalMarksHint,
  defaultGroupId,
  defaultSubjectId,
  answersShown = false,
}: Props) {
  const router = useRouter();
  const fid = useFieldId();
  // The university makes the final result, so a final exam stays a choice only where it was saved.
  const roles = COURSE_ROLES.filter((r) => r !== "FINAL" || initial?.courseRole === "FINAL");
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);

  const startValues = useMemo<FormValues>(() => {
    const base = initial ?? defaultSettings(new Date());
    const groupId = choices.batches.find((b) => b.id === defaultGroupId)?.id ?? "";
    const courses = coursesOf(choices, groupId);
    return {
      ...base,
      groupId,
      subjectId: courses.find((s) => s.id === defaultSubjectId)?.id ?? courses[0]?.id ?? "",
      startsAt: toDateTimeLocalValue(new Date(base.startsAt)),
      endsAt: toDateTimeLocalValue(new Date(base.endsAt)),
    };
  }, [initial, choices, defaultGroupId, defaultSubjectId]);

  const isLocked = (field: keyof SettingsValues) =>
    lock === "all" ||
    (lock === "limited" && !(LIMITED_EDITABLE_FIELDS as readonly string[]).includes(field));

  // Locked fields are disabled (so not submitted); fill them back in from the stored values.
  const withLocked = (values: FormValues): FormValues => {
    if (lock === "none") return values;
    const merged = { ...values };
    for (const key of Object.keys(startValues) as (keyof FormValues)[]) {
      if (key !== "subjectId" && key !== "groupId" && isLocked(key))
        (merged as Record<string, unknown>)[key] = startValues[key];
    }
    return merged;
  };

  const resolver: Resolver<FormValues> = async (raw) => {
    const values = withLocked(raw);
    const schema = mode === "create" ? createExamSchema : examSettingsSchema;
    const result = schema.safeParse(toInput(values, mode));
    if (result.success) return { values, errors: {} };
    const errors: FieldErrors<FormValues> = {};
    for (const issue of result.error.issues) {
      const path = issue.path.join(".");
      if (!get(errors, path)) set(errors, path, { type: issue.code, message: issue.message });
    }
    return { values: {}, errors };
  };

  const form = useForm<FormValues>({ defaultValues: startValues, resolver });
  const { register, formState } = form;
  const { errors } = formState;
  const durationMinutes = useWatch({ control: form.control, name: "durationMinutes" });
  const groupId = useWatch({ control: form.control, name: "groupId" });
  const closeOnLeave = useWatch({ control: form.control, name: "closeOnLeave" });
  const courses = coursesOf(choices, groupId);
  const [moreOpen, setMoreOpen] = useState(false);
  const advancedError = ADVANCED_FIELDS.some((name) => errors[name]);

  const onSubmit = form.handleSubmit((values) => {
    setServerError(null);
    startTransition(async () => {
      const input = toInput(values, mode);
      const result =
        mode === "create"
          ? await createExamAction(input as Parameters<typeof createExamAction>[0])
          : await updateExamSettingsAction(examId!, input);
      if (!result.ok) {
        setServerError(result.error);
        for (const [path, messages] of Object.entries(result.fieldErrors ?? {})) {
          if (path !== "_form" && messages[0])
            form.setError(path as Path<FormValues>, { type: "server", message: messages[0] });
        }
        return;
      }
      toast.success(result.message ?? "Saved.");
      if (
        mode === "create" &&
        result.data &&
        typeof result.data === "object" &&
        "id" in result.data
      ) {
        router.push(`/teacher/exams/${String(result.data.id)}/edit`);
      } else {
        router.refresh();
      }
    });
  });

  const lockIcon = (field: keyof SettingsValues) =>
    isLocked(field) ? (
      <LockIcon className="ml-1 inline size-3.5 text-muted-foreground" aria-label="Locked" />
    ) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {lock === "limited" ? (
        <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
          <LockIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          Students have started this exam, so only what it counts as, the title, instructions, end
          time (extend only), attempts (increase only) and result settings can change.
        </p>
      ) : null}
      {answersShown ? (
        <FormAlert variant="error">
          This older exam has closed and students may have seen the correct answers. Extending the
          end time or adding attempts could let them retake it knowing those answers.
        </FormAlert>
      ) : null}
      {serverError ? <FormAlert variant="error">{serverError}</FormAlert> : null}

      <FieldGroup>
        {mode === "create" ? (
          <Field>
            <FieldLabel htmlFor={fid("groupId")}>Batch</FieldLabel>
            <NativeSelect
              id={fid("groupId")}
              className="w-full"
              {...register("groupId", {
                // Keep the course when the new batch has it too.
                onChange: (e: { target: { value: string } }) => {
                  const next = coursesOf(choices, e.target.value);
                  if (!next.some((c) => c.id === form.getValues("subjectId")))
                    form.setValue("subjectId", next[0]?.id ?? "");
                },
              })}
            >
              <NativeSelectOption value="">No batch: invite students later</NativeSelectOption>
              {choices.batches.map((b) => (
                <NativeSelectOption key={b.id} value={b.id}>
                  {b.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldDescription>
              {groupId
                ? "All students of this batch are invited and notified when you publish."
                : "Choose a batch to invite all its students when you publish."}
            </FieldDescription>
          </Field>
        ) : null}
        {mode === "create" ? (
          <Field data-invalid={errors.subjectId ? true : undefined}>
            <FieldLabel htmlFor={fid("subjectId")}>Course</FieldLabel>
            <NativeSelect
              // The options change with the batch: remount so the kept value is shown.
              key={groupId}
              id={fid("subjectId")}
              className="w-full"
              {...register("subjectId")}
            >
              {courses.map((s) => (
                <NativeSelectOption key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldDescription>
              The course this exam belongs to. It cannot change later.
            </FieldDescription>
            {errors.subjectId?.message ? <FieldError>{errors.subjectId.message}</FieldError> : null}
          </Field>
        ) : null}

        {kindFixed ? (
          startValues.kind ? (
            <p className="text-sm">
              <span className="font-medium">Exam type:</span> {EXAM_KIND_LABEL[startValues.kind]}
            </p>
          ) : null
        ) : (
          <FieldSet>
            <FieldLegend variant="label">Exam type</FieldLegend>
            <div className="grid gap-2 sm:grid-cols-2">
              {EXAM_KINDS.map((kind) => (
                <label
                  key={kind}
                  className="flex cursor-pointer gap-3 rounded-lg border p-3 has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
                >
                  <input
                    type="radio"
                    value={kind}
                    className="mt-0.5 size-4 accent-primary"
                    {...register("kind")}
                  />
                  <span>
                    <span className="block text-sm font-medium">{EXAM_KIND_LABEL[kind]}</span>
                    <span className="block text-xs text-muted-foreground">
                      {EXAM_KIND_HINT[kind]}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {errors.kind?.message ? <FieldError>{errors.kind.message}</FieldError> : null}
          </FieldSet>
        )}

        <Field>
          <FieldLabel htmlFor={fid("courseRole")}>Counts as{lockIcon("courseRole")}</FieldLabel>
          <NativeSelect
            id={fid("courseRole")}
            className="w-full"
            disabled={isLocked("courseRole")}
            {...register("courseRole")}
          >
            {roles.map((role) => (
              <NativeSelectOption key={role} value={role}>
                {COURSE_ROLE_LABEL[role]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldDescription>
            The two class tests give the class test average. You can change this later.
          </FieldDescription>
        </Field>

        <Field data-invalid={errors.title ? true : undefined}>
          <FieldLabel htmlFor={fid("title")}>Title{lockIcon("title")}</FieldLabel>
          <Input
            id={fid("title")}
            maxLength={EXAM_LIMITS.titleMax}
            disabled={isLocked("title")}
            aria-invalid={errors.title ? true : undefined}
            placeholder="e.g. Quiz 2 — Normalisation"
            {...register("title")}
          />
          {errors.title?.message ? <FieldError>{errors.title.message}</FieldError> : null}
        </Field>

        <Field>
          <FieldLabel htmlFor={fid("instructions")}>
            Instructions for students (optional){lockIcon("instructions")}
          </FieldLabel>
          <Textarea
            id={fid("instructions")}
            rows={3}
            maxLength={EXAM_LIMITS.instructionsMax}
            disabled={isLocked("instructions")}
            {...register("instructions")}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field data-invalid={errors.startsAt ? true : undefined}>
            <FieldLabel htmlFor={fid("startsAt")}>Opens{lockIcon("startsAt")}</FieldLabel>
            <Input
              id={fid("startsAt")}
              type="datetime-local"
              disabled={isLocked("startsAt")}
              {...register("startsAt")}
            />
            {errors.startsAt?.message ? <FieldError>{errors.startsAt.message}</FieldError> : null}
          </Field>
          <Field data-invalid={errors.endsAt ? true : undefined}>
            <FieldLabel htmlFor={fid("endsAt")}>Closes{lockIcon("endsAt")}</FieldLabel>
            <Input
              id={fid("endsAt")}
              type="datetime-local"
              disabled={isLocked("endsAt")}
              {...register("endsAt")}
            />
            {errors.endsAt?.message ? <FieldError>{errors.endsAt.message}</FieldError> : null}
          </Field>
          <Field data-invalid={errors.durationMinutes ? true : undefined}>
            <FieldLabel htmlFor={fid("durationMinutes")}>
              Duration (minutes){lockIcon("durationMinutes")}
            </FieldLabel>
            <Input
              id={fid("durationMinutes")}
              inputMode="numeric"
              disabled={isLocked("durationMinutes")}
              {...register("durationMinutes")}
            />
            {errors.durationMinutes?.message ? (
              <FieldError>{errors.durationMinutes.message}</FieldError>
            ) : null}
          </Field>
        </div>
        <FieldDescription className="-mt-3">
          Times are in your timezone. A student who starts late gets whatever is left of the window,
          at most {durationMinutes || "…"} minutes.
        </FieldDescription>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field data-invalid={errors.passMarks ? true : undefined}>
            <FieldLabel htmlFor={fid("passMarks")}>Pass mark{lockIcon("passMarks")}</FieldLabel>
            <Input
              id={fid("passMarks")}
              inputMode="decimal"
              disabled={isLocked("passMarks")}
              {...register("passMarks")}
            />
            {totalMarksHint ? (
              <FieldDescription>Out of {totalMarksHint} marks.</FieldDescription>
            ) : null}
            {errors.passMarks?.message ? <FieldError>{errors.passMarks.message}</FieldError> : null}
          </Field>
        </div>

        <details
          open={moreOpen || advancedError}
          onToggle={(event) => setMoreOpen(event.currentTarget.open)}
          className="group rounded-lg border px-4 py-3"
        >
          <summary className="cursor-pointer text-sm font-medium select-none">
            More settings (optional)
            <span className="ml-2 font-normal text-muted-foreground">
              shuffling, negative marks, attempts, when students see results
            </span>
          </summary>
          <div className="mt-4 flex flex-col gap-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={errors.negativeMarkPercent ? true : undefined}>
                <FieldLabel htmlFor={fid("negativeMarkPercent")}>
                  Negative marking (%){lockIcon("negativeMarkPercent")}
                </FieldLabel>
                <Input
                  id={fid("negativeMarkPercent")}
                  inputMode="decimal"
                  disabled={isLocked("negativeMarkPercent")}
                  {...register("negativeMarkPercent")}
                />
                <FieldDescription>
                  Deducted from a question&apos;s marks for a wrong answer. 0 = off.
                </FieldDescription>
                {errors.negativeMarkPercent?.message ? (
                  <FieldError>{errors.negativeMarkPercent.message}</FieldError>
                ) : null}
              </Field>
              <Field data-invalid={errors.maxAttempts ? true : undefined}>
                <FieldLabel htmlFor={fid("maxAttempts")}>
                  Attempts allowed{lockIcon("maxAttempts")}
                </FieldLabel>
                <Input
                  id={fid("maxAttempts")}
                  inputMode="numeric"
                  disabled={isLocked("maxAttempts")}
                  {...register("maxAttempts")}
                />
                {errors.maxAttempts?.message ? (
                  <FieldError>{errors.maxAttempts.message}</FieldError>
                ) : null}
              </Field>
            </div>

            <FieldSet>
              <FieldLegend variant="label">Delivery and security</FieldLegend>
              <div className="flex flex-col gap-2 text-sm">
                {(
                  [
                    ["shuffleQuestions", "Shuffle question order for each student"],
                    ["shuffleOptions", "Shuffle answer options for each student"],
                    ["requireFullscreen", "Exam runs in fullscreen (where the device can)"],
                    [
                      "closeOnLeave",
                      "Leaving the exam: a warning the first time, the second time it is submitted and closed",
                    ],
                  ] as const
                ).map(([name, label]) => (
                  <label key={name} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      disabled={isLocked(name)}
                      {...register(name)}
                    />
                    {label}
                    {lockIcon(name)}
                  </label>
                ))}
                {closeOnLeave ? (
                  <label className="ml-6 flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-primary"
                      disabled={isLocked("failOnLeave")}
                      {...register("failOnLeave")}
                    />
                    Fail a student whose exam is closed for leaving (the marks still show)
                    {lockIcon("failOnLeave")}
                  </label>
                ) : null}
              </div>
            </FieldSet>

            <div className="grid gap-4 md:grid-cols-2">
              <FieldSet>
                <FieldLegend variant="label">Students see their result…</FieldLegend>
                <div className="flex flex-col gap-2 text-sm">
                  {RESULTS_VISIBILITIES.map((v) => (
                    <label key={v} className="flex items-center gap-2">
                      <input
                        type="radio"
                        value={v}
                        className="size-4 accent-primary"
                        disabled={isLocked("resultsVisibility")}
                        {...register("resultsVisibility")}
                      />
                      {RESULTS_VISIBILITY_LABEL[v]}
                    </label>
                  ))}
                </div>
              </FieldSet>
              <FieldSet>
                <FieldLegend variant="label">…and can review</FieldLegend>
                <p className="mb-2 text-sm text-muted-foreground">
                  Students never see the correct answers or model answers.
                </p>
                <div className="flex flex-col gap-2 text-sm">
                  {REVIEW_MODES.map((v) => (
                    <label key={v} className="flex items-center gap-2">
                      <input
                        type="radio"
                        value={v}
                        className="size-4 accent-primary"
                        disabled={isLocked("reviewMode")}
                        {...register("reviewMode")}
                      />
                      {REVIEW_MODE_LABEL[v]}
                    </label>
                  ))}
                </div>
              </FieldSet>
            </div>
          </div>
        </details>
      </FieldGroup>

      {lock !== "all" ? (
        <SubmitButton pending={pending} pendingLabel="Saving…" className="self-start">
          {mode === "create" ? "Next: add questions" : "Save settings"}
        </SubmitButton>
      ) : null}
    </form>
  );
}
