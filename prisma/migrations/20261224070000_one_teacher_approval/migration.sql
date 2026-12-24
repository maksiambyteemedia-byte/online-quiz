-- Teacher approval is kept in "teacherApproval" only, which can also record a rejection.
-- A teacher still waiting under the earlier "approvedAt" column keeps waiting.
UPDATE "User" SET "teacherApproval" = 'PENDING' WHERE "approvedAt" IS NULL;

-- AlterTable
ALTER TABLE "User" DROP COLUMN "approvedAt";
