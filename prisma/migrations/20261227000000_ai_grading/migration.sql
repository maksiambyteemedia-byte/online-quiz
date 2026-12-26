-- AI marking of written answers. Only adds; existing answers keep their marks.
ALTER TYPE "GradingStatus" ADD VALUE 'AI';

CREATE TYPE "AiFlag" AS ENUM ('UNREADABLE', 'UNSURE', 'FAILED');

ALTER TABLE "Answer"
  ADD COLUMN "aiMarks" DECIMAL(6,2),
  ADD COLUMN "aiReason" TEXT,
  ADD COLUMN "aiFlag" "AiFlag",
  ADD COLUMN "aiAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "aiStartedAt" TIMESTAMP(3);

ALTER TABLE "Answer" ADD CONSTRAINT "Answer_aiMarks_not_negative" CHECK ("aiMarks" >= 0);
