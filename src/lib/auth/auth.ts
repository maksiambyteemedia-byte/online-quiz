import "server-only";
import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authorizeCredentials } from "@/features/auth/authorize";
import { authConfig } from "./auth.config";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        login: { label: "Student ID or email", type: "text" },
        password: { label: "Password", type: "password" },
        batch: { label: "Batch", type: "text" },
      },
      authorize: authorizeCredentials,
    }),
  ],
  logger: {
    // Failed logins are expected and already recorded in the audit log.
    error(error) {
      if (error instanceof CredentialsSignin) return;
      console.error("[auth]", error);
    },
  },
});
