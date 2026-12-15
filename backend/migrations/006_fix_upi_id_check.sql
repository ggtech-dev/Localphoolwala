-- 006_fix_upi_id_check.sql
-- PostgreSQL regular expressions allow at most 255 repeats, so 005's {2,256} raised an error
-- whenever a UPI ID was saved. UPI handles are short in practice: allow 2–64 characters before the @.
ALTER TABLE franchises DROP CONSTRAINT franchises_upi_id_check;
ALTER TABLE franchises ADD CONSTRAINT franchises_upi_id_check
  CHECK (upi_id IS NULL OR upi_id ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$');
