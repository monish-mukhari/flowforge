CREATE TABLE "DataStoreEntry" (
    "userId" INTEGER NOT NULL,
    "workflowId" TEXT NOT NULL,
    "namespace" VARCHAR(64) NOT NULL,
    "key" VARCHAR(128) NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DataStoreEntry_pkey" PRIMARY KEY ("userId", "workflowId", "namespace", "key"),
    CONSTRAINT "DataStoreEntry_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "Zap"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DataStoreEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "DataStoreWrite" (
    "userId" INTEGER NOT NULL,
    "workflowId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DataStoreWrite_pkey" PRIMARY KEY ("userId", "workflowId", "idempotencyKey"),
    CONSTRAINT "DataStoreWrite_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "Zap"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DataStoreWrite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
