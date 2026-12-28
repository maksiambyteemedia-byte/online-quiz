import { CredentialsSignin } from "next-auth";

/**
 * Login failure reasons surfaced to the user. Codes end up in URLs, so they never
 * distinguish "unknown email" from "wrong password".
 */
export class InvalidCredentialsError extends CredentialsSignin {
  override code = "invalid_credentials";
}
export class EmailNotVerifiedError extends CredentialsSignin {
  override code = "email_not_verified";
}
export class AccountSuspendedError extends CredentialsSignin {
  override code = "account_suspended";
}
export class AccountPendingError extends CredentialsSignin {
  override code = "account_pending";
}
export class BatchRequiredError extends CredentialsSignin {
  override code = "batch_required";
}
export class BatchMismatchError extends CredentialsSignin {
  override code = "batch_mismatch";
}
/** A student who has an ID used their email. Only said after the right password. */
export class StudentIdRequiredError extends CredentialsSignin {
  override code = "student_id_required";
}
export class LoginRateLimitedError extends CredentialsSignin {
  override code = "rate_limited";
}

export const LOGIN_ERROR_MESSAGES: Record<string, string> = {
  invalid_credentials: "Incorrect student ID, email or password.",
  email_not_verified: "Please confirm your email address first. We can send you a new link.",
  account_suspended: "This account has been suspended. Contact your administrator.",
  account_pending:
    "Your teacher account is waiting for an administrator to approve it. You will get an email.",
  batch_required: "Write your batch, then sign in again.",
  batch_mismatch:
    "This is not your batch. Write the batch you signed up with. If an administrator moved you, write the new one.",
  student_id_required: "Sign in with your student ID, not your email.",
  rate_limited: "Too many sign-in attempts. Please wait a few minutes and try again.",
};

export function loginErrorMessage(code: string | undefined): string {
  return (code && LOGIN_ERROR_MESSAGES[code]) || LOGIN_ERROR_MESSAGES.invalid_credentials!;
}
