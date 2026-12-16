ALTER TABLE "PushToken" ADD COLUMN "webEndpointHash" TEXT, ADD COLUMN "webSessionId" TEXT;
ALTER TABLE "PushToken" ADD CONSTRAINT "PushToken_webSessionId_fkey" FOREIGN KEY ("webSessionId")
  REFERENCES "RefreshToken"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "PushToken_webEndpointHash_key" ON "PushToken"("webEndpointHash");
CREATE INDEX "PushToken_webSessionId_idx" ON "PushToken"("webSessionId");
