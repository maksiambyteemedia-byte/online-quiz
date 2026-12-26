-- A batch can have several courses (Subject). Nothing is removed: the single course a batch had
-- is copied, and the old column "Group"."subjectId" stays in place, unused.
CREATE TABLE "GroupSubject" (
    "groupId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupSubject_pkey" PRIMARY KEY ("groupId","subjectId")
);

CREATE INDEX "GroupSubject_subjectId_idx" ON "GroupSubject"("subjectId");

ALTER TABLE "GroupSubject" ADD CONSTRAINT "GroupSubject_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupSubject" ADD CONSTRAINT "GroupSubject_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "GroupSubject" ("groupId", "subjectId")
SELECT "id", "subjectId" FROM "Group" WHERE "subjectId" IS NOT NULL;
