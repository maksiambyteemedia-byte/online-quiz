-- Chosen by the teacher: an exam closed because the student left it a second time is a fail.
-- Only adds; off for all existing exams, so no result changes.
ALTER TABLE "Exam" ADD COLUMN "failOnLeave" BOOLEAN NOT NULL DEFAULT false;
