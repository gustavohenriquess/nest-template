-- CreateIndex
CREATE INDEX "User_deletedAt_createdAt_idx" ON "auth"."User"("deletedAt", "createdAt");

-- CreateIndex
CREATE INDEX "refresh_tokens_expiresAt_idx" ON "auth"."refresh_tokens"("expiresAt");
