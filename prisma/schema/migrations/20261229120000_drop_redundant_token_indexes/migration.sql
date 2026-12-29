-- token and jti already have unique indexes, so these plain indexes only cost writes.
-- Dropping an index and adding a CHECK that existing values already satisfy keep
-- the previous app version working against this schema.

-- DropIndex
DROP INDEX IF EXISTS "auth"."refresh_tokens_token_idx";

-- DropIndex
DROP INDEX IF EXISTS "auth"."blacklisted_tokens_jti_idx";

-- AddCheckConstraint
-- NOT VALID skips the table scan, so the ACCESS EXCLUSIVE lock is short. The
-- scan runs in the next migration (VALIDATE takes only SHARE UPDATE EXCLUSIVE).
-- Prisma 7.8 runs each statement in its own transaction, but keeping VALIDATE
-- in a separate file stays safe if a file ever runs as one transaction.
ALTER TABLE "auth"."login_audits"
  ADD CONSTRAINT "login_audits_status_check" CHECK ("status" IN ('SUCCESS', 'FAILED')) NOT VALID;
