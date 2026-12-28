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
import { requiredRoleForPath } from "@/lib/rbac/permissions";
import { loginSchema } from "@/lib/validation/auth";
import { loginAction } from "../actions";
import { ResendVerification } from "./resend-verification";

const WHO = [
  { value: "STUDENT", label: "Student" },
  { value: "STAFF", label: "Teacher or admin" },
] as const;

/** Students use their student ID and write their batch; the server checks it against the account. */
export function LoginForm({ callbackUrl, notice }: { callbackUrl?: string; notice?: string }) {
  // Someone sent here from a teacher or admin page starts with the right choice.
  const area = requiredRoleForPath(callbackUrl?.split("?")[0] ?? "");
  const [who, setWho] = useState<(typeof WHO)[number]["value"]>(
    area === "TEACHER" || area === "ADMIN" ? "STAFF" : "STUDENT",
  );
  const isStudent = who === "STUDENT";
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<{
    message: string;
    code?: string;
    login?: string;
  } | null>(null);
  const form = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { login: "", password: "", batch: "", callbackUrl },
  });
  const { errors } = form.formState;
  const emailTyped = serverError?.login?.includes("@") ? serverError.login : "";

  const onSubmit = form.handleSubmit((values) => {
    setServerError(null);
    if (isStudent && !values.batch) {
      form.setError("batch", { type: "required", message: "Write your batch" });
      form.setFocus("batch");
      return;
    }
    startTransition(async () => {
      const result = await loginAction({ ...values, batch: isStudent ? values.batch : "" });
      // On success the action redirects, so only failures come back here.
      if (result && !result.ok) {
        setServerError({ message: result.error, code: result.code, login: values.login });
        // A student used the teacher choice: show the student's fields.
        if (result.code === "batch_required" || result.code === "student_id_required") {
          setWho("STUDENT");
        }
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
        <ResendVerification defaultEmail={emailTyped} />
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
            id="login"
            label={isStudent ? "Student ID" : "Email"}
            autoComplete="username"
            autoCapitalize="none"
            inputMode={isStudent ? "text" : "email"}
            description={
              isStudent
                ? "No student ID on your account yet? Write your email this once."
                : undefined
            }
            registration={form.register("login")}
            error={errors.login?.message}
          />
          {isStudent ? (
            <TextField
              id="batch"
              label="Batch"
              autoComplete="off"
              placeholder="For example 52nd"
              registration={form.register("batch")}
              error={errors.batch?.message}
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
