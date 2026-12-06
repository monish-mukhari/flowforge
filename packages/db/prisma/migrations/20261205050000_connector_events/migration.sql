INSERT INTO "AvailableAction" ("id", "name", "image") VALUES ('gmail', 'Gmail', 'gmail') ON CONFLICT DO NOTHING;

CREATE TABLE "ConnectorTriggerState" (
 "id" TEXT NOT NULL, "zapId" TEXT NOT NULL, "versionId" TEXT NOT NULL,
 "checkpoint" JSONB NOT NULL, "nextPollAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "leaseToken" TEXT, "leaseExpiresAt" TIMESTAMP(3), "lastError" TEXT,
 "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "ConnectorTriggerState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ConnectorTriggerState_versionId_key" ON "ConnectorTriggerState"("versionId");
CREATE INDEX "ConnectorTriggerState_nextPollAt_idx" ON "ConnectorTriggerState"("nextPollAt");
ALTER TABLE "ConnectorTriggerState" ADD CONSTRAINT "ConnectorTriggerState_zapId_fkey" FOREIGN KEY ("zapId") REFERENCES "Zap"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConnectorTriggerState" ADD CONSTRAINT "ConnectorTriggerState_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "WorkflowVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "AvailableTrigger" ("id", "name", "image") VALUES ('google-sheets', 'Google Sheets', 'google-sheets') ON CONFLICT DO NOTHING;
