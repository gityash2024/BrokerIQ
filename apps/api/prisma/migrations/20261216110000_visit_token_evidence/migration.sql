ALTER TABLE "TokenPayment"
ADD COLUMN "payerName" TEXT,
ADD COLUMN "proofMediaId" TEXT,
ADD COLUMN "proofSha256" TEXT,
ADD COLUMN "verifiedById" TEXT,
ADD COLUMN "verifiedAt" TIMESTAMP(3);
