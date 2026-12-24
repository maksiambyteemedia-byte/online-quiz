-- Batch membership chosen at sign-up waits for an admin. NULL means waiting.
-- Existing members get the default, so they stay approved.
ALTER TABLE "GroupMember" ADD COLUMN "approvedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;
