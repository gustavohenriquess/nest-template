-- Social login (OIDC): users created by an external provider have no password
ALTER TABLE "auth"."users" ALTER COLUMN "password" DROP NOT NULL;

-- CreateTable
CREATE TABLE "auth"."external_identities" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "email" TEXT,
    "tenantId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_identities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "external_identities_provider_subject_key" ON "auth"."external_identities"("provider", "subject");

-- CreateIndex
CREATE UNIQUE INDEX "external_identities_userId_provider_key" ON "auth"."external_identities"("userId", "provider");

-- AddForeignKey
ALTER TABLE "auth"."external_identities" ADD CONSTRAINT "external_identities_userId_fkey" FOREIGN KEY ("userId") REFERENCES "auth"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
