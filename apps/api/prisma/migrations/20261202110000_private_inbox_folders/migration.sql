CREATE TABLE "InboxFolder" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "name" TEXT NOT NULL, "normalizedName" TEXT NOT NULL,
  "color" TEXT NOT NULL DEFAULT '#6366f1', "position" INTEGER NOT NULL DEFAULT 0, "revision" INTEGER NOT NULL DEFAULT 1,
  "deletedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InboxFolder_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "InboxFolderEntry" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "folderId" TEXT NOT NULL, "conversationId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InboxFolderEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InboxFolder_id_userId_key" ON "InboxFolder"("id", "userId");
CREATE UNIQUE INDEX "InboxFolder_active_name_key" ON "InboxFolder"("userId", "normalizedName") WHERE "deletedAt" IS NULL;
CREATE INDEX "InboxFolder_userId_deletedAt_position_idx" ON "InboxFolder"("userId", "deletedAt", "position");
CREATE UNIQUE INDEX "InboxFolderEntry_userId_conversationId_key" ON "InboxFolderEntry"("userId", "conversationId");
CREATE INDEX "InboxFolderEntry_folderId_userId_idx" ON "InboxFolderEntry"("folderId", "userId");
ALTER TABLE "InboxFolder" ADD CONSTRAINT "InboxFolder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InboxFolderEntry" ADD CONSTRAINT "InboxFolderEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InboxFolderEntry" ADD CONSTRAINT "InboxFolderEntry_folderId_userId_fkey" FOREIGN KEY ("folderId", "userId") REFERENCES "InboxFolder"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InboxFolderEntry" ADD CONSTRAINT "InboxFolderEntry_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
