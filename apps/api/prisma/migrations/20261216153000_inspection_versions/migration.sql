ALTER TABLE "TenancyInspection"
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "disputes" JSONB,
ADD COLUMN "moveInSnapshot" JSONB;

CREATE TABLE "TenancyInspectionRevision" (
  "inspectionId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TenancyInspectionRevision_pkey" PRIMARY KEY ("inspectionId", "version"),
  CONSTRAINT "TenancyInspectionRevision_inspectionId_fkey" FOREIGN KEY ("inspectionId")
    REFERENCES "TenancyInspection"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
