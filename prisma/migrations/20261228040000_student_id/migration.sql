-- Students sign up with a department, their student ID and their batch in their own words.
-- Only adds; existing students give theirs when they next sign in.
CREATE TABLE "Department" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Department_name_key" ON "Department"("name");
INSERT INTO "Department" ("id", "name") VALUES ('dept_cse', 'Computer Science & Engineering (CSE)');

ALTER TABLE "User" ADD COLUMN "studentNo" TEXT;
ALTER TABLE "User" ADD COLUMN "departmentId" TEXT;
ALTER TABLE "User" ADD COLUMN "batchText" TEXT;
CREATE UNIQUE INDEX "User_studentNo_key" ON "User"("studentNo");
CREATE INDEX "User_departmentId_idx" ON "User"("departmentId");
ALTER TABLE "User" ADD CONSTRAINT "User_departmentId_fkey" FOREIGN KEY ("departmentId")
  REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "User" ADD CONSTRAINT "User_studentNo_format" CHECK ("studentNo" ~ '^[0-9]{16}$');
