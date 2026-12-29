-- token and jti already have unique indexes, so these plain indexes only cost writes.
-- Dropping an index and adding a CHECK that existing values already satisfy keep
-- the previous app version working against this schema.

-- DropIndex
DROP INDEX IF EXISTS "auth"."refresh_tokens_token_idx";

-- DropIndex
DROP INDEX IF EXISTS "auth"."blacklisted_tokens_jti_idx";

-- AddCheckConstraint (NOT VALID + VALIDATE avoids holding a long write lock)
ALTER TABLE "auth"."login_audits"
  ADD CONSTRAINT "login_audits_status_check" CHECK ("status" IN ('SUCCESS', 'FAILED')) NOT VALID;
ALTER TABLE "auth"."login_audits" VALIDATE CONSTRAINT "login_audits_status_check";
