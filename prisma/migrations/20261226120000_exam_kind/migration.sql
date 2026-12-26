-- The kind of exam the teacher chose. Exams made before this stay NULL (any question type).
CREATE TYPE "ExamKind" AS ENUM ('MCQ', 'WRITTEN_MCQ');

ALTER TABLE "Exam" ADD COLUMN "kind" "ExamKind";
