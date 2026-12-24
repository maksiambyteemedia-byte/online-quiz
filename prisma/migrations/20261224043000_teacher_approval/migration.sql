-- CreateEnum
CREATE TYPE "TeacherApproval" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
-- The default marks every existing user APPROVED; the sign-up code sets PENDING for new teachers.
ALTER TABLE "User" ADD COLUMN     "teacherApproval" "TeacherApproval" NOT NULL DEFAULT 'APPROVED';
