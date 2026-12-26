"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { useFieldId } from "@/hooks/use-field-id";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormAlert } from "@/components/forms/form-alert";
import { applyFieldErrors } from "@/components/forms/server-errors";
import { SubmitButton } from "@/components/forms/submit-button";
import { TextField } from "@/components/forms/text-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldGroup } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { groupInputSchema, type GroupInput } from "@/lib/validation/group";
import { createGroupAction, deleteGroupAction, updateGroupAction } from "../actions";

export function GroupForm({
  basePath = "/teacher/groups",
  groupId,
  initial,
  subjects,
  createdPath = "",
  keptCourses = [],
}: {
  groupId?: string;
  initial?: GroupInput;
  /** Where the batch pages live: /teacher/groups or /admin/groups. */
  basePath?: string;
  /** Page to open after creating a batch, below its own page (e.g. "/manage"). */
  createdPath?: string;
  /** Courses this user may tick. */
  subjects: { id: string; code: string; name: string }[];
  /** Courses the batch also has but this user cannot change (archived, or not theirs). */
  keptCourses?: { id: string; code: string }[];
}) {
  const router = useRouter();
  const fid = useFieldId();
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm({
    resolver: zodResolver(groupInputSchema),
    defaultValues: initial ?? {
      name: "",
      code: "",
      description: "",
      subjectIds: subjects.length === 1 ? [subjects[0]!.id] : [],
    },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setServerError(null);
    startTransition(async () => {
      const result = groupId
        ? await updateGroupAction(groupId, values)
        : await createGroupAction(values);
      if (!result.ok) {
        setServerError(result.error);
        applyFieldErrors(result, form.setError);
        return;
      }
      toast.success(result.message ?? "Saved.");
      if (!groupId && result.data && typeof result.data === "object" && "id" in result.data) {
        router.push(`${basePath}/${String(result.data.id)}${createdPath}`);
      } else {
        router.refresh();
      }
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {serverError ? <FormAlert variant="error">{serverError}</FormAlert> : null}
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <TextField
            id="name"
            label="Batch name"
            placeholder="e.g. CSE 3rd Year — Section B"
            registration={form.register("name")}
            error={errors.name?.message}
          />
          <TextField
            id="code"
            label="Code"
            placeholder="CSE-3B"
            registration={form.register("code")}
            error={errors.code?.message}
          />
        </div>
        <Controller
          control={form.control}
          name="subjectIds"
          render={({ field }) => (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Courses of this batch</legend>
              {subjects.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No courses to choose from. An administrator can add courses to this batch.
                </p>
              ) : (
                <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto rounded-lg border p-2">
                  {subjects.map((s) => (
                    <li key={s.id}>
                      <Label
                        htmlFor={fid(`course-${s.id}`)}
                        className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 font-normal hover:bg-muted/50"
                      >
                        <Checkbox
                          id={fid(`course-${s.id}`)}
                          checked={field.value.includes(s.id)}
                          onCheckedChange={(checked) =>
                            field.onChange(
                              checked === true
                                ? [...field.value, s.id]
                                : field.value.filter((id) => id !== s.id),
                            )
                          }
                        />
                        {s.code} — {s.name}
                      </Label>
                    </li>
                  ))}
                </ul>
              )}
              {keptCourses.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Also in this batch: {keptCourses.map((c) => c.code).join(", ")}
                </p>
              ) : null}
              {errors.subjectIds?.message ? (
                <p role="alert" className="text-sm text-destructive">
                  {errors.subjectIds.message}
                </p>
              ) : null}
            </fieldset>
          )}
        />
        <TextField
          id="description"
          label="Description (optional)"
          registration={form.register("description")}
          error={errors.description?.message}
        />
      </FieldGroup>
      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending} pendingLabel="Saving…">
          {groupId ? "Save batch" : "Create batch"}
        </SubmitButton>
        {groupId ? (
          <Button
            type="button"
            variant="ghost"
            className="ml-auto text-destructive"
            onClick={() => setConfirmDelete(true)}
          >
            Delete batch
          </Button>
        ) : null}
      </div>
      {groupId ? (
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title="Delete this batch?"
          description="Students keep their accounts; only the batch and its member list are removed. Batches invited to exams cannot be deleted."
          confirmLabel="Delete batch"
          destructive
          onConfirm={async () => {
            const result = await deleteGroupAction(groupId);
            if (!result.ok) {
              toast.error(result.error);
              return;
            }
            toast.success(result.message ?? "Deleted.");
            router.push(basePath);
            router.refresh();
          }}
        />
      ) : null}
    </form>
  );
}
