CREATE TABLE "WorkflowTemplate" (
  "id" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "definition" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkflowTemplate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WorkflowTemplate_user_id_updated_at_idx" ON "WorkflowTemplate"("user_id", "updated_at");
ALTER TABLE "WorkflowTemplate" ADD CONSTRAINT "WorkflowTemplate_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
