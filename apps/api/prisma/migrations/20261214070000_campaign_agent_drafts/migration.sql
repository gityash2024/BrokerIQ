-- Agent-created drafts remain bounded to their assigned lead audience. Existing campaigns retain their previous firm scope.
ALTER TABLE "Campaign" ADD COLUMN "approvedById" TEXT, ADD COLUMN "approvedAt" TIMESTAMP(3), ADD COLUMN "audienceOwnerId" TEXT;
