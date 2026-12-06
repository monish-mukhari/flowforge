CREATE TABLE "GmailTriggerState" (
 "id" TEXT NOT NULL, "zapId" TEXT NOT NULL, "versionId" TEXT NOT NULL,
 "checkpoint" JSONB NOT NULL, "nextPollAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "leaseToken" TEXT, "leaseExpiresAt" TIMESTAMP(3), "lastError" TEXT,
 "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "GmailTriggerState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GmailTriggerState_versionId_key" ON "GmailTriggerState"("versionId");
CREATE INDEX "GmailTriggerState_nextPollAt_idx" ON "GmailTriggerState"("nextPollAt");
ALTER TABLE "GmailTriggerState" ADD CONSTRAINT "GmailTriggerState_zapId_fkey" FOREIGN KEY ("zapId") REFERENCES "Zap"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GmailTriggerState" ADD CONSTRAINT "GmailTriggerState_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "WorkflowVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
INSERT INTO "AvailableTrigger" ("id", "name", "image") VALUES ('gmail', 'Gmail', 'gmail') ON CONFLICT DO NOTHING;
