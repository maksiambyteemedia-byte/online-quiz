import { z } from "zod";

export const groupInputSchema = z.object({
  name: z.string().trim().min(2, "Name the batch (at least 2 characters)").max(100),
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/, "2–30 letters, digits, - or _ (e.g. CSE-3A)")
    .transform((v) => v.toUpperCase()),
  description: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v ? v : undefined)),
  /** The batch's courses (Subject ids). */
  subjectIds: z.array(z.string().min(1).max(64)).max(200),
});

export type GroupInput = z.input<typeof groupInputSchema>;

const id = z.string().min(1).max(64);
export const deleteGroupSchema = z.object({ groupId: id, targetId: id.nullable() });

export const moveStudentSchema = z.object({ fromGroupId: id, studentId: id, toGroupId: id });
