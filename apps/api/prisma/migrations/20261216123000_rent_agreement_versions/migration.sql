ALTER TABLE "RentAgreement" ADD COLUMN "revisionRootId" TEXT,
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX "RentAgreement_revisionRootId_version_key" ON "RentAgreement"("revisionRootId", "version");

CREATE TABLE "RentAgreementPdf" (
    "agreementId" TEXT NOT NULL,
    "draft" BYTEA NOT NULL,
    "final" BYTEA,
    CONSTRAINT "RentAgreementPdf_pkey" PRIMARY KEY ("agreementId"),
    CONSTRAINT "RentAgreementPdf_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "RentAgreement"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
