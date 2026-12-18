-- Shop items go live only after the city admin approves them (user decision, Dec 18, 2026)
--
-- * A shop adds an item with ITS OWN price and photo -> review_status 'pending' -> the city admin checks the price and
--   photo and approves -> customers see it. Rejected items stay off with the admin's note.
-- * A new or changed photo of an approved item waits for approval too (photo_status 'pending'); until then customers
--   see the sample photo. Price / stock / on-off changes of an approved item stay instant (flower prices move daily).
-- * No MRP limit any more: the admin checks prices. Items already on menus stay approved.
-- * Every shop type (flowers, fruits, pooja) can ask for an item that is not in the list.

ALTER TABLE shop_products ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'approved'
  CHECK (review_status IN ('pending', 'approved', 'rejected'));
ALTER TABLE shop_products ADD COLUMN IF NOT EXISTS review_note TEXT;
ALTER TABLE shop_products ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
ALTER TABLE shop_products ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE shop_products ADD COLUMN IF NOT EXISTS reviewed_by INT REFERENCES admins(id) ON DELETE SET NULL;
ALTER TABLE shop_products ADD COLUMN IF NOT EXISTS photo_status TEXT NOT NULL DEFAULT 'approved'
  CHECK (photo_status IN ('pending', 'approved'));
CREATE INDEX IF NOT EXISTS shop_products_review_idx ON shop_products (shop_id) WHERE review_status = 'pending' OR photo_status = 'pending';

-- no MRP limit (the admin checks prices)
DROP TRIGGER IF EXISTS trg_shop_price_within_mrp ON shop_products;
ALTER TABLE product_requests DROP CONSTRAINT IF EXISTS product_requests_check;
ALTER TABLE product_requests DROP CONSTRAINT IF EXISTS product_requests_mrp_check;
ALTER TABLE product_requests ALTER COLUMN mrp DROP NOT NULL;
ALTER TABLE product_requests ADD CONSTRAINT product_requests_mrp_check CHECK (mrp IS NULL OR (mrp > 0 AND mrp <= 100000));
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_suggested_within_mrp;

-- the cart only sells approved items
CREATE OR REPLACE FUNCTION fn_quote(p_shop_id integer, p_items jsonb, p_lat numeric, p_lng numeric)
 RETURNS jsonb LANGUAGE plpgsql STABLE AS $function$
DECLARE
  s RECORD; f RECORD; r RECORD;
  v_lines JSONB := '[]';
  v_items_total NUMERIC := 0;
  v_distance NUMERIC;
  v_count INT := 0;
  v_fee NUMERIC;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Your cart is empty' USING ERRCODE = 'PW400';
  END IF;
  SELECT * INTO s FROM shops WHERE id = p_shop_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shop not found' USING ERRCODE = 'PW404'; END IF;
  SELECT * INTO f FROM franchises WHERE id = s.franchise_id;
  IF NOT fn_shop_accepting(p_shop_id) THEN
    RAISE EXCEPTION '% is not taking orders right now', s.shop_name USING ERRCODE = 'PW400';
  END IF;
  v_distance := fn_distance_km(s.lat, s.lng, p_lat, p_lng);
  IF v_distance > f.shop_radius_km THEN
    RAISE EXCEPTION '% does not deliver to this address (% km away, limit % km)', s.shop_name, v_distance, f.shop_radius_km
      USING ERRCODE = 'PW400';
  END IF;
  FOR r IN
    WITH req AS (
      SELECT (e->>'product_id')::int AS product_id, sum((e->>'quantity')::int) AS quantity
        FROM jsonb_array_elements(p_items) e GROUP BY 1
    )
    SELECT req.product_id, req.quantity, p.name, p.unit_label, p.unit_grams, p.max_qty, p.is_active,
           sp.price, sp.stock_qty, sp.is_available, (sp.shop_id IS NOT NULL AND sp.review_status = 'approved') AS listed
      FROM req
      LEFT JOIN products p ON p.id = req.product_id
      LEFT JOIN shop_products sp ON sp.shop_id = p_shop_id AND sp.product_id = req.product_id
     ORDER BY req.product_id
  LOOP
    IF r.name IS NULL OR NOT r.is_active OR NOT r.listed THEN
      RAISE EXCEPTION 'An item in your cart is not sold by % any more', s.shop_name USING ERRCODE = 'PW400';
    END IF;
    IF r.quantity IS NULL OR r.quantity <= 0 THEN
      RAISE EXCEPTION 'Quantity for % must be at least 1', r.name USING ERRCODE = 'PW400';
    END IF;
    IF r.quantity > r.max_qty THEN
      RAISE EXCEPTION 'You can order at most % of %', r.max_qty, r.name USING ERRCODE = 'PW400';
    END IF;
    IF NOT r.is_available THEN
      RAISE EXCEPTION '% is turned off at %', r.name, s.shop_name USING ERRCODE = 'PW400';
    END IF;
    v_items_total := v_items_total + r.price * r.quantity;
    v_count := v_count + 1;
    v_lines := v_lines || jsonb_build_object(
      'product_id', r.product_id, 'name', r.name, 'unit_label', r.unit_label, 'unit_grams', r.unit_grams,
      'unit_price', r.price, 'quantity', r.quantity, 'line_total', r.price * r.quantity);
  END LOOP;
  v_fee := fn_delivery_fee(f.delivery_fee_slabs, f.delivery_fee, v_items_total);
  RETURN jsonb_build_object(
    'shop_id', s.id, 'shop_name', s.shop_name, 'franchise_id', f.id,
    'distance_km', v_distance, 'eta_minutes', fn_eta_minutes(s.prep_minutes, v_distance),
    'lines', v_lines, 'item_count', v_count,
    'items_total', v_items_total, 'delivery_fee', v_fee, 'total', v_items_total + v_fee,
    'delivery_fee_slabs', f.delivery_fee_slabs,
    'min_order_amount', f.min_order_amount,
    'below_minimum', v_items_total < f.min_order_amount);
END $function$;

-- new items: any shop type asks for its own department; MRP optional, no price rule
CREATE OR REPLACE FUNCTION fn_request_product(p_shop_id integer, p_name text, p_name_te text, p_category_id integer, p_sell_unit text, p_unit_label text, p_mrp numeric, p_price numeric, p_stock integer, p_photo_url text, p_note text)
 RETURNS integer LANGUAGE plpgsql AS $function$
DECLARE s RECORD; v_id INT; v_name TEXT := trim(regexp_replace(COALESCE(p_name, ''), '\s+', ' ', 'g'));
BEGIN
  SELECT * INTO s FROM shops WHERE id = p_shop_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shop not found' USING ERRCODE = 'PW404'; END IF;
  IF s.status IN ('rejected', 'suspended') THEN RAISE EXCEPTION 'Your shop is %', s.status USING ERRCODE = 'PW403'; END IF;
  IF length(v_name) < 2 THEN RAISE EXCEPTION 'Give the item a name' USING ERRCODE = 'PW400'; END IF;
  IF p_category_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM categories WHERE id = p_category_id AND department = s.shop_type) THEN
    p_category_id := NULL;   -- the admin picks the category
  END IF;
  IF EXISTS (SELECT 1 FROM product_requests WHERE shop_id = p_shop_id AND status = 'requested' AND lower(name) = lower(v_name)) THEN
    RAISE EXCEPTION 'You have already asked for %: the city team will reply soon', v_name USING ERRCODE = 'PW409';
  END IF;
  INSERT INTO product_requests (shop_id, franchise_id, name, name_te, category_id, sell_unit, unit_label, mrp, price, stock_qty, photo_url, note)
  VALUES (p_shop_id, s.franchise_id, v_name, NULLIF(trim(p_name_te), ''), p_category_id, COALESCE(p_sell_unit, 'piece'), COALESCE(NULLIF(trim(p_unit_label), ''), '1 piece'),
          p_mrp, p_price, COALESCE(p_stock, 10), p_photo_url, NULLIF(trim(p_note), ''))
  RETURNING id INTO v_id;
  RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION fn_approve_product_request(p_request_id integer, p_admin_id integer, p_name text, p_name_te text, p_category_id integer, p_mrp numeric, p_existing_product_id integer)
 RETURNS integer LANGUAGE plpgsql AS $function$
DECLARE r product_requests; v_pid INT; v_mrp NUMERIC; v_cat INT; v_dept TEXT;
BEGIN
  SELECT * INTO r FROM product_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM admins WHERE id = p_admin_id AND franchise_id = r.franchise_id AND is_active) THEN
    RAISE EXCEPTION 'Request not found' USING ERRCODE = 'PW404';
  END IF;
  IF r.status <> 'requested' THEN RAISE EXCEPTION 'This request is already %', r.status USING ERRCODE = 'PW409'; END IF;
  SELECT shop_type INTO v_dept FROM shops WHERE id = r.shop_id;
  IF p_existing_product_id IS NOT NULL THEN
    SELECT id INTO v_pid FROM products WHERE id = p_existing_product_id AND department = v_dept AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active item of this shop''s kind' USING ERRCODE = 'PW400'; END IF;
  ELSE
    v_mrp := COALESCE(p_mrp, r.mrp);
    v_cat := COALESCE(p_category_id, r.category_id);
    IF v_cat IS NOT NULL AND NOT EXISTS (SELECT 1 FROM categories WHERE id = v_cat AND department = v_dept) THEN
      RAISE EXCEPTION 'Choose a category of this shop''s kind' USING ERRCODE = 'PW400';
    END IF;
    IF EXISTS (SELECT 1 FROM products WHERE department = v_dept AND is_active AND lower(name) = lower(trim(COALESCE(p_name, r.name)))) THEN
      RAISE EXCEPTION '% is already in the list: approve it as that item instead', trim(COALESCE(p_name, r.name)) USING ERRCODE = 'PW409';
    END IF;
    INSERT INTO products (slug, name, name_te, sell_unit, unit_label, suggested_price, mrp, max_qty, image_url, sort_order, department)
    VALUES (v_dept || '-req-' || r.id, trim(COALESCE(p_name, r.name)), NULLIF(trim(COALESCE(p_name_te, r.name_te)), ''), r.sell_unit, r.unit_label,
            r.price, v_mrp, 50, r.photo_url, 3000, v_dept)
    RETURNING id INTO v_pid;
    IF v_cat IS NOT NULL THEN INSERT INTO product_categories (product_id, category_id) VALUES (v_pid, v_cat); END IF;
  END IF;
  -- approved together with the request: live on the shop's menu at the shop's price and photo
  INSERT INTO shop_products (shop_id, product_id, price, stock_qty, is_available, photo_url, photo_at, review_status, photo_status, reviewed_at, reviewed_by, submitted_at)
  VALUES (r.shop_id, v_pid, r.price, r.stock_qty, TRUE, r.photo_url, CASE WHEN r.photo_url IS NULL THEN NULL ELSE now() END,
          'approved', 'approved', now(), p_admin_id, r.created_at)
  ON CONFLICT (shop_id, product_id) DO UPDATE SET review_status = 'approved', reviewed_at = now(), reviewed_by = p_admin_id;
  UPDATE product_requests SET status = 'approved', product_id = v_pid, reviewed_by = p_admin_id, reviewed_at = now() WHERE id = r.id;
  RETURN v_pid;
END $function$;
