/** "  Ana  RAHMAN" and "Ana Rahman" are the same name. */
function normalizedName(name: string): string {
  return name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Whether the rest of the student sign-in form fits the account (the password is checked
 * separately). One yes or no on purpose: nothing may reveal which detail was wrong.
 */
export function studentDetailsMatch(
  account: {
    name: string;
    role: { name: string };
    status: string;
    emailVerifiedAt: Date | null;
    /** The account's membership of the chosen batch: one row, or none. */
    groupMemberships: readonly unknown[];
  },
  enteredName: string,
): boolean {
  return (
    account.role.name === "STUDENT" &&
    account.status === "ACTIVE" &&
    account.emailVerifiedAt !== null &&
    account.groupMemberships.length > 0 &&
    normalizedName(account.name) === normalizedName(enteredName)
  );
}
