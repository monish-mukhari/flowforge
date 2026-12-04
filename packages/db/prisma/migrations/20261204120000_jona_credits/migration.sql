CREATE TABLE "JonaCreditAccount" (
  "user_id" INTEGER NOT NULL PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
  "balance" INTEGER NOT NULL DEFAULT 100 CHECK ("balance" >= 0),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "JonaCreditUsage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "user_id" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "step_id" TEXT NOT NULL UNIQUE,
  "run_id" TEXT NOT NULL,
  "workflow_id" TEXT NOT NULL,
  "tier" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "credits" INTEGER NOT NULL CHECK ("credits" > 0),
  "status" TEXT NOT NULL DEFAULT 'RESERVED' CHECK ("status" IN ('RESERVED', 'CHARGED', 'REFUNDED')),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "JonaCreditUsage_user_id_created_at_idx" ON "JonaCreditUsage"("user_id", "created_at");
