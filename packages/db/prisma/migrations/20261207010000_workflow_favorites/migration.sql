CREATE TABLE "WorkflowFavorite" (
    "user_id" INTEGER NOT NULL,
    "zap_id" TEXT NOT NULL,
    CONSTRAINT "WorkflowFavorite_pkey" PRIMARY KEY ("user_id", "zap_id")
);
CREATE INDEX "WorkflowFavorite_zap_id_idx" ON "WorkflowFavorite"("zap_id");
ALTER TABLE "WorkflowFavorite" ADD CONSTRAINT "WorkflowFavorite_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkflowFavorite" ADD CONSTRAINT "WorkflowFavorite_zap_id_fkey" FOREIGN KEY ("zap_id") REFERENCES "Zap"("id") ON DELETE CASCADE ON UPDATE CASCADE;
