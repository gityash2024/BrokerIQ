ALTER TABLE "FlatmateProfile" ADD COLUMN "moderatedAt" TIMESTAMP(3);

CREATE TABLE "FlatmateBlock" (
    "blockerId" TEXT NOT NULL,
    "blockedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FlatmateBlock_pkey" PRIMARY KEY ("blockerId","blockedId"),
    CONSTRAINT "FlatmateBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FlatmateBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "FlatmateBlock_blockedId_idx" ON "FlatmateBlock"("blockedId");
