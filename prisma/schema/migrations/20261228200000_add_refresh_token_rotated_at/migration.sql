-- AlterTable: nullable, so existing rows and older app versions keep working
ALTER TABLE "auth"."refresh_tokens" ADD COLUMN "rotatedAt" TIMESTAMP(3);
