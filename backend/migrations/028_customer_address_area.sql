-- Customer addresses without a map: the customer picks city → area and types the house address;
-- the phone's location is taken in the background. If it is missing or far off, the area's point is used
-- (pin_exact = false) and the rider is told to call the customer for the exact house.
ALTER TABLE customer_addresses ADD COLUMN IF NOT EXISTS area_id INT REFERENCES areas(id) ON DELETE SET NULL;
ALTER TABLE customer_addresses ADD COLUMN IF NOT EXISTS pin_exact BOOLEAN NOT NULL DEFAULT TRUE;   -- older addresses were pinned on a map
ALTER TABLE customer_addresses ADD COLUMN IF NOT EXISTS pin_accuracy_m INT;

-- every order (cart, combined, daily plan) copies the address; add "exact?" and the area name to that copy
CREATE OR REPLACE FUNCTION fn_order_address_pin() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a RECORD;
BEGIN
  IF NEW.address ? 'pin_exact' THEN RETURN NEW; END IF;
  SELECT ca.pin_exact, ar.name AS area INTO a
    FROM customer_addresses ca LEFT JOIN areas ar ON ar.id = ca.area_id
   WHERE ca.customer_id = NEW.customer_id AND ca.lat = NEW.drop_lat AND ca.lng = NEW.drop_lng AND ca.line1 = NEW.address->>'line1'
   ORDER BY ca.deleted_at IS NULL DESC, ca.id DESC LIMIT 1;
  IF FOUND THEN
    NEW.address := NEW.address || jsonb_build_object('pin_exact', a.pin_exact) || CASE WHEN a.area IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('area', a.area) END;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_order_address_pin ON orders;
CREATE TRIGGER trg_order_address_pin BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION fn_order_address_pin();
