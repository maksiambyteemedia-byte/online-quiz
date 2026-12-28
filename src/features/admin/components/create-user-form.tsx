"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { FormAlert } from "@/components/forms/form-alert";
import { applyFieldErrors } from "@/components/forms/server-errors";
import { SubmitButton } from "@/components/forms/submit-button";
import { TextField } from "@/components/forms/text-field";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { DepartmentSelect } from "@/features/departments/components/department-select";
import type { DepartmentOption } from "@/features/departments/queries";
import { ROLE_LABEL } from "@/lib/rbac/permissions";
import { createUserSchema } from "@/lib/validation/admin";
import { createUserAction } from "../actions";

export function CreateUserForm({ departments }: { departments: DepartmentOption[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm({
    resolver: zodResolver(createUserSchema),
    defaultValues: { name: "", email: "", role: "TEACHER", studentNo: "", departmentId: "" },
  });
  const { errors } = form.formState;
  const role = useWatch({ control: form.control, name: "role" });

  const onSubmit = form.handleSubmit((values) => {
    setServerError(null);
    startTransition(async () => {
      const result = await createUserAction(values);
      if (!result.ok) {
        setServerError(result.error);
        applyFieldErrors(result, form.setError);
        return;
      }
      toast.success(result.message ?? "Account created.");
      router.push(`/admin/users/${result.data.id}`);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {serverError ? <FormAlert variant="error">{serverError}</FormAlert> : null}
      <FieldGroup>
        <TextField
          id="name"
          label="Full name"
          autoComplete="off"
          registration={form.register("name")}
          error={errors.name?.message}
        />
        <TextField
          id="email"
          label="Email"
          type="email"
          autoComplete="off"
          registration={form.register("email")}
          error={errors.email?.message}
        />
        <Field>
          <FieldLabel htmlFor="role">Role</FieldLabel>
          <NativeSelect id="role" className="w-full" {...form.register("role")}>
            {(["TEACHER", "STUDENT", "ADMIN"] as const).map((role) => (
              <NativeSelectOption key={role} value={role}>
                {ROLE_LABEL[role]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldDescription>
            The person gets an email with a link to choose their own password (valid for 7 days).
            Using it also confirms their email address.
          </FieldDescription>
        </Field>
        {role === "STUDENT" ? (
          <>
            <TextField
              id="studentNo"
              label="Student ID"
              inputMode="numeric"
              autoComplete="off"
              description="16 digits. The student signs in with it."
              registration={form.register("studentNo")}
              error={errors.studentNo?.message}
            />
            <DepartmentSelect
              departments={departments}
              registration={form.register("departmentId")}
              error={errors.departmentId?.message}
            />
          </>
        ) : null}
      </FieldGroup>
      <div>
        <SubmitButton pending={pending} pendingLabel="Creating…">
          Create and send invitation
        </SubmitButton>
      </div>
    </form>
  );
}
