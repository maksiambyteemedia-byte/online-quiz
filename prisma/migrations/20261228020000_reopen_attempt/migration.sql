-- A teacher can reopen an exam that was closed because the student left it. Only adds.
ALTER TYPE "ProctorEventType" ADD VALUE 'EXAM_CLOSED';
ALTER TYPE "ProctorEventType" ADD VALUE 'EXAM_REOPENED';

ALTER TABLE "Attempt"
  ADD COLUMN "resumeMs" INTEGER,
  ADD COLUMN "pausedAt" TIMESTAMP(3),
  ADD COLUMN "pausedMs" INTEGER NOT NULL DEFAULT 0;

-- The clock is stopped (both set) or running (both empty).
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_paused_together"
  CHECK (("resumeMs" IS NULL) = ("pausedAt" IS NULL) AND ("resumeMs" IS NULL OR "resumeMs" > 0) AND "pausedMs" >= 0);
