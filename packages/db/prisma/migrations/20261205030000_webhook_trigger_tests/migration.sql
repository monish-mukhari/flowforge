CREATE TABLE "TriggerTestSession" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "zap_id" TEXT NOT NULL REFERENCES "Zap"("id") ON DELETE CASCADE,
  "user_id" INTEGER NOT NULL,
  "trigger_id" TEXT NOT NULL,
  "configuration" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "TriggerTestSession_zap_id_created_at_idx" ON "TriggerTestSession"("zap_id", "created_at");
ALTER TABLE "TestTriggerCapture" ADD COLUMN "session_id" TEXT REFERENCES "TriggerTestSession"("id") ON DELETE CASCADE;
CREATE INDEX "TestTriggerCapture_session_id_created_at_idx" ON "TestTriggerCapture"("session_id", "created_at");
