-- Customer sign-in with mobile number + password.
-- Date of birth is collected at registration and used (with the mobile number) to reset a forgotten password.
-- token_version: bumped on every password change, which signs the customer out of all other devices.
-- failed_attempts / locked_until: 5 wrong passwords (or wrong date of birth on reset) lock the account for 15 minutes.

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS password_hash    TEXT,
  ADD COLUMN IF NOT EXISTS date_of_birth    DATE CHECK (date_of_birth >= DATE '1900-01-01'),
  ADD COLUMN IF NOT EXISTS token_version    INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS failed_attempts  INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;

-- OTP sign-in is replaced by passwords; old codes are no longer needed.
DELETE FROM otp_codes;
