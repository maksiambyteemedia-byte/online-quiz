-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "keyPoints" JSONB NOT NULL DEFAULT '[]';

-- Integrity rule for key points (Phase 12). Prisma does not model CHECK constraints, so it
-- lives here; `prisma migrate diff` ignores it, so it causes no drift.

-- Key points are a JSON array, and only written answers (ESSAY) have any.
ALTER TABLE "Question" ADD CONSTRAINT "Question_key_points_essay_only"
  CHECK (jsonb_typeof("keyPoints") = 'array'
         AND ("type" = 'ESSAY' OR "keyPoints" = '[]'::jsonb));
