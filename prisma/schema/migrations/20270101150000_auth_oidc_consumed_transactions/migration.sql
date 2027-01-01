-- Social login: the jti of each transaction a callback used, so the state is single use
-- CreateTable
CREATE TABLE "auth"."oidc_consumed_transactions" (
    "jti" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "oidc_consumed_transactions_pkey" PRIMARY KEY ("jti")
);

-- CreateIndex
CREATE INDEX "oidc_consumed_transactions_expiresAt_idx" ON "auth"."oidc_consumed_transactions"("expiresAt");
