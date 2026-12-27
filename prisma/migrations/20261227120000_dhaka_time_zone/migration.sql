-- Notices, emails and PDFs showed UTC, six hours behind the school's clock. UTC was only ever the
-- seeded default; a time zone an administrator chose is left alone.
UPDATE "SystemSetting"
SET "value" = '"Asia/Dhaka"'::jsonb, "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'app.timezone' AND "value" = '"UTC"'::jsonb;
