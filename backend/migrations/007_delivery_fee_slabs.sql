-- 007_delivery_fee_slabs.sql
-- Delivery charge by order size, per city (head office decides).
--   delivery_fee_slabs = [{"up_to": 250, "fee": 29}, {"up_to": 500, "fee": 39}, {"up_to": 1000, "fee": 59}, {"up_to": null, "fee": 69}]
--   The slab is chosen by the FLOWERS total (items only): items ≤ up_to → that fee; the last slab (up_to null) is "above".
--   An empty list means the flat franchises.delivery_fee applies (the original behaviour).
-- The fee chosen is frozen on the order, like every other money number.

-- Valid slabs: an array of at most 10, rising up_to amounts, fees 0–1000, and the last one open-ended (up_to null)
CREATE FUNCTION fn_valid_fee_slabs(p JSONB)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  n INT; i INT; prev NUMERIC := 0; s JSONB;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'array' THEN RETURN FALSE; END IF;
  n := jsonb_array_length(p);
  IF n = 0 THEN RETURN TRUE; END IF;
  IF n > 10 THEN RETURN FALSE; END IF;
  FOR i IN 0 .. n - 1 LOOP
    s := p -> i;
    IF jsonb_typeof(s) <> 'object' OR jsonb_typeof(s -> 'fee') <> 'number' THEN RETURN FALSE; END IF;
    IF (s ->> 'fee')::numeric < 0 OR (s ->> 'fee')::numeric > 1000 THEN RETURN FALSE; END IF;
    IF i = n - 1 THEN
      IF s -> 'up_to' IS NOT NULL AND jsonb_typeof(s -> 'up_to') <> 'null' THEN RETURN FALSE; END IF;
    ELSE
      IF jsonb_typeof(s -> 'up_to') IS DISTINCT FROM 'number' OR (s ->> 'up_to')::numeric <= prev THEN RETURN FALSE; END IF;
      prev := (s ->> 'up_to')::numeric;
    END IF;
  END LOOP;
  RETURN TRUE;
END $$;

ALTER TABLE franchises
  ADD COLUMN delivery_fee_slabs JSONB NOT NULL DEFAULT '[]' CHECK (fn_valid_fee_slabs(delivery_fee_slabs));

-- The delivery charge for a flowers total
CREATE FUNCTION fn_delivery_fee(p_slabs JSONB, p_flat_fee NUMERIC, p_items_total NUMERIC)
RETURNS NUMERIC LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(
    (SELECT (s ->> 'fee')::numeric
       FROM jsonb_array_elements(COALESCE(p_slabs, '[]')) WITH ORDINALITY AS t(s, i)
      WHERE jsonb_typeof(s -> 'up_to') IS DISTINCT FROM 'number' OR p_items_total <= (s ->> 'up_to')::numeric
      ORDER BY i
      LIMIT 1),
    p_flat_fee)
$$;

-- Slabs in words, for the change history: "≤₹250: ₹29 · ≤₹500: ₹39 · above: ₹69"
CREATE FUNCTION fn_fee_slabs_text(p JSONB)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p IS NULL OR jsonb_array_length(p) = 0 THEN 'flat fee'
         ELSE (SELECT string_agg(CASE WHEN jsonb_typeof(s -> 'up_to') = 'number' THEN '≤₹' || (s ->> 'up_to') ELSE 'above' END
                                 || ': ₹' || (s ->> 'fee'), ' · ' ORDER BY i)
                 FROM jsonb_array_elements(p) WITH ORDINALITY AS t(s, i)) END
$$;

-- History can now hold text settings (slabs, delivery-charge mode) as well as numbers
ALTER TABLE franchise_fee_history ADD COLUMN old_text TEXT, ADD COLUMN new_text TEXT;

CREATE OR REPLACE FUNCTION trg_franchise_fee_history()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE v_by INT := NULLIF(current_setting('phoolwala.actor_super_id', TRUE), '')::int;
BEGIN
  IF NEW.delivery_fee IS DISTINCT FROM OLD.delivery_fee THEN
    INSERT INTO franchise_fee_history (franchise_id, field, old_value, new_value, changed_by) VALUES (NEW.id, 'delivery_fee', OLD.delivery_fee, NEW.delivery_fee, v_by);
  END IF;
  IF NEW.agent_payout IS DISTINCT FROM OLD.agent_payout THEN
    INSERT INTO franchise_fee_history (franchise_id, field, old_value, new_value, changed_by) VALUES (NEW.id, 'agent_payout', OLD.agent_payout, NEW.agent_payout, v_by);
  END IF;
  IF NEW.commission_pct IS DISTINCT FROM OLD.commission_pct THEN
    INSERT INTO franchise_fee_history (franchise_id, field, old_value, new_value, changed_by) VALUES (NEW.id, 'commission_pct', OLD.commission_pct, NEW.commission_pct, v_by);
  END IF;
  IF NEW.franchise_share_pct IS DISTINCT FROM OLD.franchise_share_pct THEN
    INSERT INTO franchise_fee_history (franchise_id, field, old_value, new_value, changed_by) VALUES (NEW.id, 'franchise_share_pct', OLD.franchise_share_pct, NEW.franchise_share_pct, v_by);
  END IF;
  IF NEW.min_order_amount IS DISTINCT FROM OLD.min_order_amount THEN
    INSERT INTO franchise_fee_history (franchise_id, field, old_value, new_value, changed_by) VALUES (NEW.id, 'min_order_amount', OLD.min_order_amount, NEW.min_order_amount, v_by);
  END IF;
  IF NEW.delivery_fee_slabs IS DISTINCT FROM OLD.delivery_fee_slabs THEN
    INSERT INTO franchise_fee_history (franchise_id, field, old_text, new_text, changed_by)
    VALUES (NEW.id, 'delivery_fee_slabs', fn_fee_slabs_text(OLD.delivery_fee_slabs), fn_fee_slabs_text(NEW.delivery_fee_slabs), v_by);
  END IF;
  IF NEW.delivery_fee_to IS DISTINCT FROM OLD.delivery_fee_to THEN
    INSERT INTO franchise_fee_history (franchise_id, field, old_text, new_text, changed_by) VALUES (NEW.id, 'delivery_fee_to', OLD.delivery_fee_to, NEW.delivery_fee_to, v_by);
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- QUOTE (same as 002, delivery fee now from the city's slabs)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_quote(p_shop_id INT, p_items JSONB, p_lat NUMERIC, p_lng NUMERIC)
RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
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
        FROM jsonb_array_elements(p_items) e
       GROUP BY 1
    )
    SELECT req.product_id, req.quantity, p.name, p.unit_label, p.unit_grams, p.max_qty, p.is_active,
           sp.price, sp.stock_qty, sp.is_available, (sp.shop_id IS NOT NULL) AS listed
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
    IF NOT r.is_available OR r.stock_qty = 0 THEN
      RAISE EXCEPTION '% is sold out at %', r.name, s.shop_name USING ERRCODE = 'PW400';
    END IF;
    IF r.quantity > r.stock_qty THEN
      RAISE EXCEPTION 'Only % left of % at %', r.stock_qty, r.name, s.shop_name USING ERRCODE = 'PW400';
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
END $$;

-- ---------------------------------------------------------------------------
-- PLACE ORDER (same as 005, but the delivery fee comes from the quote, i.e. the slab for this order)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_place_order(p_customer_id INT, p_shop_id INT, p_items JSONB, p_address_id INT,
                                          p_payment_method TEXT, p_note TEXT DEFAULT NULL)
RETURNS INT LANGUAGE plpgsql AS $$
DECLARE
  c RECORD; a RECORD; s RECORD; f RECORD; m RECORD;
  q JSONB; line JSONB;
  v_order_id INT;
  v_items_total NUMERIC;
  v_fee NUMERIC;
BEGIN
  SELECT * INTO c FROM customers WHERE id = p_customer_id;
  IF NOT FOUND OR NOT c.is_active THEN RAISE EXCEPTION 'Your account is not active' USING ERRCODE = 'PW403'; END IF;

  SELECT * INTO a FROM customer_addresses WHERE id = p_address_id AND customer_id = p_customer_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Please choose a delivery address' USING ERRCODE = 'PW400'; END IF;

  IF p_payment_method NOT IN ('cod', 'upi_on_delivery') THEN
    RAISE EXCEPTION 'Choose a payment method' USING ERRCODE = 'PW400';
  END IF;

  SELECT * INTO s FROM shops WHERE id = p_shop_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shop not found' USING ERRCODE = 'PW404'; END IF;

  -- Lock this shop's stock for the requested products so two customers cannot buy the last bunch twice
  PERFORM 1 FROM shop_products sp
   WHERE sp.shop_id = p_shop_id
     AND sp.product_id IN (SELECT (e->>'product_id')::int FROM jsonb_array_elements(p_items) e)
   ORDER BY sp.product_id
     FOR UPDATE;

  q := fn_quote(p_shop_id, p_items, a.lat, a.lng);
  IF (q->>'below_minimum')::boolean THEN
    RAISE EXCEPTION 'Minimum order is ₹% (items only)', q->>'min_order_amount' USING ERRCODE = 'PW400';
  END IF;

  SELECT * INTO f FROM franchises WHERE id = s.franchise_id;
  v_items_total := (q->>'items_total')::numeric;
  v_fee := (q->>'delivery_fee')::numeric;
  SELECT * INTO m FROM fn_money_split(v_items_total, v_fee, f.agent_payout, f.commission_pct,
                                      f.franchise_share_pct, f.delivery_fee_to);

  INSERT INTO orders (
    order_no, franchise_id, customer_id, shop_id, address, drop_lat, drop_lng, distance_km,
    items_total, delivery_fee, total, commission_pct, franchise_share_pct, delivery_fee_to,
    commission_amount, shop_earning, agent_earning, platform_income, franchise_earning, hq_earning,
    payment_method, delivery_otp, customer_note)
  VALUES (
    'PW-' || f.code || '-' || nextval('order_no_seq'), f.id, c.id, s.id,
    jsonb_build_object('label', a.label, 'contact_name', a.contact_name, 'contact_phone', a.contact_phone,
                       'line1', a.line1, 'landmark', a.landmark, 'city', a.city, 'pincode', a.pincode),
    a.lat, a.lng, (q->>'distance_km')::numeric,
    v_items_total, v_fee, v_items_total + v_fee, f.commission_pct, f.franchise_share_pct, f.delivery_fee_to,
    m.commission_amount, m.shop_earning, m.agent_earning, m.platform_income, m.franchise_earning, m.hq_earning,
    p_payment_method, lpad((floor(random() * 10000))::int::text, 4, '0'), NULLIF(trim(p_note), ''))
  RETURNING id INTO v_order_id;

  FOR line IN SELECT * FROM jsonb_array_elements(q->'lines') LOOP
    INSERT INTO order_items (order_id, product_id, product_name, unit_label, unit_grams, unit_price, quantity, line_total)
    VALUES (v_order_id, (line->>'product_id')::int, line->>'name', line->>'unit_label', (line->>'unit_grams')::int,
            (line->>'unit_price')::numeric, (line->>'quantity')::int, (line->>'line_total')::numeric);
    UPDATE shop_products SET stock_qty = stock_qty - (line->>'quantity')::int, updated_at = now()
     WHERE shop_id = p_shop_id AND product_id = (line->>'product_id')::int;
  END LOOP;

  PERFORM fn_order_event(v_order_id, 'placed', 'customer', c.id);
  RETURN v_order_id;
END $$;
