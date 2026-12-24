"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { FormAlert } from "@/components/forms/form-alert";
import { applyFieldErrors } from "@/components/forms/server-errors";
import { SubmitButton } from "@/components/forms/submit-button";
import { PasswordField, TextField } from "@/components/forms/text-field";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useFieldId } from "@/hooks/use-field-id";
import { studentLoginSchema } from "@/lib/validation/auth";
import { loginAction } from "../actions";
import type { SignupBatch } from "./register-form";

export function StudentLoginForm({
  callbackUrl,
  notice,
  batches,
}: {
  callbackUrl?: string;
  notice?: string;
  batches: SignupBatch[];
}) {
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const batchFieldId = useFieldId()("batchId");
  const form = useForm({
    resolver: zodResolver(studentLoginSchema),
    defaultValues: { name: "", email: "", batchId: "", password: "", callbackUrl },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setServerError(null);
    startTransition(async () => {
      const result = await loginAction(values);
      // On success the action redirects, so only failures come back here.
      if (result && !result.ok) {
        setServerError(result.error);
        applyFieldErrors(result, form.setError);
        form.resetField("password");
      }
    });
  });

  return (
    <div className="flex flex-col gap-6">
      {notice && !serverError ? <FormAlert variant="success">{notice}</FormAlert> : null}
      {serverError ? <FormAlert variant="error">{serverError}</FormAlert> : null}

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
        <FieldGroup>
          <TextField
            id="name"
            label="Full name"
            autoComplete="name"
            registration={form.register("name")}
            error={errors.name?.message}
          />
          <TextField
            id="email"
            label="Email"
            type="email"
            autoComplete="email"
            inputMode="email"
            registration={form.register("email")}
            error={errors.email?.message}
          />
          <Field data-invalid={errors.batchId ? true : undefined}>
            <FieldLabel htmlFor={batchFieldId}>Batch</FieldLabel>
            <NativeSelect
              id={batchFieldId}
              className="w-full"
              aria-invalid={errors.batchId ? true : undefined}
              aria-describedby={errors.batchId ? `${batchFieldId}-error` : undefined}
              {...form.register("batchId")}
            >
              <NativeSelectOption value="">Choose your batch…</NativeSelectOption>
              {batches.map((b) => (
                <NativeSelectOption key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {errors.batchId?.message ? (
              <FieldError id={`${batchFieldId}-error`}>{errors.batchId.message}</FieldError>
            ) : null}
          </Field>
          <div className="flex flex-col gap-2">
            <PasswordField
              id="password"
              label="Password"
              autoComplete="current-password"
              registration={form.register("password")}
              error={errors.password?.message}
            />
            <Link
              href="/forgot-password"
              className="self-end text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Forgot your password?
            </Link>
          </div>
        </FieldGroup>

        <SubmitButton pending={pending} pendingLabel="Signing in…" className="w-full">
          Sign in
        </SubmitButton>
      </form>

      {/* Shown after every failure alike, so it does not hint at an unconfirmed address. */}
      {serverError ? (
        <Link
          href="/verify-email"
          className="self-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Send me a new confirmation email
        </Link>
      ) : null}
    </div>
  );
}
