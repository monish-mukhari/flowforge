-- Retire archived dialogue without removing workflows or credit/idempotency records.
WITH retired AS (
  SELECT "id" FROM (
    SELECT "id", ROW_NUMBER() OVER (PARTITION BY "user_id" ORDER BY "updated_at" DESC, "id" DESC) AS position
    FROM "JonaConversation"
  ) ranked WHERE position > 1
)
UPDATE "WorkflowGeneration"
SET "conversation_id" = NULL, "message" = NULL, "definition" = NULL, "base_workflow_hash" = NULL,
    "status" = CASE WHEN "status" = 'READY' THEN 'DISCARDED' ELSE "status" END
WHERE "conversation_id" IN (SELECT "id" FROM retired);
DELETE FROM "JonaConversation" WHERE "id" IN (
  SELECT "id" FROM (
    SELECT "id", ROW_NUMBER() OVER (PARTITION BY "user_id" ORDER BY "updated_at" DESC, "id" DESC) AS position
    FROM "JonaConversation"
  ) ranked WHERE position > 1
);
CREATE UNIQUE INDEX "JonaConversation_user_id_key" ON "JonaConversation"("user_id");
