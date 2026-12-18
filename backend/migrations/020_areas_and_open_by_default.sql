-- Hot fix after the first live deliveries (Dec 18, 2026)
--
-- 1. AREAS. Shops no longer put a pin on a map when they sign up (on a desktop, "use my location" guesses from the
--    internet line and can land in another city, and the sign-up was refused). The city admin keeps a list of areas
--    (name, Telugu name, pincode, position); a shop picks its area and its position is the area's.
--    The first list comes from OpenStreetMap; the city admin adds, renames or turns off areas.
-- 2. EVERYTHING ON BY DEFAULT. An item hides from customers only when the shop owner turns it off, closes the shop,
--    or the city admin suspends the shop. The stock number no longer hides items or blocks orders (it stops at 0).
--    Shops are open when approved, and every approved shop is switched open once now; owners close it themselves.
-- 3. The whole city sees every shop of the city: shop radius is at least twice the city's service radius.

CREATE TABLE IF NOT EXISTS areas (
  id            SERIAL PRIMARY KEY,
  franchise_id  INT NOT NULL REFERENCES franchises(id),
  name          TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 80),
  name_te       TEXT CHECK (name_te IS NULL OR length(name_te) <= 80),
  lat           NUMERIC(9,6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng           NUMERIC(9,6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  pincode       TEXT CHECK (pincode IS NULL OR pincode ~ '^[1-9][0-9]{5}$'),
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order    INT NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS areas_name_uq ON areas (franchise_id, lower(trim(name)));

ALTER TABLE shops ADD COLUMN IF NOT EXISTS area_id INT REFERENCES areas(id);

INSERT INTO areas (franchise_id, name, name_te, lat, lng, pincode, sort_order)
SELECT v.* FROM (VALUES
  (1, 'Old Bus Stand', 'ఓల్డ్ బస్ స్టాండ్', 18.1014, 78.8519, '502103', 10),
  (1, 'Subhash Road (Govt Hospital)', 'సుభాష్ రోడ్ (ప్రభుత్వ ఆసుపత్రి)', 18.1045, 78.8508, '502103', 20),
  (1, 'Gandhi Chowk / Medak Road', 'గాంధీ చౌక్ / మెదక్ రోడ్', 18.1038, 78.8491, '502103', 30),
  (1, 'Shivaji Nagar', 'శివాజీ నగర్', 18.0998, 78.8512, '502103', 40),
  (1, 'Ambedkar Nagar', 'అంబేద్కర్ నగర్', 18.1009, 78.8547, '502103', 50),
  (1, 'Mustabad Road', 'ముస్తాబాద్ రోడ్', 18.1042, 78.8452, '502103', 60),
  (1, 'Maruthi Nagar', 'మారుతి నగర్', 18.104, 78.8449, '502103', 70),
  (1, 'Indira Nagar', 'ఇందిరా నగర్', 18.1046, 78.8438, '502103', 80),
  (1, 'Hanuman Nagar', 'హనుమాన్ నగర్', 18.0989, 78.8375, '502103', 90),
  (1, 'Komati Cheruvu', 'కోమటి చెరువు', 18.0927, 78.8367, '502103', 100),
  (1, 'RTC Bus Depot', 'ఆర్టీసీ బస్ డిపో', 18.0932, 78.8528, '502103', 110),
  (1, 'Narsapur', 'నర్సాపూర్', 18.1022, 78.8797, '502375', 120),
  (1, 'Rangadhampally', 'రంగధాంపల్లి', 18.0857, 78.8674, '502375', 130),
  (1, 'Mittapally', 'మిట్టపల్లి', 18.1166, 78.8533, '502375', 140),
  (1, 'Lingareddipally', 'లింగారెడ్డిపల్లి', 18.1218, 78.8599, '502103', 150),
  (1, 'Imambad', 'ఇమాంబాద్', 18.1386, 78.8458, '502103', 160),
  (1, 'Subhash Nagar', 'సుభాష్ నగర్', 18.1158, 78.8216, '502103', 170),
  (1, 'Ensanpally', 'ఎన్సాన్‌పల్లి', 18.0796, 78.8266, '502103', 180),
  (1, 'Kistasagar', 'కిష్టసాగర్', 18.0672, 78.843, '502103', 190),
  (1, 'Gandhigram (B.C. Colony)', 'గాంధీగ్రామ్ (బీసీ కాలనీ)', 18.0582, 78.8641, '502103', 200),
  (1, 'Bathrampally', 'బత్రంపల్లి', 18.0546, 78.848, '502103', 210),
  (2, 'Gajwel Main Road', 'గజ్వేల్ మెయిన్ రోడ్', 17.8517, 78.6828, '502278', 220),
  (2, 'Sheerpally', 'షేర్‌పల్లి', 17.8566, 78.6824, '502278', 230),
  (2, 'Dilalpur', 'దిలాల్‌పూర్', 17.858, 78.6797, '502278', 240),
  (2, 'Anajipur', 'అనాజిపూర్', 17.8613, 78.6756, '502278', 250),
  (2, 'Mulugu', 'ములుగు', 17.845, 78.6811, '502278', 260),
  (2, 'Sangupalle', 'సంగుపల్లె', 17.8494, 78.6675, '502278', 270),
  (2, 'Mutrajpalle', 'ముత్రాజ్‌పల్లె', 17.8257, 78.6839, '502278', 280),
  (2, 'Pragnapur', 'ప్రజ్ఞాపూర్', 17.8334, 78.7011, '502311', 290),
  (2, 'Thimmakkapalle', 'తిమ్మక్కపల్లె', 17.8353, 78.705, '502311', 300),
  (2, 'Kodandaramunipalle', 'కోదండరామునిపల్లె', 17.8315, 78.7058, '502311', 310),
  (2, 'Jaligaon', 'జాలిగాం', 17.8725, 78.6579, '502281', 320),
  (2, 'Bayyaram', 'బయ్యారం', 17.8818, 78.6741, '502281', 330)
) AS v(franchise_id, name, name_te, lat, lng, pincode, sort_order)
WHERE EXISTS (SELECT 1 FROM franchises f WHERE f.id = v.franchise_id)
ON CONFLICT DO NOTHING;

-- open by default
ALTER TABLE shops ALTER COLUMN is_open SET DEFAULT TRUE;
UPDATE shops SET is_open = TRUE, updated_at = now() WHERE status = 'approved' AND NOT is_open;

-- whole city
UPDATE franchises SET shop_radius_km = GREATEST(shop_radius_km, service_radius_km * 2);

-- stock never blocks an order; only the shop's on/off switch does
CREATE OR REPLACE FUNCTION fn_quote(p_shop_id integer, p_items jsonb, p_lat numeric, p_lng numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
AS $function$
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
    -- only the shop's own on/off switch stops an item; the stock number no longer blocks orders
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

CREATE OR REPLACE FUNCTION fn_place_order(p_customer_id integer, p_shop_id integer, p_items jsonb, p_address_id integer, p_payment_method text, p_note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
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
    UPDATE shop_products SET stock_qty = GREATEST(stock_qty - (line->>'quantity')::int, 0), updated_at = now()
     WHERE shop_id = p_shop_id AND product_id = (line->>'product_id')::int;
  END LOOP;

  PERFORM fn_order_event(v_order_id, 'placed', 'customer', c.id);
  RETURN v_order_id;
END $function$;

CREATE OR REPLACE FUNCTION fn_place_group(p_customer_id integer, p_carts jsonb, p_address_id integer, p_payment_method text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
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
      UPDATE shop_products SET stock_qty = GREATEST(stock_qty - (line->>'quantity')::int, 0), updated_at = now()
       WHERE shop_id = (sq->>'shop_id')::int AND product_id = (line->>'product_id')::int;
    END LOOP;
    PERFORM fn_order_event(v_order, 'placed', 'customer', c.id, 'Combined order: ' || v_n || ' shops, one delivery');
  END LOOP;
  UPDATE order_groups SET lead_order_id = v_lead_order WHERE id = v_group;
  RETURN jsonb_build_object('group_id', v_group, 'lead_order_id', v_lead_order, 'order_ids', to_jsonb(v_ids));
END $function$;
