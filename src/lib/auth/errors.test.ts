import { describe, expect, it } from "vitest";
import {
  InvalidCredentialsError,
  LOGIN_ERROR_MESSAGES,
  loginErrorMessage,
  StudentLoginError,
} from "./errors";

describe("login error messages", () => {
  it("never distinguishes an unknown email from a wrong password", () => {
    expect(new InvalidCredentialsError().code).toBe("invalid_credentials");
    expect(loginErrorMessage("invalid_credentials")).toBe("Incorrect email or password.");
  });

  it("gives students one message that names no single wrong field", () => {
    expect(new StudentLoginError().code).toBe("student_login_failed");
    expect(loginErrorMessage("student_login_failed")).toMatch(
      /name, email, batch and password, and that you have confirmed your email/,
    );
  });

  it("falls back to the generic message for unknown codes", () => {
    expect(loginErrorMessage(undefined)).toBe(LOGIN_ERROR_MESSAGES.invalid_credentials);
    expect(loginErrorMessage("credentials")).toBe(LOGIN_ERROR_MESSAGES.invalid_credentials);
  });
});
