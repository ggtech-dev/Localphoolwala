-- 002_business_logic.sql
-- All business rules live here so every app (and every report) uses the same numbers.
--
-- Errors are raised with custom SQLSTATEs; the API turns them into HTTP status codes:
--   PW400 bad request · PW403 not allowed · PW404 not found · PW409 conflict (state changed)

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Great-circle distance in km (haversine), rounded to 10 m
CREATE FUNCTION fn_distance_km(lat1 NUMERIC, lng1 NUMERIC, lat2 NUMERIC, lng2 NUMERIC)
RETURNS NUMERIC LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT round((6371.0 * 2 * asin(least(1.0, sqrt(
           power(sin(radians((lat2 - lat1)::float8) / 2), 2) +
           cos(radians(lat1::float8)) * cos(radians(lat2::float8)) *
           power(sin(radians((lng2 - lng1)::float8) / 2), 2)))))::numeric, 2)
$$;

CREATE FUNCTION fn_setting_int(p_key TEXT)
RETURNS INT LANGUAGE sql STABLE AS $$
  SELECT (value #>> '{}')::int FROM platform_settings WHERE key = p_key
$$;

-- The franchise that serves a point: nearest active franchise whose service radius covers it
CREATE FUNCTION fn_franchise_for_point(p_lat NUMERIC, p_lng NUMERIC)
RETURNS INT LANGUAGE sql STABLE AS $$
  SELECT f.id FROM franchises f
   WHERE f.status = 'active'
     AND fn_distance_km(f.center_lat, f.center_lng, p_lat, p_lng) <= f.service_radius_km
   ORDER BY fn_distance_km(f.center_lat, f.center_lng, p_lat, p_lng)
   LIMIT 1
$$;

-- Within opening hours (handles hours that pass midnight)
CREATE FUNCTION fn_within_hours(p_opens TIME, p_closes TIME, p_now TIME DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::time)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_opens <= p_closes THEN p_now >= p_opens AND p_now <= p_closes
              ELSE p_now >= p_opens OR p_now <= p_closes END
$$;

-- A shop takes orders only when approved, switched open, inside its hours and its franchise is active
CREATE FUNCTION fn_shop_accepting(p_shop_id INT)
RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
  SELECT COALESCE((
    SELECT s.status = 'approved' AND s.is_open AND fn_within_hours(s.opens_at, s.closes_at) AND f.status = 'active'
      FROM shops s JOIN franchises f ON f.id = s.franchise_id WHERE s.id = p_shop_id), FALSE)
$$;

-- Delivery time estimate in minutes: shop preparation + ride at average speed + 5 min handover
CREATE FUNCTION fn_eta_minutes(p_prep INT, p_distance_km NUMERIC)
RETURNS INT LANGUAGE sql STABLE AS $$
  SELECT p_prep + ceil(p_distance_km / GREATEST(fn_setting_int('agent_speed_kmph'), 1) * 60)::int + 5
$$;

-- ---------------------------------------------------------------------------
-- MONEY SPLIT (one place, used for every order)
--   customer pays   total            = items_total + delivery_fee
--   shop gets       shop_earning     = items_total − commission
--   partner gets    agent_earning    = agent_payout (per delivered order)
--   platform income                  = commission + delivery_fee − agent_payout
--   franchise gets  franchise_earning = platform income × franchise_share_pct
--   headquarters    hq_earning       = platform income − franchise_earning
--   ⇒ shop + partner + franchise + HQ = total (checked by a constraint on orders)
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_money_split(
  p_items_total NUMERIC, p_delivery_fee NUMERIC, p_agent_payout NUMERIC,
  p_commission_pct NUMERIC, p_franchise_share_pct NUMERIC)
RETURNS TABLE (commission_amount NUMERIC, shop_earning NUMERIC, agent_earning NUMERIC,
               platform_income NUMERIC, franchise_earning NUMERIC, hq_earning NUMERIC)
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_comm NUMERIC := round(p_items_total * p_commission_pct / 100, 2);
  v_platform NUMERIC := v_comm + p_delivery_fee - p_agent_payout;
  v_fr NUMERIC := round(v_platform * p_franchise_share_pct / 100, 2);
BEGIN
  RETURN QUERY SELECT v_comm, p_items_total - v_comm, p_agent_payout, v_platform, v_fr, v_platform - v_fr;
END $$;

-- ---------------------------------------------------------------------------
-- QUOTE: price a cart at one shop for a delivery point.
-- p_items: [{"product_id": 1, "quantity": 2}, …]  (duplicates are added together)
-- Raises PW400/PW404 with a customer-friendly message when the cart cannot be ordered.
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_quote(p_shop_id INT, p_items JSONB, p_lat NUMERIC, p_lng NUMERIC)
RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
DECLARE
  s RECORD; f RECORD; r RECORD;
  v_lines JSONB := '[]';
  v_items_total NUMERIC := 0;
  v_distance NUMERIC;
  v_count INT := 0;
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

  RETURN jsonb_build_object(
    'shop_id', s.id, 'shop_name', s.shop_name, 'franchise_id', f.id,
    'distance_km', v_distance, 'eta_minutes', fn_eta_minutes(s.prep_minutes, v_distance),
    'lines', v_lines, 'item_count', v_count,
    'items_total', v_items_total, 'delivery_fee', f.delivery_fee, 'total', v_items_total + f.delivery_fee,
    'min_order_amount', f.min_order_amount,
    'below_minimum', v_items_total < f.min_order_amount);
END $$;

-- ---------------------------------------------------------------------------
-- Internal: write an order event
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_order_event(p_order_id INT, p_event TEXT, p_actor_type TEXT, p_actor_id INT, p_note TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE sql AS $$
  INSERT INTO order_events (order_id, event, actor_type, actor_id, note) VALUES (p_order_id, p_event, p_actor_type, p_actor_id, p_note);
$$;

-- ---------------------------------------------------------------------------
-- PLACE ORDER (customer). Locks the shop's stock rows, prices the cart, freezes the money split.
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_place_order(p_customer_id INT, p_shop_id INT, p_items JSONB, p_address_id INT,
                               p_payment_method TEXT, p_note TEXT DEFAULT NULL)
RETURNS INT LANGUAGE plpgsql AS $$
DECLARE
  c RECORD; a RECORD; s RECORD; f RECORD; m RECORD;
  q JSONB; line JSONB;
  v_order_id INT;
  v_items_total NUMERIC;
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
  SELECT * INTO m FROM fn_money_split(v_items_total, f.delivery_fee, f.agent_payout, f.commission_pct, f.franchise_share_pct);

  INSERT INTO orders (
    order_no, franchise_id, customer_id, shop_id, address, drop_lat, drop_lng, distance_km,
    items_total, delivery_fee, total, commission_pct, franchise_share_pct,
    commission_amount, shop_earning, agent_earning, platform_income, franchise_earning, hq_earning,
    payment_method, delivery_otp, customer_note)
  VALUES (
    'PW-' || f.code || '-' || nextval('order_no_seq'), f.id, c.id, s.id,
    jsonb_build_object('label', a.label, 'contact_name', a.contact_name, 'contact_phone', a.contact_phone,
                       'line1', a.line1, 'landmark', a.landmark, 'city', a.city, 'pincode', a.pincode),
    a.lat, a.lng, (q->>'distance_km')::numeric,
    v_items_total, f.delivery_fee, v_items_total + f.delivery_fee, f.commission_pct, f.franchise_share_pct,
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

-- Put an order's quantities back into the shop's stock (cancel / reject before pickup)
CREATE FUNCTION fn_restore_stock(p_order_id INT)
RETURNS VOID LANGUAGE sql AS $$
  UPDATE shop_products sp SET stock_qty = sp.stock_qty + oi.quantity, updated_at = now()
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
   WHERE oi.order_id = p_order_id AND sp.shop_id = o.shop_id AND sp.product_id = oi.product_id;
$$;

-- Internal: lock an order and check who may act on it
CREATE FUNCTION fn_lock_order(p_order_id INT)
RETURNS orders LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
  RETURN o;
END $$;

-- ---------------------------------------------------------------------------
-- DISPATCH: offer the order to the nearest free, online, approved partners (batch),
-- the first to accept gets it. Called when the shop accepts, when offers run out, and by the timer.
-- Returns the number of offers sent.
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_dispatch(p_order_id INT)
RETURNS INT LANGUAGE plpgsql AS $$
DECLARE
  o orders; s RECORD; f RECORD;
  v_sent INT := 0;
  v_batch INT := fn_setting_int('agent_offer_batch_size');
  v_secs INT := fn_setting_int('agent_offer_seconds');
  v_fresh INT := fn_setting_int('agent_location_fresh_minutes');
BEGIN
  o := fn_lock_order(p_order_id);
  IF o.status NOT IN ('accepted', 'ready') OR o.agent_id IS NOT NULL THEN RETURN 0; END IF;
  -- still waiting on live offers → nothing to do
  IF EXISTS (SELECT 1 FROM dispatch_offers WHERE order_id = o.id AND status = 'offered' AND expires_at > now()) THEN
    RETURN 0;
  END IF;

  SELECT * INTO s FROM shops WHERE id = o.shop_id;
  SELECT * INTO f FROM franchises WHERE id = o.franchise_id;

  WITH candidates AS (
    SELECT a.id, fn_distance_km(a.lat, a.lng, s.lat, s.lng) AS dist
      FROM agents a
     WHERE a.franchise_id = o.franchise_id
       AND a.status = 'approved' AND a.is_online
       AND a.location_at > now() - make_interval(mins => v_fresh)
       AND NOT EXISTS (SELECT 1 FROM orders x WHERE x.agent_id = a.id AND x.status IN ('accepted','ready','picked_up'))
       AND NOT EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = o.id AND d.agent_id = a.id AND d.status IN ('declined','offered'))
  ), chosen AS (
    SELECT id, dist FROM candidates WHERE dist <= f.agent_radius_km ORDER BY dist, id LIMIT v_batch
  ), ins AS (
    INSERT INTO dispatch_offers AS d (order_id, agent_id, round, distance_km, status, offered_at, expires_at, responded_at)
    SELECT o.id, chosen.id, o.dispatch_round + 1, chosen.dist, 'offered', now(), now() + make_interval(secs => v_secs), NULL
      FROM chosen
    ON CONFLICT (order_id, agent_id) DO UPDATE
       SET round = EXCLUDED.round, distance_km = EXCLUDED.distance_km, status = 'offered',
           offered_at = EXCLUDED.offered_at, expires_at = EXCLUDED.expires_at, responded_at = NULL
    RETURNING 1
  )
  SELECT count(*) INTO v_sent FROM ins;

  IF v_sent > 0 THEN
    UPDATE orders SET dispatch_status = 'searching', dispatch_round = dispatch_round + 1, updated_at = now() WHERE id = o.id;
    PERFORM fn_order_event(o.id, 'offered_to_partners', 'system', NULL, v_sent || ' partner(s), round ' || (o.dispatch_round + 1));
  ELSIF o.dispatch_status <> 'no_agent' THEN
    UPDATE orders SET dispatch_status = 'no_agent', updated_at = now() WHERE id = o.id;
    PERFORM fn_order_event(o.id, 'no_partner_free', 'system', NULL, 'No free delivery partner nearby; retrying automatically');
  END IF;
  RETURN v_sent;
END $$;

-- ---------------------------------------------------------------------------
-- SHOP actions
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_shop_accept(p_order_id INT, p_shop_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
  o := fn_lock_order(p_order_id);
  IF o.shop_id <> p_shop_id THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
  IF o.status <> 'placed' THEN RAISE EXCEPTION 'This order is already %', o.status USING ERRCODE = 'PW409'; END IF;
  UPDATE orders SET status = 'accepted', accepted_at = now(), updated_at = now() WHERE id = o.id;
  PERFORM fn_order_event(o.id, 'accepted', 'shop', p_shop_id);
  PERFORM fn_dispatch(o.id);
END $$;

CREATE FUNCTION fn_shop_reject(p_order_id INT, p_shop_id INT, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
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
END $$;

CREATE FUNCTION fn_shop_ready(p_order_id INT, p_shop_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
  o := fn_lock_order(p_order_id);
  IF o.shop_id <> p_shop_id THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
  IF o.status <> 'accepted' THEN RAISE EXCEPTION 'Only accepted orders can be marked packed (this one is %)', o.status USING ERRCODE = 'PW409'; END IF;
  UPDATE orders SET status = 'ready', ready_at = now(), updated_at = now() WHERE id = o.id;
  PERFORM fn_order_event(o.id, 'ready', 'shop', p_shop_id);
END $$;

-- ---------------------------------------------------------------------------
-- CANCEL
--   customer: only before the shop accepts
--   admin / super: any time before delivery
--   system: shop did not accept in time
-- Stock goes back unless the flowers already left the shop.
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_cancel_order(p_order_id INT, p_actor_type TEXT, p_actor_id INT, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders; v_by TEXT;
BEGIN
  IF COALESCE(trim(p_reason), '') = '' THEN RAISE EXCEPTION 'Please give a reason' USING ERRCODE = 'PW400'; END IF;
  o := fn_lock_order(p_order_id);

  IF p_actor_type = 'customer' THEN
    IF o.customer_id <> p_actor_id THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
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

  IF o.status IN ('placed', 'accepted', 'ready') THEN PERFORM fn_restore_stock(o.id); END IF;

  UPDATE orders SET status = 'cancelled', cancel_reason = trim(p_reason), cancelled_by = v_by, cancelled_at = now(),
                    dispatch_status = 'cancelled', payment_status = 'not_applicable', updated_at = now()
   WHERE id = o.id;
  UPDATE dispatch_offers SET status = 'withdrawn', responded_at = now() WHERE order_id = o.id AND status = 'offered';
  PERFORM fn_order_event(o.id, 'cancelled', p_actor_type, p_actor_id, trim(p_reason));
END $$;

-- ---------------------------------------------------------------------------
-- DELIVERY PARTNER actions
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_agent_accept_offer(p_order_id INT, p_agent_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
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

  SELECT * INTO a FROM agents WHERE id = p_agent_id FOR UPDATE;
  IF a.status <> 'approved' OR NOT a.is_online THEN
    RAISE EXCEPTION 'Go online to accept orders' USING ERRCODE = 'PW403';
  END IF;
  IF EXISTS (SELECT 1 FROM orders WHERE agent_id = p_agent_id AND status IN ('accepted','ready','picked_up')) THEN
    RAISE EXCEPTION 'Finish your current delivery first' USING ERRCODE = 'PW409';
  END IF;

  UPDATE orders SET agent_id = p_agent_id, assigned_at = now(), dispatch_status = 'assigned', updated_at = now() WHERE id = o.id;
  UPDATE dispatch_offers SET status = 'accepted', responded_at = now() WHERE id = d.id;
  -- the other partners' offers for this order, and this partner's offers for other orders, are withdrawn
  UPDATE dispatch_offers SET status = 'withdrawn', responded_at = now()
   WHERE status = 'offered' AND ((order_id = o.id AND agent_id <> p_agent_id) OR (agent_id = p_agent_id AND order_id <> o.id));
  PERFORM fn_order_event(o.id, 'partner_assigned', 'agent', p_agent_id, a.name);
END $$;

CREATE FUNCTION fn_agent_decline_offer(p_order_id INT, p_agent_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_rows INT;
BEGIN
  UPDATE dispatch_offers SET status = 'declined', responded_at = now()
   WHERE order_id = p_order_id AND agent_id = p_agent_id AND status = 'offered';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN RAISE EXCEPTION 'This offer is no longer open' USING ERRCODE = 'PW409'; END IF;
  PERFORM fn_order_event(p_order_id, 'partner_declined', 'agent', p_agent_id);
  PERFORM fn_dispatch(p_order_id);   -- sends to the next nearest partners if nobody else is still deciding
END $$;

CREATE FUNCTION fn_agent_pickup(p_order_id INT, p_agent_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
  o := fn_lock_order(p_order_id);
  IF o.agent_id IS DISTINCT FROM p_agent_id THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
  IF o.status NOT IN ('accepted', 'ready') THEN
    RAISE EXCEPTION 'This order cannot be picked up now (it is %)', o.status USING ERRCODE = 'PW409';
  END IF;
  UPDATE orders SET status = 'picked_up', picked_up_at = now(), ready_at = COALESCE(ready_at, now()), updated_at = now() WHERE id = o.id;
  PERFORM fn_order_event(o.id, 'picked_up', 'agent', p_agent_id);
END $$;

CREATE FUNCTION fn_agent_deliver(p_order_id INT, p_agent_id INT, p_otp TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
  o := fn_lock_order(p_order_id);
  IF o.agent_id IS DISTINCT FROM p_agent_id THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
  IF o.status <> 'picked_up' THEN RAISE EXCEPTION 'Mark the order picked up first' USING ERRCODE = 'PW409'; END IF;
  IF COALESCE(trim(p_otp), '') <> o.delivery_otp THEN
    RAISE EXCEPTION 'Wrong OTP. Ask the customer for the 4-digit code on their order screen.' USING ERRCODE = 'PW400';
  END IF;
  UPDATE orders SET status = 'delivered', delivered_at = now(), payment_status = 'collected', updated_at = now() WHERE id = o.id;
  PERFORM fn_order_event(o.id, 'delivered', 'agent', p_agent_id, 'Cash collected ₹' || o.total);
END $$;

-- ---------------------------------------------------------------------------
-- ADMIN: assign a partner by hand (e.g. nobody accepted)
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_admin_assign_agent(p_order_id INT, p_agent_id INT, p_admin_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders; a RECORD;
BEGIN
  o := fn_lock_order(p_order_id);
  IF NOT EXISTS (SELECT 1 FROM admins WHERE id = p_admin_id AND franchise_id = o.franchise_id AND is_active) THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404';
  END IF;
  IF o.status NOT IN ('accepted', 'ready') THEN
    RAISE EXCEPTION 'Partners can be assigned only to accepted orders (this one is %)', o.status USING ERRCODE = 'PW409';
  END IF;
  IF o.agent_id IS NOT NULL THEN RAISE EXCEPTION 'A partner is already assigned' USING ERRCODE = 'PW409'; END IF;

  SELECT * INTO a FROM agents WHERE id = p_agent_id AND franchise_id = o.franchise_id FOR UPDATE;
  IF NOT FOUND OR a.status <> 'approved' THEN RAISE EXCEPTION 'Choose an approved partner of this city' USING ERRCODE = 'PW400'; END IF;
  IF EXISTS (SELECT 1 FROM orders WHERE agent_id = p_agent_id AND status IN ('accepted','ready','picked_up')) THEN
    RAISE EXCEPTION '% is busy with another delivery', a.name USING ERRCODE = 'PW409';
  END IF;

  UPDATE orders SET agent_id = p_agent_id, assigned_at = now(), dispatch_status = 'assigned', updated_at = now() WHERE id = o.id;
  UPDATE dispatch_offers SET status = 'withdrawn', responded_at = now()
   WHERE status = 'offered' AND (order_id = o.id OR agent_id = p_agent_id);
  PERFORM fn_order_event(o.id, 'partner_assigned', 'admin', p_admin_id, a.name || ' (assigned by admin)');
END $$;

-- ---------------------------------------------------------------------------
-- RATING (customer, once, after delivery)
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_rate_order(p_order_id INT, p_customer_id INT, p_shop_rating INT, p_agent_rating INT, p_comment TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
  o := fn_lock_order(p_order_id);
  IF o.customer_id <> p_customer_id THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
  IF o.status <> 'delivered' THEN RAISE EXCEPTION 'You can rate after delivery' USING ERRCODE = 'PW409'; END IF;
  IF EXISTS (SELECT 1 FROM order_ratings WHERE order_id = o.id) THEN RAISE EXCEPTION 'You already rated this order' USING ERRCODE = 'PW409'; END IF;
  INSERT INTO order_ratings (order_id, shop_rating, agent_rating, comment) VALUES (o.id, p_shop_rating, p_agent_rating, NULLIF(trim(p_comment), ''));
  UPDATE shops SET rating_sum = rating_sum + p_shop_rating, rating_count = rating_count + 1 WHERE id = o.shop_id;
  IF p_agent_rating IS NOT NULL AND o.agent_id IS NOT NULL THEN
    UPDATE agents SET rating_sum = rating_sum + p_agent_rating, rating_count = rating_count + 1 WHERE id = o.agent_id;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- TIMER (every few seconds from the API process):
--   1. expire partner offers that ran out → offer the next nearest partners
--   2. retry orders where nobody was free
--   3. cancel new orders the shop did not accept in time
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_dispatch_tick()
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_expired INT; v_redispatched INT := 0; v_timeouts INT := 0; r RECORD;
  v_timeout INT := fn_setting_int('shop_accept_timeout_minutes');
BEGIN
  UPDATE dispatch_offers SET status = 'expired', responded_at = now() WHERE status = 'offered' AND expires_at <= now();
  GET DIAGNOSTICS v_expired = ROW_COUNT;

  FOR r IN SELECT o.id FROM orders o
            WHERE o.status IN ('accepted','ready') AND o.agent_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = o.id AND d.status = 'offered')
            ORDER BY o.accepted_at
  LOOP
    v_redispatched := v_redispatched + fn_dispatch(r.id);
  END LOOP;

  FOR r IN SELECT o.id FROM orders o WHERE o.status = 'placed' AND o.placed_at < now() - make_interval(mins => v_timeout) LOOP
    PERFORM fn_cancel_order(r.id, 'system', NULL, 'Shop did not accept within ' || v_timeout || ' minutes');
    v_timeouts := v_timeouts + 1;
  END LOOP;

  RETURN jsonb_build_object('expired_offers', v_expired, 'offers_sent', v_redispatched, 'shop_timeouts', v_timeouts);
END $$;

-- ---------------------------------------------------------------------------
-- Keep a history of every money-setting change on a franchise
-- ---------------------------------------------------------------------------
CREATE FUNCTION trg_franchise_fee_history()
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
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER franchise_fee_history BEFORE UPDATE ON franchises
  FOR EACH ROW EXECUTE FUNCTION trg_franchise_fee_history();

-- Shop and partner codes: SDP-S001, SDP-D001 …
CREATE FUNCTION fn_next_code(p_franchise_id INT, p_kind TEXT)
RETURNS TEXT LANGUAGE sql AS $$
  SELECT f.code || '-' || p_kind || lpad(
           (CASE WHEN p_kind = 'S' THEN nextval('shop_code_seq') ELSE nextval('agent_code_seq') END)::text, 3, '0')
    FROM franchises f WHERE f.id = p_franchise_id
$$;
