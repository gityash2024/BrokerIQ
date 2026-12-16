-- CreateTable
CREATE TABLE "AgreementDigitalSigning" (
    "agreementId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "workflowId" INTEGER,
    "mode" TEXT NOT NULL,
    "connectionHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'STARTING',
    "landlordEmail" TEXT NOT NULL,
    "tenantEmail" TEXT NOT NULL,
    "submittedPdf" BYTEA NOT NULL,
    "signedPdfHash" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgreementDigitalSigning_pkey" PRIMARY KEY ("agreementId")
);

-- CreateIndex
CREATE UNIQUE INDEX "AgreementDigitalSigning_reference_key" ON "AgreementDigitalSigning"("reference");

-- AddForeignKey
ALTER TABLE "AgreementDigitalSigning" ADD CONSTRAINT "AgreementDigitalSigning_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "RentAgreement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

