-- A self-registered teacher waits for an admin. NULL means waiting.
-- Existing accounts get the default, so they stay approved.
ALTER TABLE "User" ADD COLUMN "approvedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;
