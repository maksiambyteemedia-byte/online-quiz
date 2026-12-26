"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { FormAlert } from "@/components/forms/form-alert";
import { applyFieldErrors } from "@/components/forms/server-errors";
import { SubmitButton } from "@/components/forms/submit-button";
import { PasswordField, TextField } from "@/components/forms/text-field";
import { FieldGroup, FieldLegend, FieldSet } from "@/components/ui/field";
import { NO_BATCH } from "@/lib/auth/login-batch";
import type { BatchChoice } from "@/lib/groups/labels";
import { requiredRoleForPath } from "@/lib/rbac/permissions";
import { loginSchema } from "@/lib/validation/auth";
import { loginAction } from "../actions";
import { BatchSelect } from "./batch-select";
import { ResendVerification } from "./resend-verification";

const WHO = [
  { value: "STUDENT", label: "Student" },
  { value: "STAFF", label: "Teacher or admin" },
] as const;

/** Students also choose their batch; the server checks it against the account. */
export function LoginForm({
  batches,
  callbackUrl,
  notice,
}: {
  batches: BatchChoice[];
  callbackUrl?: string;
  notice?: string;
}) {
  // Someone sent here from a teacher or admin page starts with the right choice.
  const area = requiredRoleForPath(callbackUrl?.split("?")[0] ?? "");
  const [who, setWho] = useState<(typeof WHO)[number]["value"]>(
    area === "TEACHER" || area === "ADMIN" ? "STAFF" : "STUDENT",
  );
  const askBatch = who === "STUDENT" && batches.length > 0;
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<{ message: string; code?: string } | null>(null);
  const form = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "", batchId: "", callbackUrl },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setServerError(null);
    if (askBatch && !values.batchId) {
      form.setError("batchId", { type: "required", message: "Choose your batch" });
      form.setFocus("batchId");
      return;
    }
    startTransition(async () => {
      const result = await loginAction({ ...values, batchId: askBatch ? values.batchId : "" });
      // On success the action redirects, so only failures come back here.
      if (result && !result.ok) {
        setServerError({ message: result.error, code: result.code });
        // A student used the teacher choice: show the batch list.
        if (result.code === "batch_required") setWho("STUDENT");
        applyFieldErrors(result, form.setError);
        form.resetField("password");
      }
    });
  });

  return (
    <div className="flex flex-col gap-6">
      {notice && !serverError ? <FormAlert variant="success">{notice}</FormAlert> : null}
      {serverError ? <FormAlert variant="error">{serverError.message}</FormAlert> : null}
      {/* Rendered beside (never inside) the login form: nested <form>s are invalid HTML. */}
      {serverError?.code === "email_not_verified" ? (
        <ResendVerification defaultEmail={form.getValues("email")} />
      ) : null}

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
        <FieldGroup>
          <FieldSet>
            <FieldLegend variant="label">Who are you?</FieldLegend>
            <div className="grid grid-cols-2 gap-2">
              {WHO.map((c) => (
                <label
                  key={c.value}
                  className="flex cursor-pointer gap-3 rounded-lg border p-3 has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
                >
                  <input
                    type="radio"
                    name="login-as"
                    value={c.value}
                    checked={who === c.value}
                    onChange={() => setWho(c.value)}
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <span className="text-sm font-medium">{c.label}</span>
                </label>
              ))}
            </div>
          </FieldSet>
          <TextField
            id="email"
            label="Email"
            type="email"
            autoComplete="email"
            inputMode="email"
            registration={form.register("email")}
            error={errors.email?.message}
          />
          {askBatch ? (
            <BatchSelect
              batches={[...batches, { id: NO_BATCH, label: "I am not in a batch yet" }]}
              registration={form.register("batchId")}
              error={errors.batchId?.message}
            />
          ) : null}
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
    </div>
  );
}
