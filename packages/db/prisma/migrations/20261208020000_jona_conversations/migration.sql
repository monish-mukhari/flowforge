CREATE TABLE "JonaConversation" (
  "id" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL,
  "title" TEXT NOT NULL DEFAULT 'New workflow',
  "draft_id" TEXT,
  "latest_generation_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "JonaConversation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "JonaConversation_draft_id_key" ON "JonaConversation"("draft_id");
CREATE INDEX "JonaConversation_user_id_updated_at_idx" ON "JonaConversation"("user_id", "updated_at");
ALTER TABLE "JonaConversation" ADD CONSTRAINT "JonaConversation_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JonaConversation" ADD CONSTRAINT "JonaConversation_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "Zap"("id") ON DELETE SET NULL ON UPDATE CASCADE;
DROP INDEX "WorkflowGeneration_draft_id_key";
ALTER TABLE "WorkflowGeneration" ADD COLUMN "conversation_id" TEXT, ADD COLUMN "message" TEXT, ADD COLUMN "base_workflow_hash" TEXT;
CREATE INDEX "WorkflowGeneration_conversation_id_created_at_idx" ON "WorkflowGeneration"("conversation_id", "created_at");
ALTER TABLE "WorkflowGeneration" ADD CONSTRAINT "WorkflowGeneration_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "JonaConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
