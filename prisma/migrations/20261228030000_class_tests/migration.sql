-- What an exam counts as in its course, and how much the class tests are worth. Only adds.
CREATE TYPE "CourseRole" AS ENUM ('CLASS_TEST_1', 'CLASS_TEST_2', 'FINAL', 'OTHER');
ALTER TABLE "Exam" ADD COLUMN "courseRole" "CourseRole" NOT NULL DEFAULT 'OTHER';
ALTER TABLE "Subject" ADD COLUMN "classTestPercent" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "Subject" ADD CONSTRAINT "Subject_classTestPercent_range"
  CHECK ("classTestPercent" BETWEEN 0 AND 100);
