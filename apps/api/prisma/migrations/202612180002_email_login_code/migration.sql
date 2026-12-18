-- CreateTable
CREATE TABLE "EmailLoginCode" (
    "userId" UUID NOT NULL,
    "challenge" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "EmailLoginCode_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailLoginCode_challenge_key" ON "EmailLoginCode"("challenge");

-- CreateIndex
CREATE UNIQUE INDEX "EmailLoginCode_codeHash_key" ON "EmailLoginCode"("codeHash");

-- AddForeignKey
ALTER TABLE "EmailLoginCode" ADD CONSTRAINT "EmailLoginCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
