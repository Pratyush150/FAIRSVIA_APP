-- Email OTP sign-in (2026-12-07): email becomes a unique sign-in identity and
-- phone becomes an optional contact number.

-- 1. Emails are compared case-insensitively; store them lowercase and trimmed.
UPDATE "users" SET "email" = lower(trim("email")) WHERE "email" IS NOT NULL;
UPDATE "users" SET "email" = NULL WHERE "email" = '';

-- 2. Before the unique index: where several accounts share an email (test
--    data such as rider@example.com), keep it on the most recently created
--    account and clear it on the others. Nothing else on those rows changes.
UPDATE "users" u SET "email" = NULL
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "email" ORDER BY "created_at" DESC, "id") AS rn
  FROM "users" WHERE "email" IS NOT NULL
) d
WHERE u."id" = d."id" AND d.rn > 1;

-- 3. Email is unique; phone is optional (it stays unique when present).
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
ALTER TABLE "users" ALTER COLUMN "phone" DROP NOT NULL;
