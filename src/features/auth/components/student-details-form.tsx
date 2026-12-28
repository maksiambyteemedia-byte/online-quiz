"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormAlert } from "@/components/forms/form-alert";
import { applyFieldErrors } from "@/components/forms/server-errors";
import { SubmitButton } from "@/components/forms/submit-button";
import { TextField } from "@/components/forms/text-field";
import { FieldGroup } from "@/components/ui/field";
import { DepartmentSelect } from "@/features/departments/components/department-select";
import type { DepartmentOption } from "@/features/departments/queries";
import type { ActionResult } from "@/lib/server/action-result";
import { studentDetailsSchema, type StudentDetailsInput } from "@/lib/validation/auth";

/** Student ID and department: given once by an existing student, corrected by an administrator. */
export function StudentDetailsForm({
  departments,
  initial,
  save,
  next,
}: {
  departments: DepartmentOption[];
  initial: StudentDetailsInput;
  save: (values: StudentDetailsInput) => Promise<ActionResult>;
  /** Where to go afterwards; the same page is refreshed without it. */
  next?: "/student";
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<StudentDetailsInput>({
    resolver: zodResolver(studentDetailsSchema),
    defaultValues: initial,
  });
  const { errors } = form.formState;
  const onSubmit = form.handleSubmit((values) => {
    setServerError(null);
    startTransition(async () => {
      const result = await save(values);
      if (!result.ok) {
        setServerError(result.error);
        applyFieldErrors(result, form.setError);
        return;
      }
      toast.success(result.message ?? "Saved.");
      if (next) router.replace(next);
      router.refresh();
    });
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {serverError ? <FormAlert variant="error">{serverError}</FormAlert> : null}
      <FieldGroup>
        <TextField
          id="studentNo"
          label="Student ID"
          inputMode="numeric"
          autoComplete="off"
          description="16 digits, with the 0 at the start."
          registration={form.register("studentNo")}
          error={errors.studentNo?.message}
        />
        <DepartmentSelect
          departments={departments}
          registration={form.register("departmentId")}
          error={errors.departmentId?.message}
        />
      </FieldGroup>
      <div>
        <SubmitButton pending={pending} pendingLabel="Saving…">
          Save
        </SubmitButton>
      </div>
    </form>
  );
}
