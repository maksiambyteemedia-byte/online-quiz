"use client";

import { BadgeCheckIcon } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2Icon } from "lucide-react";
import { verifyEmailAction } from "../actions";
import { ResendVerification } from "./resend-verification";

/**
 * Verification is a deliberate button press (a POST), not a side effect of opening the
 * link, so mail scanners that pre-fetch links cannot consume the token.
 */
export function VerifyEmailPanel({ token }: { token: string }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [password, setPassword] = useState("");

  const confirm = () =>
    startTransition(async () => {
      const res = await verifyEmailAction(token, password);
      setResult(
        res.ok ? { ok: true, message: res.message ?? "" } : { ok: false, message: res.error },
      );
    });

  if (result?.ok) {
    return (
      <div className="flex flex-col items-center gap-4 text-center">
        <BadgeCheckIcon className="size-10 text-primary" aria-hidden />
        <FormAlert variant="success">{result.message}</FormAlert>
        <Button asChild className="w-full">
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {result ? <FormAlert variant="error">{result.message}</FormAlert> : null}
      {!result?.ok ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            confirm();
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">Your password</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <Button type="submit" disabled={pending} aria-busy={pending} className="w-full">
            {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            {pending ? "Confirming…" : "Confirm my email address"}
          </Button>
        </form>
      ) : null}
      {result ? <ResendVerification /> : null}
    </div>
  );
}
