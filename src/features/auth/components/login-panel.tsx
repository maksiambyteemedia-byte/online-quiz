"use client";

import { useState } from "react";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { requiredRoleForPath } from "@/lib/rbac/permissions";
import { LoginForm } from "./login-form";
import type { SignupBatch } from "./register-form";
import { StudentLoginForm } from "./student-login-form";

const CHOICES = [
  { value: "STUDENT", label: "Student" },
  { value: "STAFF", label: "Teacher or admin" },
] as const;

/** Students sign in with their name and batch; teachers and admins with email and password. */
export function LoginPanel({
  callbackUrl,
  notice,
  batches,
}: {
  callbackUrl?: string;
  notice?: string;
  batches: SignupBatch[];
}) {
  // Someone sent here from a teacher or admin page gets their own form straight away.
  const area = requiredRoleForPath(callbackUrl?.split("?")[0] ?? "");
  const [who, setWho] = useState<(typeof CHOICES)[number]["value"]>(
    area === "TEACHER" || area === "ADMIN" ? "STAFF" : "STUDENT",
  );

  return (
    <div className="flex flex-col gap-6">
      <FieldSet>
        <FieldLegend variant="label">Who are you?</FieldLegend>
        <div className="grid grid-cols-2 gap-2">
          {CHOICES.map((c) => (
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
      {who === "STUDENT" ? (
        <StudentLoginForm callbackUrl={callbackUrl} notice={notice} batches={batches} />
      ) : (
        <LoginForm callbackUrl={callbackUrl} notice={notice} />
      )}
    </div>
  );
}
