-- A long time in the camera or gallery is recorded, never counted as leaving. Only adds.
ALTER TABLE "ProctorEvent" ADD COLUMN "photo" BOOLEAN NOT NULL DEFAULT false;
