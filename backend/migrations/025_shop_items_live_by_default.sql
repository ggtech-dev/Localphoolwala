-- "Open everything by default": a shop's own items, prices and photos are live straight away.
-- The city admin checks new / changed items afterwards and can hide an item or remove a photo (with a note).
-- Items waiting since migration 023 go live now; they stay on the admin's "to check" list (submitted_at set, not yet reviewed).
UPDATE shop_products SET review_status = 'approved', updated_at = now() WHERE review_status = 'pending';
UPDATE shop_products SET photo_status = 'approved', updated_at = now() WHERE photo_status = 'pending';
-- quick lookup of the admin's "to check" list
CREATE INDEX IF NOT EXISTS shop_products_to_check ON shop_products (submitted_at) WHERE submitted_at IS NOT NULL;
