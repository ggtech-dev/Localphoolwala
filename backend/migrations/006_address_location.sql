-- Exact delivery location (GPS pin shared by the customer at checkout).
-- Orders keep it inside orders.address (JSONB: latitude, longitude, location_accuracy_m);
-- saved addresses keep it in these columns so the next order reuses it.
ALTER TABLE addresses
  ADD COLUMN IF NOT EXISTS latitude            NUMERIC(9,6),
  ADD COLUMN IF NOT EXISTS longitude           NUMERIC(9,6),
  ADD COLUMN IF NOT EXISTS location_accuracy_m INT;

ALTER TABLE addresses DROP CONSTRAINT IF EXISTS addresses_location_pair;
ALTER TABLE addresses ADD CONSTRAINT addresses_location_pair CHECK (
  (latitude IS NULL AND longitude IS NULL)
  OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
);
