-- Sign-up without rules (user decision, Dec 18, 2026): "don't check anything, the city admin takes care of everything".
-- Shops and riders type their details as they like; the city admin reviews them before approval.
-- Only the login mobile number (10 digits, it is also how riders / the city team call) stays checked.
ALTER TABLE shops ALTER COLUMN pincode DROP NOT NULL;
ALTER TABLE shops DROP CONSTRAINT IF EXISTS shops_pincode_check;
ALTER TABLE agents DROP CONSTRAINT IF EXISTS agents_aadhaar_last4_check;
