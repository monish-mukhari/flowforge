

-- AlterTable
ALTER TABLE "DataStoreEntry" ADD COLUMN     "expiresAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Zap" ADD COLUMN     "dailyLimit" INTEGER,
ADD COLUMN     "folder" TEXT,
ADD COLUMN     "manualRole" TEXT NOT NULL DEFAULT 'EDITOR',
ADD COLUMN     "notifyFailures" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "retentionDays" INTEGER,
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "ZapRun" ADD COLUMN     "alertSentAt" TIMESTAMP(3),
ADD COLUMN     "purgedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AccountSecurity" (
    "userId" INTEGER NOT NULL,
    "otp" TEXT,
    "pendingOtp" TEXT,
    "pendingUntil" TIMESTAMP(3),
    "lastCounter" BIGINT,
    "googleSubject" TEXT,

    CONSTRAINT "AccountSecurity_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "ReadKey" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReadKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreGrant" (
    "sourceId" TEXT NOT NULL,
    "readerId" TEXT NOT NULL,
    "namespace" TEXT NOT NULL,

    CONSTRAINT "StoreGrant_pkey" PRIMARY KEY ("sourceId","readerId","namespace")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountSecurity_googleSubject_key" ON "AccountSecurity"("googleSubject");

-- CreateIndex
CREATE UNIQUE INDEX "ReadKey_digest_key" ON "ReadKey"("digest");

-- CreateIndex
CREATE INDEX "ReadKey_userId_idx" ON "ReadKey"("userId");

-- CreateIndex
CREATE INDEX "DataStoreEntry_expiresAt_idx" ON "DataStoreEntry"("expiresAt");

-- AddForeignKey
ALTER TABLE "AccountSecurity" ADD CONSTRAINT "AccountSecurity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReadKey" ADD CONSTRAINT "ReadKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreGrant" ADD CONSTRAINT "StoreGrant_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Zap"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreGrant" ADD CONSTRAINT "StoreGrant_readerId_fkey" FOREIGN KEY ("readerId") REFERENCES "Zap"("id") ON DELETE CASCADE ON UPDATE CASCADE;
