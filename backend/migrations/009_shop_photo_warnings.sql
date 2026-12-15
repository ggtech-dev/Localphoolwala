-- City admin checks each shop's item photos and can WARN a shop about a bad photo
-- (damaged / wilted flowers, blurry, wrong flower, internet picture).
-- A warned photo is hidden from customers until the shop uploads a fresh one; a new upload clears the warning.
ALTER TABLE shop_products
  ADD COLUMN IF NOT EXISTS photo_warning    TEXT CHECK (photo_warning IS NULL OR length(photo_warning) BETWEEN 3 AND 300),
  ADD COLUMN IF NOT EXISTS photo_warned_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS photo_warned_by  INT REFERENCES admins(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION fn_shop_photo_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.photo_url IS DISTINCT FROM OLD.photo_url THEN
    NEW.photo_warning := NULL; NEW.photo_warned_at := NULL; NEW.photo_warned_by := NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_shop_photo_changed ON shop_products;
CREATE TRIGGER trg_shop_photo_changed BEFORE UPDATE OF photo_url ON shop_products
  FOR EACH ROW EXECUTE FUNCTION fn_shop_photo_changed();
