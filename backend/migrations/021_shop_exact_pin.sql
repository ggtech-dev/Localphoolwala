-- Exact shop position for riders (Dec 18, 2026)
-- Shops pick an AREA at sign-up (no map). Standing in the shop, the owner can tap "I am at my shop — save exact
-- location" once; the phone's GPS then becomes the shop position (pin_at set). Riders' "Navigate" goes to it.
-- Until then the shop sits at its area's position and riders' Navigate searches the shop name + address.
-- Moving an area (city admin) only moves shops that have no exact pin.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS pin_at TIMESTAMPTZ;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS pin_accuracy_m INT;
