-- 017: Pooja stores + combined orders (one customer, one rider, up to 3 shops)
--
-- POOJA STORES
--  * a third kind of shop and department: 'pooja' (kumkum, camphor, oil, lamps, idols, ready vratham kits ...)
--  * flower shops sell only flowers, fruit shops only fruits, pooja stores only pooja items (same trigger as before)
--  * every pooja item has an MRP: a store may not ask more than it
--  * an item that is not in the list is REQUESTED by the store; the city admin approves it (it then joins the
--    common list, so every pooja store can sell it) or rejects it with a reason. Nothing shows to customers before approval.
--
-- COMBINED ORDERS
--  * one checkout with items from 2–3 shops (flowers + pooja + fruits) makes one order PER SHOP, joined by order_groups.
--    Each shop still accepts / packs / gets paid for its own part, exactly as before.
--  * all parts share the address, payment method and delivery OTP; one rider collects from every shop and delivers once
--  * the delivery charge is worked out on the whole basket and charged once, on the "lead" part (the biggest);
--    the rider's pay is on the lead part too. Other parts carry no delivery charge and no rider pay.
--  * riders are offered the lead part only after every shop has accepted; the rider who takes it gets every part
--  * if a shop rejects / times out, the rest of the order goes ahead: the charge is worked out again on what is left
--  * the customer can cancel the whole order only while no shop has accepted it
--  * locking: every function locks the group row first (fn_lock_order), then the order rows, so two parts never deadlock

-- ---------------------------------------------------------------------------
-- 1. Pooja department
-- ---------------------------------------------------------------------------
ALTER TABLE categories DROP CONSTRAINT categories_department_check;
ALTER TABLE categories ADD CONSTRAINT categories_department_check CHECK (department IN ('flowers','fruits','pooja'));
ALTER TABLE products DROP CONSTRAINT products_department_check;
ALTER TABLE products ADD CONSTRAINT products_department_check CHECK (department IN ('flowers','fruits','pooja'));
ALTER TABLE shops DROP CONSTRAINT shops_shop_type_check;
ALTER TABLE shops ADD CONSTRAINT shops_shop_type_check CHECK (shop_type IN ('flowers','fruits','pooja'));

ALTER TABLE products ADD COLUMN mrp NUMERIC(10,2) CHECK (mrp IS NULL OR mrp > 0);
ALTER TABLE products ADD CONSTRAINT products_suggested_within_mrp CHECK (mrp IS NULL OR suggested_price IS NULL OR suggested_price <= mrp);
COMMENT ON COLUMN products.mrp IS 'Highest price a shop may ask (pooja items). NULL = no limit.';

CREATE OR REPLACE FUNCTION fn_shop_product_type() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_type TEXT; v_dept TEXT;
BEGIN
  SELECT shop_type INTO v_type FROM shops WHERE id = NEW.shop_id;
  SELECT department INTO v_dept FROM products WHERE id = NEW.product_id;
  IF v_type IS DISTINCT FROM v_dept THEN
    RAISE EXCEPTION '%', CASE v_type WHEN 'fruits' THEN 'This is a fruits shop: only fruits can be added to the menu'
                                     WHEN 'pooja' THEN 'This is a pooja store: only pooja items can be added to the menu'
                                     ELSE 'This is a flower shop: only flowers can be added to the menu' END
      USING ERRCODE = 'PW400';
  END IF;
  RETURN NEW;
END $$;

-- A shop's price can never be above the item's MRP
CREATE FUNCTION fn_shop_price_within_mrp() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_mrp NUMERIC; v_name TEXT;
BEGIN
  SELECT mrp, name INTO v_mrp, v_name FROM products WHERE id = NEW.product_id;
  IF v_mrp IS NOT NULL AND NEW.price > v_mrp THEN
    RAISE EXCEPTION 'The price of % cannot be more than its MRP ₹%', v_name, v_mrp USING ERRCODE = 'PW400';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_shop_price_within_mrp BEFORE INSERT OR UPDATE OF price, product_id ON shop_products
  FOR EACH ROW EXECUTE FUNCTION fn_shop_price_within_mrp();

-- ---------------------------------------------------------------------------
-- 2. New-item requests from pooja stores → city admin
-- ---------------------------------------------------------------------------
CREATE TABLE product_requests (
  id            SERIAL PRIMARY KEY,
  shop_id       INT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  franchise_id  INT NOT NULL REFERENCES franchises(id),
  name          TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 80),
  name_te       TEXT CHECK (name_te IS NULL OR length(name_te) <= 80),
  category_id   INT REFERENCES categories(id) ON DELETE SET NULL,
  sell_unit     TEXT NOT NULL DEFAULT 'piece' CHECK (sell_unit IN ('piece','pack','box','set','bunch','dozen')),
  unit_label    TEXT NOT NULL CHECK (length(trim(unit_label)) BETWEEN 1 AND 40),
  mrp           NUMERIC(10,2) NOT NULL CHECK (mrp > 0 AND mrp <= 100000),
  price         NUMERIC(10,2) NOT NULL CHECK (price > 0),
  stock_qty     INT NOT NULL DEFAULT 10 CHECK (stock_qty BETWEEN 0 AND 100000),
  photo_url     TEXT CHECK (photo_url IS NULL OR photo_url ~ '^/uploads/public/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  note          TEXT CHECK (note IS NULL OR length(note) <= 300),
  status        TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected')),
  reason        TEXT,
  product_id    INT REFERENCES products(id) ON DELETE SET NULL,
  reviewed_by   INT REFERENCES admins(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (price <= mrp),
  CHECK (status <> 'rejected' OR reason IS NOT NULL)
);
CREATE INDEX idx_product_requests_city ON product_requests (franchise_id, status, created_at);
CREATE INDEX idx_product_requests_shop ON product_requests (shop_id, created_at DESC);

CREATE FUNCTION fn_request_product(p_shop_id INT, p_name TEXT, p_name_te TEXT, p_category_id INT, p_sell_unit TEXT,
                                   p_unit_label TEXT, p_mrp NUMERIC, p_price NUMERIC, p_stock INT, p_photo_url TEXT, p_note TEXT)
RETURNS INT LANGUAGE plpgsql AS $$
DECLARE s RECORD; v_id INT; v_name TEXT := trim(regexp_replace(COALESCE(p_name, ''), '\s+', ' ', 'g'));
BEGIN
  SELECT * INTO s FROM shops WHERE id = p_shop_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shop not found' USING ERRCODE = 'PW404'; END IF;
  IF s.shop_type <> 'pooja' THEN RAISE EXCEPTION 'Only pooja stores can ask for new items' USING ERRCODE = 'PW403'; END IF;
  IF s.status IN ('rejected', 'suspended') THEN RAISE EXCEPTION 'Your shop is %', s.status USING ERRCODE = 'PW403'; END IF;
  IF length(v_name) < 2 THEN RAISE EXCEPTION 'Give the item a name' USING ERRCODE = 'PW400'; END IF;
  IF p_price > p_mrp THEN RAISE EXCEPTION 'Your price cannot be more than the MRP' USING ERRCODE = 'PW400'; END IF;
  IF p_category_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM categories WHERE id = p_category_id AND department = 'pooja') THEN
    RAISE EXCEPTION 'Choose a pooja category' USING ERRCODE = 'PW400';
  END IF;
  IF EXISTS (SELECT 1 FROM products WHERE department = 'pooja' AND is_active AND lower(name) = lower(v_name)) THEN
    RAISE EXCEPTION '% is already in the list: search for it and add it to your menu', v_name USING ERRCODE = 'PW409';
  END IF;
  IF EXISTS (SELECT 1 FROM product_requests WHERE shop_id = p_shop_id AND status = 'requested' AND lower(name) = lower(v_name)) THEN
    RAISE EXCEPTION 'You have already asked for %: the city team will reply soon', v_name USING ERRCODE = 'PW409';
  END IF;
  IF (SELECT count(*) FROM product_requests WHERE shop_id = p_shop_id AND status = 'requested') >= 20 THEN
    RAISE EXCEPTION 'You have 20 items waiting for approval. Ask the city team to review them first.' USING ERRCODE = 'PW409';
  END IF;
  INSERT INTO product_requests (shop_id, franchise_id, name, name_te, category_id, sell_unit, unit_label, mrp, price, stock_qty, photo_url, note)
  VALUES (p_shop_id, s.franchise_id, v_name, NULLIF(trim(p_name_te), ''), p_category_id, p_sell_unit, trim(p_unit_label),
          p_mrp, p_price, p_stock, p_photo_url, NULLIF(trim(p_note), ''))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Approve: the item joins the common pooja list (every pooja store can then sell it) and goes on the requesting store's menu.
-- p_existing_product_id: the item is really one that is already in the list → just put that one on the store's menu.
-- p_name / p_name_te / p_category_id / p_mrp: the admin may tidy the details while approving (NULL = keep the store's).
CREATE FUNCTION fn_approve_product_request(p_request_id INT, p_admin_id INT, p_name TEXT, p_name_te TEXT, p_category_id INT,
                                           p_mrp NUMERIC, p_existing_product_id INT)
RETURNS INT LANGUAGE plpgsql AS $$
DECLARE r product_requests; v_pid INT; v_mrp NUMERIC; v_cat INT;
BEGIN
  SELECT * INTO r FROM product_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM admins WHERE id = p_admin_id AND franchise_id = r.franchise_id AND is_active) THEN
    RAISE EXCEPTION 'Request not found' USING ERRCODE = 'PW404';
  END IF;
  IF r.status <> 'requested' THEN RAISE EXCEPTION 'This request is already %', r.status USING ERRCODE = 'PW409'; END IF;
  IF p_existing_product_id IS NOT NULL THEN
    SELECT id, mrp INTO v_pid, v_mrp FROM products WHERE id = p_existing_product_id AND department = 'pooja' AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active pooja item' USING ERRCODE = 'PW400'; END IF;
  ELSE
    v_mrp := COALESCE(p_mrp, r.mrp);
    v_cat := COALESCE(p_category_id, r.category_id);
    IF v_cat IS NOT NULL AND NOT EXISTS (SELECT 1 FROM categories WHERE id = v_cat AND department = 'pooja') THEN
      RAISE EXCEPTION 'Choose a pooja category' USING ERRCODE = 'PW400';
    END IF;
    IF EXISTS (SELECT 1 FROM products WHERE department = 'pooja' AND is_active AND lower(name) = lower(trim(COALESCE(p_name, r.name)))) THEN
      RAISE EXCEPTION '% is already in the list: approve it as that item instead', trim(COALESCE(p_name, r.name)) USING ERRCODE = 'PW409';
    END IF;
    INSERT INTO products (slug, name, name_te, sell_unit, unit_label, suggested_price, mrp, max_qty, image_url, sort_order, department)
    VALUES ('pooja-req-' || r.id, trim(COALESCE(p_name, r.name)), NULLIF(trim(COALESCE(p_name_te, r.name_te)), ''), r.sell_unit, r.unit_label,
            LEAST(r.price, v_mrp), v_mrp, 10, r.photo_url, 3000, 'pooja')
    RETURNING id INTO v_pid;
    IF v_cat IS NOT NULL THEN INSERT INTO product_categories (product_id, category_id) VALUES (v_pid, v_cat); END IF;
  END IF;
  INSERT INTO shop_products (shop_id, product_id, price, stock_qty, is_available, photo_url, photo_at)
  VALUES (r.shop_id, v_pid, CASE WHEN v_mrp IS NULL THEN r.price ELSE LEAST(r.price, v_mrp) END, r.stock_qty, TRUE,
          r.photo_url, CASE WHEN r.photo_url IS NULL THEN NULL ELSE now() END)
  ON CONFLICT (shop_id, product_id) DO NOTHING;
  UPDATE product_requests SET status = 'approved', product_id = v_pid, reviewed_by = p_admin_id, reviewed_at = now() WHERE id = r.id;
  RETURN v_pid;
END $$;

CREATE FUNCTION fn_reject_product_request(p_request_id INT, p_admin_id INT, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r product_requests;
BEGIN
  IF COALESCE(trim(p_reason), '') = '' THEN RAISE EXCEPTION 'Please give a reason' USING ERRCODE = 'PW400'; END IF;
  SELECT * INTO r FROM product_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM admins WHERE id = p_admin_id AND franchise_id = r.franchise_id AND is_active) THEN
    RAISE EXCEPTION 'Request not found' USING ERRCODE = 'PW404';
  END IF;
  IF r.status <> 'requested' THEN RAISE EXCEPTION 'This request is already %', r.status USING ERRCODE = 'PW409'; END IF;
  UPDATE product_requests SET status = 'rejected', reason = trim(p_reason), reviewed_by = p_admin_id, reviewed_at = now() WHERE id = r.id;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Combined orders
-- ---------------------------------------------------------------------------
INSERT INTO platform_settings (key, value, description) VALUES
  ('group_max_shops', '3', 'A combined order (one rider) can have items from at most this many shops'),
  ('group_max_spread_km', '4', 'Shops in one combined order must be within this distance (km) of each other')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE order_groups (
  id             SERIAL PRIMARY KEY,
  franchise_id   INT NOT NULL REFERENCES franchises(id),
  customer_id    INT NOT NULL REFERENCES customers(id),
  lead_order_id  INT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE orders ADD COLUMN group_id INT REFERENCES order_groups(id) ON DELETE SET NULL;
ALTER TABLE order_groups ADD CONSTRAINT order_groups_lead_fkey FOREIGN KEY (lead_order_id) REFERENCES orders(id) ON DELETE SET NULL;
CREATE INDEX idx_orders_group ON orders (group_id) WHERE group_id IS NOT NULL;
CREATE INDEX idx_order_groups_customer ON order_groups (customer_id, created_at DESC);
COMMENT ON TABLE order_groups IS 'One checkout with items from several shops: one order per shop, one rider, one delivery charge (on the lead order).';

-- Lock an order; for a combined order the group row is locked FIRST, so every part is changed one transaction at a time.
CREATE OR REPLACE FUNCTION fn_lock_order(p_order_id INT) RETURNS orders LANGUAGE plpgsql AS $$
DECLARE o orders; v_group INT;
BEGIN
  SELECT group_id INTO v_group FROM orders WHERE id = p_order_id;
  IF v_group IS NOT NULL THEN PERFORM 1 FROM order_groups WHERE id = v_group FOR NO KEY UPDATE; END IF;
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
  RETURN o;
END $$;

-- Put new money numbers on one order (delivery charge and rider pay), using the percentages saved on the order.
CREATE FUNCTION fn_order_reprice(p_order_id INT, p_fee NUMERIC, p_agent_payout NUMERIC) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders; m RECORD;
BEGIN
  SELECT * INTO o FROM orders WHERE id = p_order_id;
  SELECT * INTO m FROM fn_money_split(o.items_total, p_fee, p_agent_payout, o.commission_pct, o.franchise_share_pct, o.delivery_fee_to);
  UPDATE orders SET delivery_fee = p_fee, total = o.items_total + p_fee,
                    commission_amount = m.commission_amount, shop_earning = m.shop_earning, agent_earning = m.agent_earning,
                    platform_income = m.platform_income, franchise_earning = m.franchise_earning, hq_earning = m.hq_earning,
                    updated_at = now()
   WHERE id = p_order_id;
END $$;

-- Price a basket from one or more shops for one address, exactly as fn_place_group will charge it.
-- p_carts: [{"shop_id": 1, "items": [{"product_id": 5, "quantity": 2}]}, ...]
CREATE FUNCTION fn_quote_cart(p_carts JSONB, p_lat NUMERIC, p_lng NUMERIC) RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
DECLARE
  c JSONB; q JSONB; f RECORD;
  v_quotes JSONB := '[]'; v_total NUMERIC := 0; v_fee NUMERIC; v_franchise INT; v_n INT; v_spread NUMERIC := 0;
  v_max INT := COALESCE(fn_setting_int('group_max_shops'), 3);
  v_max_km INT := COALESCE(fn_setting_int('group_max_spread_km'), 4);
  v_lead INT; v_lead_total NUMERIC := -1; v_eta INT := 0;
BEGIN
  IF p_carts IS NULL OR jsonb_typeof(p_carts) <> 'array' OR jsonb_array_length(p_carts) = 0 THEN
    RAISE EXCEPTION 'Your cart is empty' USING ERRCODE = 'PW400';
  END IF;
  v_n := jsonb_array_length(p_carts);
  IF v_n > v_max THEN
    RAISE EXCEPTION 'One order can have items from at most % shops', v_max USING ERRCODE = 'PW400';
  END IF;
  IF (SELECT count(DISTINCT (e->>'shop_id')::int) FROM jsonb_array_elements(p_carts) e) <> v_n THEN
    RAISE EXCEPTION 'Each shop can appear only once in the cart' USING ERRCODE = 'PW400';
  END IF;
  IF (SELECT count(DISTINCT franchise_id) FROM shops WHERE id IN (SELECT (e->>'shop_id')::int FROM jsonb_array_elements(p_carts) e)) > 1 THEN
    RAISE EXCEPTION 'These shops are in different cities: order from one city at a time' USING ERRCODE = 'PW400';
  END IF;
  SELECT max(fn_distance_km(a.lat, a.lng, b.lat, b.lng)) INTO v_spread
    FROM shops a JOIN shops b ON a.id < b.id
   WHERE a.id IN (SELECT (e->>'shop_id')::int FROM jsonb_array_elements(p_carts) e)
     AND b.id IN (SELECT (e->>'shop_id')::int FROM jsonb_array_elements(p_carts) e);
  IF COALESCE(v_spread, 0) > v_max_km THEN
    RAISE EXCEPTION 'These shops are % km apart, too far for one rider (limit % km). Order from shops closer together.', round(v_spread, 1), v_max_km
      USING ERRCODE = 'PW400';
  END IF;
  FOR c IN SELECT e FROM jsonb_array_elements(p_carts) e ORDER BY (e->>'shop_id')::int LOOP
    q := fn_quote((c->>'shop_id')::int, c->'items', p_lat, p_lng);
    v_franchise := (q->>'franchise_id')::int;
    v_total := v_total + (q->>'items_total')::numeric;
    v_eta := greatest(v_eta, (q->>'eta_minutes')::int);
    IF (q->>'items_total')::numeric > v_lead_total THEN v_lead := (q->>'shop_id')::int; v_lead_total := (q->>'items_total')::numeric; END IF;
    v_quotes := v_quotes || jsonb_build_object('shop_id', q->'shop_id', 'shop_name', q->'shop_name', 'distance_km', q->'distance_km',
                                               'eta_minutes', q->'eta_minutes', 'lines', q->'lines', 'item_count', q->'item_count',
                                               'items_total', q->'items_total');
  END LOOP;
  SELECT * INTO f FROM franchises WHERE id = v_franchise;
  v_fee := fn_delivery_fee(f.delivery_fee_slabs, f.delivery_fee, v_total);
  RETURN jsonb_build_object(
    'shops', v_quotes, 'shop_count', v_n, 'lead_shop_id', v_lead, 'franchise_id', f.id,
    'items_total', v_total, 'delivery_fee', v_fee, 'total', v_total + v_fee,
    -- the rider visits every shop, so allow a few extra minutes per extra shop
    'eta_minutes', v_eta + (v_n - 1) * 5,
    'delivery_fee_slabs', f.delivery_fee_slabs, 'min_order_amount', f.min_order_amount,
    'below_minimum', v_total < f.min_order_amount, 'spread_km', round(COALESCE(v_spread, 0), 2),
    'max_shops', v_max);
END $$;

-- Place a combined order: one order per shop, one group. Returns {group_id, lead_order_id, order_ids}.
CREATE FUNCTION fn_place_group(p_customer_id INT, p_carts JSONB, p_address_id INT, p_payment_method TEXT, p_note TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  c RECORD; a RECORD; f RECORD; m RECORD;
  q JSONB; sq JSONB; line JSONB;
  v_group INT; v_order INT; v_lead_order INT; v_ids INT[] := '{}';
  v_otp TEXT := lpad((floor(random() * 10000))::int::text, 4, '0');
  v_fee NUMERIC; v_payout NUMERIC; v_is_lead BOOLEAN; v_items NUMERIC; v_n INT;
BEGIN
  SELECT * INTO c FROM customers WHERE id = p_customer_id;
  IF NOT FOUND OR NOT c.is_active THEN RAISE EXCEPTION 'Your account is not active' USING ERRCODE = 'PW403'; END IF;
  SELECT * INTO a FROM customer_addresses WHERE id = p_address_id AND customer_id = p_customer_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Please choose a delivery address' USING ERRCODE = 'PW400'; END IF;
  IF p_payment_method NOT IN ('cod', 'upi_on_delivery') THEN RAISE EXCEPTION 'Choose a payment method' USING ERRCODE = 'PW400'; END IF;
  IF p_carts IS NULL OR jsonb_typeof(p_carts) <> 'array' OR jsonb_array_length(p_carts) < 2 THEN
    RAISE EXCEPTION 'A combined order needs items from at least 2 shops' USING ERRCODE = 'PW400';
  END IF;
  -- same lock order as fn_place_order: shops, then their stock rows (shop by shop, product by product)
  PERFORM 1 FROM shops WHERE id IN (SELECT (e->>'shop_id')::int FROM jsonb_array_elements(p_carts) e) ORDER BY id FOR SHARE;
  PERFORM 1 FROM shop_products sp
    JOIN (SELECT (e->>'shop_id')::int AS shop_id, (i->>'product_id')::int AS product_id
            FROM jsonb_array_elements(p_carts) e, jsonb_array_elements(e->'items') i) w
      ON w.shop_id = sp.shop_id AND w.product_id = sp.product_id
   ORDER BY sp.shop_id, sp.product_id
     FOR UPDATE OF sp;
  q := fn_quote_cart(p_carts, a.lat, a.lng);
  IF (q->>'below_minimum')::boolean THEN
    RAISE EXCEPTION 'Minimum order is ₹% (items only)', q->>'min_order_amount' USING ERRCODE = 'PW400';
  END IF;
  SELECT * INTO f FROM franchises WHERE id = (q->>'franchise_id')::int;
  v_n := jsonb_array_length(q->'shops');
  INSERT INTO order_groups (franchise_id, customer_id) VALUES (f.id, c.id) RETURNING id INTO v_group;
  -- lead part first, so it gets the lowest order number
  FOR sq IN SELECT s FROM jsonb_array_elements(q->'shops') s
             ORDER BY ((s->>'shop_id')::int = (q->>'lead_shop_id')::int) DESC, (s->>'shop_id')::int LOOP
    v_is_lead := (sq->>'shop_id')::int = (q->>'lead_shop_id')::int;
    v_items := (sq->>'items_total')::numeric;
    v_fee := CASE WHEN v_is_lead THEN (q->>'delivery_fee')::numeric ELSE 0 END;
    v_payout := CASE WHEN v_is_lead THEN f.agent_payout ELSE 0 END;
    SELECT * INTO m FROM fn_money_split(v_items, v_fee, v_payout, f.commission_pct, f.franchise_share_pct, f.delivery_fee_to);
    INSERT INTO orders (
      order_no, franchise_id, customer_id, shop_id, group_id, address, drop_lat, drop_lng, distance_km,
      items_total, delivery_fee, total, commission_pct, franchise_share_pct, delivery_fee_to,
      commission_amount, shop_earning, agent_earning, platform_income, franchise_earning, hq_earning,
      payment_method, delivery_otp, customer_note)
    VALUES (
      'PW-' || f.code || '-' || nextval('order_no_seq'), f.id, c.id, (sq->>'shop_id')::int, v_group,
      jsonb_build_object('label', a.label, 'contact_name', a.contact_name, 'contact_phone', a.contact_phone,
                         'line1', a.line1, 'landmark', a.landmark, 'city', a.city, 'pincode', a.pincode),
      a.lat, a.lng, (sq->>'distance_km')::numeric,
      v_items, v_fee, v_items + v_fee, f.commission_pct, f.franchise_share_pct, f.delivery_fee_to,
      m.commission_amount, m.shop_earning, m.agent_earning, m.platform_income, m.franchise_earning, m.hq_earning,
      p_payment_method, v_otp, NULLIF(trim(p_note), ''))
    RETURNING id INTO v_order;
    IF v_is_lead THEN v_lead_order := v_order; END IF;
    v_ids := v_ids || v_order;
    FOR line IN SELECT * FROM jsonb_array_elements(sq->'lines') LOOP
      INSERT INTO order_items (order_id, product_id, product_name, unit_label, unit_grams, unit_price, quantity, line_total)
      VALUES (v_order, (line->>'product_id')::int, line->>'name', line->>'unit_label', (line->>'unit_grams')::int,
              (line->>'unit_price')::numeric, (line->>'quantity')::int, (line->>'line_total')::numeric);
      UPDATE shop_products SET stock_qty = stock_qty - (line->>'quantity')::int, updated_at = now()
       WHERE shop_id = (sq->>'shop_id')::int AND product_id = (line->>'product_id')::int;
    END LOOP;
    PERFORM fn_order_event(v_order, 'placed', 'customer', c.id, 'Combined order: ' || v_n || ' shops, one delivery');
  END LOOP;
  UPDATE order_groups SET lead_order_id = v_lead_order WHERE id = v_group;
  RETURN jsonb_build_object('group_id', v_group, 'lead_order_id', v_lead_order, 'order_ids', to_jsonb(v_ids));
END $$;

-- After a part is rejected / cancelled: the lead (delivery charge + rider pay) moves to a part that is still going,
-- the charge is worked out again on what is left, and the rider search starts if every remaining shop has accepted.
CREATE FUNCTION fn_group_settle(p_group_id INT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE g order_groups; f RECORD; v_lead INT; v_total NUMERIC; v_fee NUMERIC; v_old_fee NUMERIC;
BEGIN
  SELECT * INTO g FROM order_groups WHERE id = p_group_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM orders WHERE group_id = g.id AND status NOT IN ('cancelled','rejected')) THEN RETURN; END IF;
  -- money is final once a part is delivered
  IF EXISTS (SELECT 1 FROM orders WHERE group_id = g.id AND status = 'delivered') THEN RETURN; END IF;
  SELECT id INTO v_lead FROM orders WHERE id = g.lead_order_id AND status NOT IN ('cancelled','rejected');
  IF v_lead IS NULL THEN
    SELECT id INTO v_lead FROM orders WHERE group_id = g.id AND status NOT IN ('cancelled','rejected')
     ORDER BY items_total DESC, id LIMIT 1;
  END IF;
  SELECT * INTO f FROM franchises WHERE id = g.franchise_id;
  SELECT sum(items_total) INTO v_total FROM orders WHERE group_id = g.id AND status NOT IN ('cancelled','rejected');
  v_fee := fn_delivery_fee(f.delivery_fee_slabs, f.delivery_fee, v_total);
  SELECT delivery_fee INTO v_old_fee FROM orders WHERE id = v_lead;
  IF v_lead IS DISTINCT FROM g.lead_order_id THEN
    IF g.lead_order_id IS NOT NULL THEN
      PERFORM fn_order_reprice(g.lead_order_id, 0, 0);
      UPDATE dispatch_offers SET status = 'withdrawn', responded_at = now() WHERE order_id = g.lead_order_id AND status = 'offered';
    END IF;
    UPDATE order_groups SET lead_order_id = v_lead WHERE id = g.id;
    PERFORM fn_order_reprice(v_lead, v_fee, f.agent_payout);
    PERFORM fn_order_event(v_lead, 'combined_updated', 'system', NULL, 'This shop''s part now carries the delivery charge ₹' || v_fee);
  ELSIF v_fee IS DISTINCT FROM v_old_fee THEN
    PERFORM fn_order_reprice(v_lead, v_fee, (SELECT agent_earning FROM orders WHERE id = v_lead));
    PERFORM fn_order_event(v_lead, 'combined_updated', 'system', NULL, 'Delivery charge now ₹' || v_fee);
  END IF;
  PERFORM fn_dispatch(v_lead);
END $$;

-- Riders: only the lead part is offered, and only once no shop is still deciding
CREATE OR REPLACE FUNCTION fn_dispatch(p_order_id INT) RETURNS INT LANGUAGE plpgsql AS $$
DECLARE o orders; v_lead INT;
BEGIN
  IF EXISTS (SELECT 1 FROM orders WHERE id = p_order_id AND source = 'price_request') THEN RETURN 0; END IF;
  o := fn_lock_order(p_order_id);
  IF o.group_id IS NULL THEN RETURN fn_dispatch_auto(p_order_id); END IF;
  SELECT lead_order_id INTO v_lead FROM order_groups WHERE id = o.group_id;
  IF EXISTS (SELECT 1 FROM orders WHERE group_id = o.group_id AND status = 'placed') THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM orders WHERE group_id = o.group_id AND agent_id IS NOT NULL AND status NOT IN ('cancelled','rejected')) THEN RETURN 0; END IF;
  RETURN fn_dispatch_auto(v_lead);
END $$;

-- The rider of a combined order gets every part that is still going
CREATE FUNCTION fn_group_assign(p_order_id INT, p_agent_id INT, p_actor_type TEXT, p_actor_id INT, p_note TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r RECORD; v_group INT;
BEGIN
  SELECT group_id INTO v_group FROM orders WHERE id = p_order_id;
  IF v_group IS NULL THEN RETURN; END IF;
  FOR r IN SELECT id FROM orders WHERE group_id = v_group AND id <> p_order_id AND agent_id IS NULL
              AND status NOT IN ('cancelled','rejected','delivered') ORDER BY id FOR NO KEY UPDATE LOOP
    UPDATE orders SET agent_id = p_agent_id, assigned_at = now(), dispatch_status = 'assigned', updated_at = now() WHERE id = r.id;
    PERFORM fn_order_event(r.id, 'partner_assigned', p_actor_type, p_actor_id, p_note);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION fn_agent_accept_offer(p_order_id INT, p_agent_id INT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders; a RECORD; d RECORD;
BEGIN
  o := fn_lock_order(p_order_id);
  IF o.agent_id = p_agent_id THEN RETURN; END IF;               -- double tap: already yours
  IF o.agent_id IS NOT NULL THEN
    RAISE EXCEPTION 'Another partner already took this order' USING ERRCODE = 'PW409';
  END IF;
  IF o.status NOT IN ('accepted', 'ready') THEN
    RAISE EXCEPTION 'This order is no longer available' USING ERRCODE = 'PW409';
  END IF;
  SELECT * INTO d FROM dispatch_offers WHERE order_id = o.id AND agent_id = p_agent_id FOR UPDATE;
  IF NOT FOUND OR d.status <> 'offered' OR d.expires_at <= now() THEN
    RAISE EXCEPTION 'This offer has expired' USING ERRCODE = 'PW409';
  END IF;
  SELECT * INTO a FROM agents WHERE id = p_agent_id FOR NO KEY UPDATE;
  IF a.status <> 'approved' OR NOT a.is_online THEN
    RAISE EXCEPTION 'Go online to accept orders' USING ERRCODE = 'PW403';
  END IF;
  IF EXISTS (SELECT 1 FROM orders WHERE agent_id = p_agent_id AND status IN ('accepted','ready','picked_up')) THEN
    RAISE EXCEPTION 'Finish your current delivery first' USING ERRCODE = 'PW409';
  END IF;
  UPDATE orders SET agent_id = p_agent_id, assigned_at = now(), dispatch_status = 'assigned', updated_at = now() WHERE id = o.id;
  UPDATE dispatch_offers SET status = 'accepted', responded_at = now() WHERE id = d.id;
  PERFORM fn_withdraw_offers(o.id, p_agent_id);
  PERFORM fn_order_event(o.id, 'partner_assigned', 'agent', p_agent_id, a.name);
  PERFORM fn_group_assign(o.id, p_agent_id, 'agent', p_agent_id, a.name);
END $$;

CREATE OR REPLACE FUNCTION fn_admin_assign_agent(p_order_id INT, p_agent_id INT, p_admin_id INT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders; a RECORD; v_lead INT;
BEGIN
  o := fn_lock_order(p_order_id);
  -- a combined order is assigned through its lead part (the rider gets every part)
  IF o.group_id IS NOT NULL THEN
    SELECT lead_order_id INTO v_lead FROM order_groups WHERE id = o.group_id;
    IF v_lead IS DISTINCT FROM o.id THEN o := fn_lock_order(v_lead); END IF;
    IF EXISTS (SELECT 1 FROM orders WHERE group_id = o.group_id AND agent_id IS NOT NULL AND status NOT IN ('cancelled','rejected')) THEN
      RAISE EXCEPTION 'A partner is already assigned' USING ERRCODE = 'PW409';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM admins WHERE id = p_admin_id AND franchise_id = o.franchise_id AND is_active) THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404';
  END IF;
  IF o.status NOT IN ('accepted', 'ready') THEN
    RAISE EXCEPTION 'Partners can be assigned only to accepted orders (this one is %)', o.status USING ERRCODE = 'PW409';
  END IF;
  IF o.agent_id IS NOT NULL THEN RAISE EXCEPTION 'A partner is already assigned' USING ERRCODE = 'PW409'; END IF;
  SELECT * INTO a FROM agents WHERE id = p_agent_id AND franchise_id = o.franchise_id FOR NO KEY UPDATE;
  IF NOT FOUND OR a.status <> 'approved' THEN RAISE EXCEPTION 'Choose an approved partner of this city' USING ERRCODE = 'PW400'; END IF;
  IF EXISTS (SELECT 1 FROM orders WHERE agent_id = p_agent_id AND status IN ('accepted','ready','picked_up')) THEN
    RAISE EXCEPTION '% is busy with another delivery', a.name USING ERRCODE = 'PW409';
  END IF;
  UPDATE orders SET agent_id = p_agent_id, assigned_at = now(), dispatch_status = 'assigned', updated_at = now() WHERE id = o.id;
  -- every open offer for this order (the chosen rider's too) and the chosen rider's offers for other orders
  PERFORM 1 FROM dispatch_offers WHERE status = 'offered' AND (order_id = o.id OR agent_id = p_agent_id) ORDER BY id FOR UPDATE;
  UPDATE dispatch_offers SET status = 'withdrawn', responded_at = now()
   WHERE status = 'offered' AND (order_id = o.id OR agent_id = p_agent_id);
  PERFORM fn_order_event(o.id, 'partner_assigned', 'admin', p_admin_id, a.name || ' (assigned by admin)');
  PERFORM fn_group_assign(o.id, p_agent_id, 'admin', p_admin_id, a.name || ' (assigned by admin)');
END $$;

-- Delivery: a combined order is handed over once, with one OTP, after the rider has collected from every shop
CREATE OR REPLACE FUNCTION fn_agent_deliver(p_order_id INT, p_agent_id INT, p_otp TEXT, p_collected_via TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders; r RECORD; v_left TEXT;
BEGIN
  IF p_collected_via IS NULL OR p_collected_via NOT IN ('cash', 'upi') THEN
    RAISE EXCEPTION 'Choose how the customer paid: cash or UPI' USING ERRCODE = 'PW400';
  END IF;
  o := fn_lock_order(p_order_id);
  IF o.agent_id IS DISTINCT FROM p_agent_id THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
  IF o.status <> 'picked_up' THEN RAISE EXCEPTION 'Mark the order picked up first' USING ERRCODE = 'PW409'; END IF;
  IF o.group_id IS NOT NULL THEN
    SELECT string_agg(s.shop_name, ', ' ORDER BY x.id) INTO v_left
      FROM orders x JOIN shops s ON s.id = x.shop_id
     WHERE x.group_id = o.group_id AND x.status IN ('placed','accepted','ready');
    IF v_left IS NOT NULL THEN
      RAISE EXCEPTION 'Pick up from every shop first (still to collect: %)', v_left USING ERRCODE = 'PW409';
    END IF;
  END IF;
  IF COALESCE(trim(p_otp), '') <> o.delivery_otp THEN
    RAISE EXCEPTION 'Wrong OTP. Ask the customer for the 4-digit code on their order screen.' USING ERRCODE = 'PW400';
  END IF;
  FOR r IN SELECT id, total FROM orders
            WHERE (id = o.id OR (o.group_id IS NOT NULL AND group_id = o.group_id))
              AND status = 'picked_up' AND agent_id = p_agent_id
            ORDER BY id FOR NO KEY UPDATE LOOP
    UPDATE orders SET status = 'delivered', delivered_at = now(), payment_status = 'collected',
                      collected_via = p_collected_via, updated_at = now()
     WHERE id = r.id;
    PERFORM fn_order_event(r.id, 'delivered', 'agent', p_agent_id,
      CASE p_collected_via WHEN 'cash' THEN 'Cash collected ₹' ELSE 'UPI received ₹' END || r.total);
  END LOOP;
END $$;

-- one part (no group handling)
CREATE FUNCTION fn_cancel_one(p_order_id INT, p_by TEXT, p_actor_type TEXT, p_actor_id INT, p_reason TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_status TEXT;
BEGIN
  SELECT status INTO v_status FROM orders WHERE id = p_order_id;
  IF v_status IN ('placed', 'accepted', 'ready') THEN PERFORM fn_restore_stock(p_order_id); END IF;
  UPDATE orders SET status = 'cancelled', cancel_reason = trim(p_reason), cancelled_by = p_by, cancelled_at = now(),
                    dispatch_status = 'cancelled', payment_status = 'not_applicable', updated_at = now()
   WHERE id = p_order_id;
  UPDATE dispatch_offers SET status = 'withdrawn', responded_at = now() WHERE order_id = p_order_id AND status = 'offered';
  PERFORM fn_order_event(p_order_id, 'cancelled', p_actor_type, p_actor_id, trim(p_reason));
END $$;

CREATE OR REPLACE FUNCTION fn_cancel_order(p_order_id INT, p_actor_type TEXT, p_actor_id INT, p_reason TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders; v_by TEXT; r RECORD;
BEGIN
  IF COALESCE(trim(p_reason), '') = '' THEN RAISE EXCEPTION 'Please give a reason' USING ERRCODE = 'PW400'; END IF;
  o := fn_lock_order(p_order_id);
  IF p_actor_type = 'customer' THEN
    IF o.customer_id <> p_actor_id THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
    IF o.group_id IS NOT NULL THEN
      -- a combined order is cancelled as a whole, and only while no shop has started on it
      IF EXISTS (SELECT 1 FROM orders WHERE group_id = o.group_id AND status NOT IN ('placed','cancelled','rejected')) THEN
        RAISE EXCEPTION 'A shop has already accepted this order. Please call support to cancel.' USING ERRCODE = 'PW409';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM orders WHERE group_id = o.group_id AND status = 'placed') THEN
        RAISE EXCEPTION 'This order is already %', o.status USING ERRCODE = 'PW409';
      END IF;
      FOR r IN SELECT id FROM orders WHERE group_id = o.group_id AND status = 'placed' ORDER BY id FOR NO KEY UPDATE LOOP
        PERFORM fn_cancel_one(r.id, 'customer', 'customer', p_actor_id, p_reason);
      END LOOP;
      RETURN;
    END IF;
    IF o.status <> 'placed' THEN
      RAISE EXCEPTION 'The shop has already accepted this order. Please call support to cancel.' USING ERRCODE = 'PW409';
    END IF;
    v_by := 'customer';
  ELSIF p_actor_type = 'admin' THEN
    IF NOT EXISTS (SELECT 1 FROM admins WHERE id = p_actor_id AND franchise_id = o.franchise_id AND is_active) THEN
      RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404';
    END IF;
    v_by := 'admin';
  ELSIF p_actor_type = 'super' THEN
    v_by := 'admin';
  ELSIF p_actor_type = 'system' THEN
    v_by := 'system';
  ELSE
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = 'PW403';
  END IF;
  IF o.status IN ('delivered', 'cancelled', 'rejected') THEN
    RAISE EXCEPTION 'This order is already %', o.status USING ERRCODE = 'PW409';
  END IF;
  PERFORM fn_cancel_one(o.id, v_by, p_actor_type, p_actor_id, p_reason);
  IF o.group_id IS NOT NULL THEN PERFORM fn_group_settle(o.group_id); END IF;
END $$;

CREATE OR REPLACE FUNCTION fn_shop_reject(p_order_id INT, p_shop_id INT, p_reason TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
  IF COALESCE(trim(p_reason), '') = '' THEN RAISE EXCEPTION 'Please give a reason' USING ERRCODE = 'PW400'; END IF;
  o := fn_lock_order(p_order_id);
  IF o.shop_id <> p_shop_id THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
  IF o.status <> 'placed' THEN RAISE EXCEPTION 'Only new orders can be rejected (this one is %)', o.status USING ERRCODE = 'PW409'; END IF;
  UPDATE orders SET status = 'rejected', cancel_reason = trim(p_reason), cancelled_by = 'shop', cancelled_at = now(),
                    dispatch_status = 'cancelled', payment_status = 'not_applicable', updated_at = now()
   WHERE id = o.id;
  PERFORM fn_restore_stock(o.id);
  PERFORM fn_order_event(o.id, 'rejected', 'shop', p_shop_id, trim(p_reason));
  IF o.group_id IS NOT NULL THEN PERFORM fn_group_settle(o.group_id); END IF;
END $$;

-- UPI for a combined order is one payment: verifying one part verifies them all
CREATE OR REPLACE FUNCTION fn_admin_verify_upi(p_order_id INT, p_admin_id INT, p_verified BOOLEAN) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
  o := fn_lock_order(p_order_id);
  IF NOT EXISTS (SELECT 1 FROM admins WHERE id = p_admin_id AND franchise_id = o.franchise_id AND is_active) THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404';
  END IF;
  IF o.status <> 'delivered' OR o.collected_via IS DISTINCT FROM 'upi' THEN
    RAISE EXCEPTION 'Only delivered UPI orders can be verified' USING ERRCODE = 'PW409';
  END IF;
  IF p_verified THEN
    UPDATE orders SET upi_verified_at = COALESCE(upi_verified_at, now()), upi_verified_by = COALESCE(upi_verified_by, p_admin_id), updated_at = now()
     WHERE id = o.id OR (o.group_id IS NOT NULL AND group_id = o.group_id AND status = 'delivered' AND collected_via = 'upi');
  ELSE
    UPDATE orders SET upi_verified_at = NULL, upi_verified_by = NULL, updated_at = now()
     WHERE id = o.id OR (o.group_id IS NOT NULL AND group_id = o.group_id AND status = 'delivered' AND collected_via = 'upi');
  END IF;
END $$;

-- The every-few-seconds job: single orders as before; combined orders lock their group first (never an order first)
CREATE OR REPLACE FUNCTION fn_dispatch_tick() RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_expired INT; v_redispatched INT := 0; v_timeouts INT := 0; r RECORD; p RECORD;
  v_timeout INT := fn_setting_int('shop_accept_timeout_minutes');
BEGIN
  UPDATE dispatch_offers SET status = 'expired', responded_at = now()
   WHERE id IN (SELECT id FROM dispatch_offers WHERE status = 'offered' AND expires_at <= now() ORDER BY id FOR UPDATE SKIP LOCKED);
  GET DIAGNOSTICS v_expired = ROW_COUNT;
  FOR r IN SELECT o.id FROM orders o
            WHERE o.group_id IS NULL AND o.status IN ('accepted','ready') AND o.agent_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = o.id AND d.status = 'offered')
            ORDER BY o.accepted_at, o.id
            FOR UPDATE OF o SKIP LOCKED
  LOOP
    v_redispatched := v_redispatched + fn_dispatch(r.id);
  END LOOP;
  FOR r IN SELECT g.id, g.lead_order_id FROM order_groups g JOIN orders o ON o.id = g.lead_order_id
            WHERE o.status IN ('accepted','ready') AND o.agent_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = o.id AND d.status = 'offered')
              AND NOT EXISTS (SELECT 1 FROM orders x WHERE x.group_id = g.id AND x.status = 'placed')
            ORDER BY o.accepted_at, g.id
            FOR NO KEY UPDATE OF g SKIP LOCKED
  LOOP
    v_redispatched := v_redispatched + fn_dispatch(r.lead_order_id);
  END LOOP;
  FOR r IN SELECT o.id FROM orders o WHERE o.group_id IS NULL AND o.status = 'placed' AND o.placed_at < now() - make_interval(mins => v_timeout)
            ORDER BY o.id FOR UPDATE OF o SKIP LOCKED LOOP
    PERFORM fn_cancel_order(r.id, 'system', NULL, 'Shop did not accept within ' || v_timeout || ' minutes');
    v_timeouts := v_timeouts + 1;
  END LOOP;
  FOR r IN SELECT g.id FROM order_groups g
            WHERE EXISTS (SELECT 1 FROM orders x WHERE x.group_id = g.id AND x.status = 'placed' AND x.placed_at < now() - make_interval(mins => v_timeout))
            ORDER BY g.id FOR NO KEY UPDATE OF g SKIP LOCKED LOOP
    FOR p IN SELECT x.id FROM orders x WHERE x.group_id = r.id AND x.status = 'placed' AND x.placed_at < now() - make_interval(mins => v_timeout) ORDER BY x.id LOOP
      PERFORM fn_cancel_order(p.id, 'system', NULL, 'Shop did not accept within ' || v_timeout || ' minutes');
      v_timeouts := v_timeouts + 1;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('expired_offers', v_expired, 'offers_sent', v_redispatched, 'shop_timeouts', v_timeouts);
END $$;

-- ---------------------------------------------------------------------------
-- 4. Rider numbers: a combined order is ONE delivery (one trip), not one per shop
--    trip key = -group_id for a combined order, the order id otherwise
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_report_agents(p_franchise INT, p_from DATE, p_to DATE)
RETURNS TABLE (agent_id INT, code TEXT, name TEXT, phone TEXT, franchise_id INT, status TEXT, is_online BOOLEAN,
               deliveries BIGINT, earnings NUMERIC, distance_km NUMERIC, rating NUMERIC,
               cash_collected_all_time NUMERIC, cash_deposited_all_time NUMERIC, cash_in_hand NUMERIC,
               earned_all_time NUMERIC, paid_all_time NUMERIC, balance_due NUMERIC,
               delivery_fees NUMERIC, cash_orders BIGINT, cash_amount NUMERIC, upi_orders BIGINT, upi_amount NUMERIC)
LANGUAGE sql STABLE AS $$
  SELECT a.id, a.code, a.name, a.phone, a.franchise_id, a.status, a.is_online,
         count(DISTINCT COALESCE(-o.group_id, o.id)) FILTER (WHERE o.status = 'delivered'),
         COALESCE(sum(o.agent_earning) FILTER (WHERE o.status = 'delivered'), 0),
         -- the ride is shop → customer; for a combined order count the lead part's distance once
         COALESCE(sum(o.distance_km)   FILTER (WHERE o.status = 'delivered' AND (o.group_id IS NULL OR o.id = og.lead_order_id)), 0),
         CASE WHEN a.rating_count = 0 THEN NULL ELSE round(a.rating_sum::numeric / a.rating_count, 1) END,
         t.collected, dep.deposited, t.collected - dep.deposited,
         t.earned, p.paid, t.earned - p.paid,
         COALESCE(sum(o.delivery_fee) FILTER (WHERE o.status = 'delivered'), 0),
         count(DISTINCT COALESCE(-o.group_id, o.id)) FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'cash'),
         COALESCE(sum(o.total) FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'cash'), 0),
         count(DISTINCT COALESCE(-o.group_id, o.id)) FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'upi'),
         COALESCE(sum(o.total) FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'upi'), 0)
    FROM agents a
    LEFT JOIN orders o ON o.agent_id = a.id AND fn_order_in_scope(o, NULL, NULL, NULL, p_from, p_to)
    LEFT JOIN order_groups og ON og.id = o.group_id
    CROSS JOIN LATERAL (SELECT COALESCE(sum(x.total) FILTER (WHERE x.collected_via = 'cash'), 0) AS collected,
                               COALESCE(sum(x.agent_earning), 0) AS earned
                          FROM orders x WHERE x.agent_id = a.id AND x.status = 'delivered') t
    CROSS JOIN LATERAL (SELECT COALESCE(sum(c.amount), 0) AS deposited FROM cash_deposits c WHERE c.agent_id = a.id) dep
    CROSS JOIN LATERAL (SELECT COALESCE(sum(y.amount), 0) AS paid FROM payouts y WHERE y.party_type = 'agent' AND y.party_id = a.id) p
   WHERE (p_franchise IS NULL OR a.franchise_id = p_franchise)
   GROUP BY a.id, t.collected, t.earned, dep.deposited, p.paid
   ORDER BY count(DISTINCT COALESCE(-o.group_id, o.id)) FILTER (WHERE o.status = 'delivered') DESC, a.name
$$;

CREATE OR REPLACE FUNCTION fn_report_collections(p_franchise INT, p_from DATE, p_to DATE)
RETURNS TABLE (agent_id INT, code TEXT, name TEXT, phone TEXT, franchise_id INT, status TEXT, is_online BOOLEAN,
               deliveries BIGINT, order_value NUMERIC, delivery_fees NUMERIC, partner_pay NUMERIC,
               cash_orders BIGINT, cash_amount NUMERIC, upi_orders BIGINT, upi_amount NUMERIC,
               upi_unverified_orders BIGINT, upi_unverified_amount NUMERIC,
               handed_over NUMERIC, cash_in_hand NUMERIC)
LANGUAGE sql STABLE AS $$
  SELECT a.id, a.code, a.name, a.phone, a.franchise_id, a.status, a.is_online,
         r.deliveries, r.order_value, r.delivery_fees, r.partner_pay,
         r.cash_orders, r.cash_amount, r.upi_orders, r.upi_amount,
         r.upi_unverified_orders, r.upi_unverified_amount,
         dep.handed_over, fn_agent_cash_in_hand(a.id)
    FROM agents a
    CROSS JOIN LATERAL (
      SELECT count(DISTINCT COALESCE(-o.group_id, o.id)) AS deliveries,
             COALESCE(sum(o.total), 0) AS order_value,
             COALESCE(sum(o.delivery_fee), 0) AS delivery_fees,
             COALESCE(sum(o.agent_earning), 0) AS partner_pay,
             count(DISTINCT COALESCE(-o.group_id, o.id)) FILTER (WHERE o.collected_via = 'cash') AS cash_orders,
             COALESCE(sum(o.total) FILTER (WHERE o.collected_via = 'cash'), 0) AS cash_amount,
             count(DISTINCT COALESCE(-o.group_id, o.id)) FILTER (WHERE o.collected_via = 'upi') AS upi_orders,
             COALESCE(sum(o.total) FILTER (WHERE o.collected_via = 'upi'), 0) AS upi_amount,
             count(DISTINCT COALESCE(-o.group_id, o.id)) FILTER (WHERE o.collected_via = 'upi' AND o.upi_verified_at IS NULL) AS upi_unverified_orders,
             COALESCE(sum(o.total) FILTER (WHERE o.collected_via = 'upi' AND o.upi_verified_at IS NULL), 0) AS upi_unverified_amount
        FROM orders o
       WHERE o.agent_id = a.id AND o.status = 'delivered'
         AND (o.delivered_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to) r
    CROSS JOIN LATERAL (
      SELECT COALESCE(sum(c.amount), 0) AS handed_over FROM cash_deposits c
       WHERE c.agent_id = a.id AND (c.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to) dep
   WHERE (p_franchise IS NULL OR a.franchise_id = p_franchise)
     AND (r.deliveries > 0 OR dep.handed_over > 0 OR fn_agent_cash_in_hand(a.id) <> 0)
   ORDER BY a.franchise_id, r.deliveries DESC, a.name
$$;

-- In a rider's own report (p_agent given) count trips; shops, cities and head office keep counting orders per shop.
CREATE OR REPLACE FUNCTION fn_report_summary(p_franchise INT, p_shop INT, p_agent INT, p_from DATE, p_to DATE)
RETURNS JSONB LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'from', p_from, 'to', p_to,
    'orders',             count(*),
    'delivered',          count(DISTINCT CASE WHEN p_agent IS NULL THEN o.id ELSE COALESCE(-o.group_id, o.id) END) FILTER (WHERE o.status = 'delivered'),
    'cancelled',          count(*) FILTER (WHERE o.status = 'cancelled'),
    'rejected',           count(*) FILTER (WHERE o.status = 'rejected'),
    'in_progress',        count(*) FILTER (WHERE o.status IN ('placed','accepted','ready','picked_up')),
    'gross_sales',        COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered'), 0),
    'items_total',        COALESCE(sum(o.items_total)       FILTER (WHERE o.status = 'delivered'), 0),
    'delivery_fees',      COALESCE(sum(o.delivery_fee)      FILTER (WHERE o.status = 'delivered'), 0),
    'commission',         COALESCE(sum(o.commission_amount) FILTER (WHERE o.status = 'delivered'), 0),
    'shop_earnings',      COALESCE(sum(o.shop_earning)      FILTER (WHERE o.status = 'delivered'), 0),
    'agent_earnings',     COALESCE(sum(o.agent_earning)     FILTER (WHERE o.status = 'delivered'), 0),
    'platform_income',    COALESCE(sum(o.platform_income)   FILTER (WHERE o.status = 'delivered'), 0),
    'franchise_earnings', COALESCE(sum(o.franchise_earning) FILTER (WHERE o.status = 'delivered'), 0),
    'hq_earnings',        COALESCE(sum(o.hq_earning)        FILTER (WHERE o.status = 'delivered'), 0),
    'collected_total',    COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered' AND o.payment_status = 'collected'), 0),
    'cash_orders',        count(DISTINCT CASE WHEN p_agent IS NULL THEN o.id ELSE COALESCE(-o.group_id, o.id) END) FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'cash'),
    'cash_collected',     COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'cash'), 0),
    'upi_orders',         count(DISTINCT CASE WHEN p_agent IS NULL THEN o.id ELSE COALESCE(-o.group_id, o.id) END) FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'upi'),
    'upi_collected',      COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'upi'), 0),
    'upi_unverified',     COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'upi' AND o.upi_verified_at IS NULL), 0),
    'avg_order_value',    COALESCE(round(avg(o.total)       FILTER (WHERE o.status = 'delivered'), 2), 0),
    'avg_delivery_minutes', COALESCE(round(avg(extract(epoch FROM o.delivered_at - o.placed_at) / 60) FILTER (WHERE o.status = 'delivered'))::int, 0),
    'completion_rate_pct', CASE WHEN count(*) FILTER (WHERE o.status IN ('delivered','cancelled','rejected')) = 0 THEN 0
                           ELSE round(100.0 * count(*) FILTER (WHERE o.status = 'delivered')
                                      / count(*) FILTER (WHERE o.status IN ('delivered','cancelled','rejected')), 1) END
  )
  FROM orders o
  WHERE fn_order_in_scope(o, p_franchise, p_shop, p_agent, p_from, p_to)
$$;

CREATE OR REPLACE FUNCTION fn_report_daily(p_franchise INT, p_shop INT, p_agent INT, p_from DATE, p_to DATE)
RETURNS TABLE (day DATE, orders BIGINT, delivered BIGINT, cancelled BIGINT, gross_sales NUMERIC, commission NUMERIC,
               shop_earnings NUMERIC, agent_earnings NUMERIC, platform_income NUMERIC, franchise_earnings NUMERIC, hq_earnings NUMERIC)
LANGUAGE sql STABLE AS $$
  SELECT d::date,
         count(o.id),
         count(DISTINCT CASE WHEN p_agent IS NULL THEN o.id ELSE COALESCE(-o.group_id, o.id) END) FILTER (WHERE o.status = 'delivered'),
         count(o.id) FILTER (WHERE o.status IN ('cancelled','rejected')),
         COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.commission_amount) FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.shop_earning)      FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.agent_earning)     FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.platform_income)   FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.franchise_earning) FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.hq_earning)        FILTER (WHERE o.status = 'delivered'), 0)
    FROM generate_series(p_from, p_to, interval '1 day') d
    LEFT JOIN orders o ON (o.placed_at AT TIME ZONE 'Asia/Kolkata')::date = d::date
                      AND fn_order_in_scope(o, p_franchise, p_shop, p_agent, p_from, p_to)
   GROUP BY d
   ORDER BY d
$$;
