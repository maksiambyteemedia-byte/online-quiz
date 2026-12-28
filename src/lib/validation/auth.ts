import { z } from "zod";
import { namesABatch } from "@/lib/groups/batch-text";

/** Lowercased + trimmed so "Ana@Uni.edu " and "ana@uni.edu" are the same account. */
export const emailSchema = z
  .string()
  .trim()
  .min(1, "Email is required")
  .max(254, "Email is too long")
  .pipe(z.email("Enter a valid email address"))
  .transform((value) => value.toLowerCase());

/** NIST SP 800-63B: length matters, composition rules do not. */
export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(128, "Use at most 128 characters");

export const nameSchema = z
  .string()
  .trim()
  .min(2, "Enter your full name")
  .max(100, "Name is too long");

/** The university's ID, e.g. 0622210105101026. A text, because it can start with 0. */
export const studentNoSchema = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^\d{16}$/, "Enter the 16 digits of your student ID"));

/** A batch in the student's own words. */
const batchTextSchema = z
  .string()
  .trim()
  .max(60, "At most 60 characters")
  .refine(namesABatch, "Write your batch, for example 52nd");

const optionalText = z
  .string()
  .trim()
  .max(64)
  .optional()
  .transform((v) => (v ? v : undefined));

/** What an existing student without an ID still has to give. */
export const studentDetailsSchema = z.object({
  studentNo: studentNoSchema,
  departmentId: z.string().min(1, "Choose your department").max(64),
});
export type StudentDetailsInput = z.input<typeof studentDetailsSchema>;

/** An email address, or a student ID typed with or without spaces. */
const loginNameSchema = z
  .string()
  .trim()
  .transform((v) => (v.includes("@") ? v.toLowerCase() : v.replace(/[\s-]/g, "")))
  .refine(
    (v) => studentNoSchema.safeParse(v).success || emailSchema.safeParse(v).success,
    "Enter your 16-digit student ID, or your email address",
  );

export const loginSchema = z.object({
  /** Students: their student ID (an email only while the account has none). Others: the email. */
  login: loginNameSchema,
  // Login must not enforce the length policy (older passwords may predate it) but bounds input size.
  password: z.string().min(1, "Password is required").max(128, "Password is too long"),
  /** Students write their batch; teachers and admins send none. */
  batch: optionalText,
  callbackUrl: z.string().max(512).optional(),
});
export type LoginInput = z.input<typeof loginSchema>;

/** Who may sign up on their own. Admins are never self-registered. */
export const SIGNUP_ROLES = ["STUDENT", "TEACHER"] as const;
export type SignupRole = (typeof SIGNUP_ROLES)[number];

const accountFields = {
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  confirmPassword: z.string(),
};

export const registerSchema = z
  .discriminatedUnion(
    "role",
    [
      z.object({
        ...accountFields,
        role: z.literal("STUDENT"),
        ...studentDetailsSchema.shape,
        batch: batchTextSchema,
      }),
      // The form keeps the student's fields while someone switches; a teacher's are ignored.
      z.object({
        ...accountFields,
        role: z.literal("TEACHER"),
        studentNo: z
          .unknown()
          .optional()
          .transform(() => undefined),
        departmentId: z
          .unknown()
          .optional()
          .transform(() => undefined),
        batch: z
          .unknown()
          .optional()
          .transform(() => undefined),
      }),
    ],
    { error: "Choose student or teacher" },
  )
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });
export type RegisterInput = z.input<typeof registerSchema>;

export const emailOnlySchema = z.object({ email: emailSchema });
export type EmailOnlyInput = z.input<typeof emailOnlySchema>;

export const tokenSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{43}$/, "This link is invalid");

export const resetPasswordSchema = z
  .object({
    token: tokenSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password").max(128),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "Choose a password different from the current one",
  });
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;
