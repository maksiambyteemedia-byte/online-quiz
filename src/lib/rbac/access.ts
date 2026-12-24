import { can, type Permission, type RoleName } from "./permissions";

/**
 * Pure authorisation logic, kept free of Next.js/Prisma so it can be unit tested.
 * `guards.ts` wires it to the real session and database.
 */

/** What the signed JWT tells us. It is only trusted to *identify* the user. */
export type SessionClaims = {
  userId: string;
  role: RoleName;
  sessionVersion: number;
  /** The batch a student chose when signing in. */
  batchId?: string | null;
};

export type TeacherApproval = "PENDING" | "APPROVED" | "REJECTED";

/** What the database says about that user right now. */
export type SessionUserRecord = {
  id: string;
  name: string;
  email: string;
  status: "ACTIVE" | "SUSPENDED";
  sessionVersion: number;
  emailVerifiedAt: Date | null;
  teacherApproval: TeacherApproval;
  role: { name: RoleName };
};

/** The narrow user object the rest of the app works with. */
export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  role: RoleName;
  teacherApproval: TeacherApproval;
  /** The batch a student signed in with; null for teachers and admins. */
  batchId: string | null;
};

/** A teacher an administrator has not let in (yet). Other roles never wait for approval. */
export function isUnapprovedTeacher(user: Pick<CurrentUser, "role" | "teacherApproval">): boolean {
  return user.role === "TEACHER" && user.teacherApproval !== "APPROVED";
}

export type SessionProblem = "UNAUTHENTICATED" | "SESSION_REVOKED" | "SUSPENDED" | "UNVERIFIED";

export type SessionResolution =
  { ok: true; user: CurrentUser } | { ok: false; reason: SessionProblem };

/**
 * Combines the token with fresh database state. Authorisation always uses the database role,
 * so suspending a user, changing their role or resetting their password (all of which bump
 * `sessionVersion`) takes effect on the very next request.
 */
export function resolveSessionUser(
  claims: SessionClaims | null,
  record: SessionUserRecord | null,
): SessionResolution {
  if (!claims) return { ok: false, reason: "UNAUTHENTICATED" };
  if (!record || record.id !== claims.userId) return { ok: false, reason: "SESSION_REVOKED" };
  if (record.sessionVersion !== claims.sessionVersion) {
    return { ok: false, reason: "SESSION_REVOKED" };
  }
  if (record.role.name !== claims.role) return { ok: false, reason: "SESSION_REVOKED" };
  if (record.status !== "ACTIVE") return { ok: false, reason: "SUSPENDED" };
  if (!record.emailVerifiedAt) return { ok: false, reason: "UNVERIFIED" };
  const isStudent = record.role.name === "STUDENT";
  // A student session from before batches were part of signing in: ask them to sign in again.
  if (isStudent && !claims.batchId) return { ok: false, reason: "SESSION_REVOKED" };
  return {
    ok: true,
    user: {
      id: record.id,
      name: record.name,
      email: record.email,
      role: record.role.name,
      teacherApproval: record.teacherApproval,
      batchId: isStudent ? (claims.batchId ?? null) : null,
    },
  };
}

export type AccessRequirement = {
  /** The user must have one of these roles. */
  roles?: readonly RoleName[];
  /** The user's role must grant this permission. */
  permission?: Permission;
};

export type AccessDecision = { ok: true } | { ok: false; reason: "UNAUTHENTICATED" | "FORBIDDEN" };

export function checkAccess(
  user: CurrentUser | null,
  requirement: AccessRequirement,
): AccessDecision {
  if (!user) return { ok: false, reason: "UNAUTHENTICATED" };
  // Until an administrator approves them, teachers can only manage their own profile.
  if (isUnapprovedTeacher(user) && requirement.permission !== "profile:manage") {
    return { ok: false, reason: "FORBIDDEN" };
  }
  if (requirement.roles && !requirement.roles.includes(user.role)) {
    return { ok: false, reason: "FORBIDDEN" };
  }
  if (requirement.permission && !can(user.role, requirement.permission)) {
    return { ok: false, reason: "FORBIDDEN" };
  }
  return { ok: true };
}

/**
 * Accepts only same-site relative paths for post-login redirects, which blocks open
 * redirects such as `?callbackUrl=https://evil.example` or `//evil.example`.
 */
export function safeCallbackPath(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return null;
  if (/[\u0000-\u001f\\]/.test(raw)) return null;
  try {
    const url = new URL(raw, "http://local.invalid");
    if (url.origin !== "http://local.invalid") return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}
