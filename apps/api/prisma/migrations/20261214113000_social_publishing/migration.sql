-- CreateTable
CREATE TABLE "SocialBrand" (
    "provider" TEXT NOT NULL DEFAULT 'metricool',
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "credentialHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "networks" TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialBrand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialBrandGrant" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "networks" TEXT[],
    "canApprove" BOOLEAN NOT NULL DEFAULT false,
    "canPublish" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialBrandGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialPublication" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "clientMutationId" TEXT NOT NULL,
    "mutationHash" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "networks" TEXT[],
    "mediaIds" TEXT[],
    "mediaSnapshot" JSONB NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "brandRevision" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "scheduledAt" TIMESTAMP(3),
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedHash" TEXT,
    "publishedById" TEXT,
    "remoteId" TEXT,
    "providerUuid" TEXT NOT NULL,
    "providerStatuses" JSONB,
    "lastError" TEXT,
    "submittedAt" TIMESTAMP(3),
    "dispatchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialPublication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialPublishAttempt" (
    "id" TEXT NOT NULL,
    "publicationId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "operation" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'STARTED',
    "requestHash" TEXT NOT NULL,
    "remoteId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "SocialPublishAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SocialBrand_organizationId_enabled_idx" ON "SocialBrand"("organizationId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "SocialBrand_organizationId_provider_accountId_externalId_key" ON "SocialBrand"("organizationId", "provider", "accountId", "externalId");

-- CreateIndex
CREATE INDEX "SocialBrandGrant_organizationId_userId_idx" ON "SocialBrandGrant"("organizationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "SocialBrandGrant_brandId_userId_key" ON "SocialBrandGrant"("brandId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "SocialPublication_providerUuid_key" ON "SocialPublication"("providerUuid");

-- CreateIndex
CREATE INDEX "SocialPublication_organizationId_status_scheduledAt_idx" ON "SocialPublication"("organizationId", "status", "scheduledAt");

-- CreateIndex
CREATE INDEX "SocialPublication_organizationId_createdById_updatedAt_idx" ON "SocialPublication"("organizationId", "createdById", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SocialPublication_organizationId_createdById_clientMutation_key" ON "SocialPublication"("organizationId", "createdById", "clientMutationId");

-- CreateIndex
CREATE INDEX "SocialPublishAttempt_publicationId_revision_createdAt_idx" ON "SocialPublishAttempt"("publicationId", "revision", "createdAt");

-- AddForeignKey

-- AddForeignKey
ALTER TABLE "SocialBrandGrant" ADD CONSTRAINT "SocialBrandGrant_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "SocialBrand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialPublication" ADD CONSTRAINT "SocialPublication_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "SocialBrand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialPublishAttempt" ADD CONSTRAINT "SocialPublishAttempt_publicationId_fkey" FOREIGN KEY ("publicationId") REFERENCES "SocialPublication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "SocialAuthorization" (
 "returnTo" TEXT NOT NULL DEFAULT 'web',
 "id" TEXT NOT NULL, "actorId" TEXT NOT NULL, "organizationId" TEXT NOT NULL,
 "sessionId" TEXT NOT NULL, "sessionVersion" INTEGER NOT NULL, "verifierEnc" TEXT NOT NULL,
 "clientFingerprint" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
 "consumedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "SocialAuthorization_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SocialAuthorization_expiresAt_idx" ON "SocialAuthorization"("expiresAt");
