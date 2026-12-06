ALTER TABLE "OAuthState"
  ADD COLUMN "popup" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "reconnect_connection_id" TEXT,
  ADD COLUMN "consumed_at" TIMESTAMP(3),
  ADD COLUMN "completed_at" TIMESTAMP(3),
  ADD COLUMN "result_connection_id" TEXT,
  ADD COLUMN "result_error" TEXT;
