-- Exam security. Only adds: existing exams keep closeOnLeave = false, so they work as before.
ALTER TYPE "SubmitReason" ADD VALUE 'VIOLATION';

ALTER TABLE "Exam" ADD COLUMN "closeOnLeave" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Attempt" ADD COLUMN "leaveCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_leaveCount_not_negative" CHECK ("leaveCount" >= 0);

ALTER TABLE "ProctorEvent"
  ADD COLUMN "leaveId" TEXT,
  ADD COLUMN "counted" BOOLEAN NOT NULL DEFAULT false;

-- One row per signal of one leave, so a repeated request is never counted twice.
CREATE UNIQUE INDEX "ProctorEvent_attemptId_leaveId_type_key" ON "ProctorEvent"("attemptId", "leaveId", "type");
