CREATE TABLE "WorkflowGeneration" (
  "id" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL,
  "prompt_hash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "definition" JSONB,
  "draft_id" TEXT,
  "error_code" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WorkflowGeneration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WorkflowGeneration_user_id_request_id_key" ON "WorkflowGeneration"("user_id", "request_id");
CREATE UNIQUE INDEX "WorkflowGeneration_draft_id_key" ON "WorkflowGeneration"("draft_id");
CREATE INDEX "WorkflowGeneration_status_updated_at_idx" ON "WorkflowGeneration"("status", "updated_at");
ALTER TABLE "WorkflowGeneration" ADD CONSTRAINT "WorkflowGeneration_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkflowGeneration" ADD CONSTRAINT "WorkflowGeneration_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "Zap"("id") ON DELETE SET NULL ON UPDATE CASCADE;
