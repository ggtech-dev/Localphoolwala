-- Each shop can show its OWN photo of an item (flowers differ shop to shop and day to day).
-- Home page / lists keep the general catalogue photo; the product page shows each shop's photo.
ALTER TABLE shop_products
  ADD COLUMN IF NOT EXISTS photo_url TEXT CHECK (photo_url IS NULL OR photo_url ~ '^/uploads/public/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  ADD COLUMN IF NOT EXISTS photo_at  TIMESTAMPTZ;

COMMENT ON COLUMN shop_products.photo_url IS 'The shop''s own photo of this item (uploaded in the Shop app → Menu). NULL = no photo yet.';
COMMENT ON COLUMN shop_products.photo_at IS 'When the shop last uploaded the photo (shown to customers as "photo from today / 3 days ago").';
