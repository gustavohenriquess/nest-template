-- Debt 114: e-mails are compared case-insensitively. The API now stores them
-- trimmed and in lower case; this migration normalizes the existing rows and
-- adds a unique index on lower(email), so 'A@x.com' and 'a@x.com' can never
-- be two accounts again, whatever writes to the table.

-- Refuse to run while two rows (soft-deleted ones included, they keep their
-- e-mail) normalize to the same address: merging accounts is a manual
-- decision. Fix the listed e-mails and run the migration again
DO $$
DECLARE
  collisions text;
BEGIN
  SELECT string_agg(format('%s (%s)', normalized, emails), '; ')
    INTO collisions
    FROM (
      SELECT lower(btrim("email")) AS normalized,
             string_agg("email", ', ' ORDER BY "email") AS emails
        FROM "auth"."users"
       GROUP BY lower(btrim("email"))
      HAVING count(*) > 1
    ) AS duplicated;

  IF collisions IS NOT NULL THEN
    RAISE EXCEPTION 'auth.users has e-mails that differ only in case or surrounding spaces: %', collisions
      USING HINT = 'Rename or merge these accounts, then rerun the migration';
  END IF;
END $$;

-- Existing accounts keep logging in: the login lowercases what the user types
UPDATE "auth"."users"
   SET "email" = lower(btrim("email"))
 WHERE "email" <> lower(btrim("email"));

-- CreateIndex
CREATE UNIQUE INDEX "users_email_lower_key" ON "auth"."users"(lower("email"));
