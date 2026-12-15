-- 005_delivery_to_city_and_collections.sql
-- 1. Who keeps the delivery charge, per city (super admin decides):
--      'franchise' : the city runs its own salaried riders. The whole delivery charge goes to the city;
--                    the commission is split city / head office by franchise_share_pct.
--      'shared'    : freelance partners. Partner gets agent_payout per delivery and the rest
--                    (commission + fee − payout) is split city / head office (the original model).
-- 2. Riders record HOW the customer paid at the door: cash or UPI (to the city's own UPI ID / QR).
--    Cash stays with the rider until it is handed over at the office; UPI goes straight to the city
--    account and the city manager ticks it "verified" against the bank statement.

ALTER TABLE franchises
  ADD COLUMN delivery_fee_to TEXT NOT NULL DEFAULT 'shared' CHECK (delivery_fee_to IN ('franchise', 'shared')),
  ADD COLUMN upi_id   TEXT CHECK (upi_id IS NULL OR upi_id ~ '^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$'),
  ADD COLUMN upi_name TEXT;

ALTER TABLE orders
  ADD COLUMN delivery_fee_to TEXT NOT NULL DEFAULT 'shared' CHECK (delivery_fee_to IN ('franchise', 'shared')),
  ADD COLUMN collected_via   TEXT CHECK (collected_via IN ('cash', 'upi')),
  ADD COLUMN upi_verified_at TIMESTAMPTZ,
  ADD COLUMN upi_verified_by INT REFERENCES admins(id) ON DELETE SET NULL;

-- Orders delivered before this change: the payment method the customer chose is what was collected
UPDATE orders SET collected_via = CASE payment_method WHEN 'upi_on_delivery' THEN 'upi' ELSE 'cash' END
 WHERE payment_status = 'collected';

ALTER TABLE orders
  ADD CONSTRAINT orders_collected_via_chk CHECK ((payment_status = 'collected') = (collected_via IS NOT NULL)),
  ADD CONSTRAINT orders_upi_verified_chk CHECK (upi_verified_at IS NULL OR collected_via = 'upi');

CREATE INDEX idx_orders_agent_delivered ON orders (agent_id, delivered_at) WHERE status = 'delivered';

-- ---------------------------------------------------------------------------
-- MONEY SPLIT (replaces the 002 version; one place, used for every order)
--   customer pays   total         = items_total + delivery_fee
--   shop gets       shop_earning  = items_total − commission
--   partner gets    agent_earning = agent_payout
--   platform income               = commission + delivery_fee − agent_payout
--   'franchise' mode: city = commission × share% + delivery_fee − agent_payout ; HQ = commission × (100 − share)%
--   'shared'    mode: city = platform income × share%                          ; HQ = the rest
--   ⇒ shop + partner + city + HQ = total in both modes (constraint on orders)
-- ---------------------------------------------------------------------------
DROP FUNCTION fn_money_split(NUMERIC, NUMERIC, NUMERIC, NUMERIC, NUMERIC);
CREATE FUNCTION fn_money_split(
  p_items_total NUMERIC, p_delivery_fee NUMERIC, p_agent_payout NUMERIC,
  p_commission_pct NUMERIC, p_franchise_share_pct NUMERIC, p_mode TEXT DEFAULT 'shared')
RETURNS TABLE (commission_amount NUMERIC, shop_earning NUMERIC, agent_earning NUMERIC,
               platform_income NUMERIC, franchise_earning NUMERIC, hq_earning NUMERIC)
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v_comm NUMERIC := round(p_items_total * p_commission_pct / 100, 2);
  v_platform NUMERIC := v_comm + p_delivery_fee - p_agent_payout;
  v_comm_fr NUMERIC;
  v_fr NUMERIC;
BEGIN
  IF p_mode = 'franchise' THEN
    v_comm_fr := round(v_comm * p_franchise_share_pct / 100, 2);
    v_fr := v_comm_fr + p_delivery_fee - p_agent_payout;
  ELSIF p_mode = 'shared' THEN
    v_fr := round(v_platform * p_franchise_share_pct / 100, 2);
  ELSE
    RAISE EXCEPTION 'Unknown delivery charge mode %', p_mode USING ERRCODE = 'PW400';
  END IF;
  RETURN QUERY SELECT v_comm, p_items_total - v_comm, p_agent_payout, v_platform, v_fr, v_platform - v_fr;
END $$;

-- ---------------------------------------------------------------------------
-- PLACE ORDER (same as 002, now freezing the city's delivery-charge mode on the order)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_place_order(p_customer_id INT, p_shop_id INT, p_items JSONB, p_address_id INT,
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
  SELECT * INTO m FROM fn_money_split(v_items_total, f.delivery_fee, f.agent_payout, f.commission_pct,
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
    v_items_total, f.delivery_fee, v_items_total + f.delivery_fee, f.commission_pct, f.franchise_share_pct, f.delivery_fee_to,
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

-- ---------------------------------------------------------------------------
-- DELIVER: the rider records how the customer paid (cash / upi) and enters the customer's OTP
-- ---------------------------------------------------------------------------
DROP FUNCTION fn_agent_deliver(INT, INT, TEXT);
CREATE FUNCTION fn_agent_deliver(p_order_id INT, p_agent_id INT, p_otp TEXT, p_collected_via TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
  IF p_collected_via IS NULL OR p_collected_via NOT IN ('cash', 'upi') THEN
    RAISE EXCEPTION 'Choose how the customer paid: cash or UPI' USING ERRCODE = 'PW400';
  END IF;
  o := fn_lock_order(p_order_id);
  IF o.agent_id IS DISTINCT FROM p_agent_id THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
  IF o.status <> 'picked_up' THEN RAISE EXCEPTION 'Mark the order picked up first' USING ERRCODE = 'PW409'; END IF;
  IF COALESCE(trim(p_otp), '') <> o.delivery_otp THEN
    RAISE EXCEPTION 'Wrong OTP. Ask the customer for the 4-digit code on their order screen.' USING ERRCODE = 'PW400';
  END IF;
  UPDATE orders SET status = 'delivered', delivered_at = now(), payment_status = 'collected',
                    collected_via = p_collected_via, updated_at = now()
   WHERE id = o.id;
  PERFORM fn_order_event(o.id, 'delivered', 'agent', p_agent_id,
    CASE p_collected_via WHEN 'cash' THEN 'Cash collected ₹' ELSE 'UPI received ₹' END || o.total);
END $$;

-- Cash a rider is holding right now: cash collected on delivered orders − cash handed over at the office
CREATE FUNCTION fn_agent_cash_in_hand(p_agent_id INT)
RETURNS NUMERIC LANGUAGE sql STABLE AS $$
  SELECT (SELECT COALESCE(sum(total), 0) FROM orders
           WHERE agent_id = p_agent_id AND status = 'delivered' AND collected_via = 'cash')
       - (SELECT COALESCE(sum(amount), 0) FROM cash_deposits WHERE agent_id = p_agent_id)
$$;

-- City manager confirms (or un-confirms) that a UPI payment reached the city account
CREATE FUNCTION fn_admin_verify_upi(p_order_id INT, p_admin_id INT, p_verified BOOLEAN)
RETURNS VOID LANGUAGE plpgsql AS $$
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
    UPDATE orders SET upi_verified_at = COALESCE(upi_verified_at, now()), upi_verified_by = COALESCE(upi_verified_by, p_admin_id), updated_at = now() WHERE id = o.id;
  ELSE
    UPDATE orders SET upi_verified_at = NULL, upi_verified_by = NULL, updated_at = now() WHERE id = o.id;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- REPORTS: cash and UPI counted separately
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_report_summary(p_franchise INT, p_shop INT, p_agent INT, p_from DATE, p_to DATE)
RETURNS JSONB LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'from', p_from, 'to', p_to,
    'orders',             count(*),
    'delivered',          count(*) FILTER (WHERE o.status = 'delivered'),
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
    'cash_orders',        count(*)                          FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'cash'),
    'cash_collected',     COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'cash'), 0),
    'upi_orders',         count(*)                          FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'upi'),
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

-- Per rider (orders placed in the range) + all-time cash and settlement.
--   cash_collected_all_time = CASH collected (UPI never sits with the rider)
--   cash_in_hand            = cash collected − cash handed over at the office
DROP FUNCTION fn_report_agents(INT, DATE, DATE);
CREATE FUNCTION fn_report_agents(p_franchise INT, p_from DATE, p_to DATE)
RETURNS TABLE (agent_id INT, code TEXT, name TEXT, phone TEXT, franchise_id INT, status TEXT, is_online BOOLEAN,
               deliveries BIGINT, earnings NUMERIC, distance_km NUMERIC, rating NUMERIC,
               cash_collected_all_time NUMERIC, cash_deposited_all_time NUMERIC, cash_in_hand NUMERIC,
               earned_all_time NUMERIC, paid_all_time NUMERIC, balance_due NUMERIC,
               delivery_fees NUMERIC, cash_orders BIGINT, cash_amount NUMERIC, upi_orders BIGINT, upi_amount NUMERIC)
LANGUAGE sql STABLE AS $$
  SELECT a.id, a.code, a.name, a.phone, a.franchise_id, a.status, a.is_online,
         count(o.id) FILTER (WHERE o.status = 'delivered'),
         COALESCE(sum(o.agent_earning) FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.distance_km)   FILTER (WHERE o.status = 'delivered'), 0),
         CASE WHEN a.rating_count = 0 THEN NULL ELSE round(a.rating_sum::numeric / a.rating_count, 1) END,
         t.collected, dep.deposited, t.collected - dep.deposited,
         t.earned, p.paid, t.earned - p.paid,
         COALESCE(sum(o.delivery_fee) FILTER (WHERE o.status = 'delivered'), 0),
         count(o.id) FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'cash'),
         COALESCE(sum(o.total) FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'cash'), 0),
         count(o.id) FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'upi'),
         COALESCE(sum(o.total) FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'upi'), 0)
    FROM agents a
    LEFT JOIN orders o ON o.agent_id = a.id AND fn_order_in_scope(o, NULL, NULL, NULL, p_from, p_to)
    CROSS JOIN LATERAL (SELECT COALESCE(sum(x.total) FILTER (WHERE x.collected_via = 'cash'), 0) AS collected,
                               COALESCE(sum(x.agent_earning), 0) AS earned
                          FROM orders x WHERE x.agent_id = a.id AND x.status = 'delivered') t
    CROSS JOIN LATERAL (SELECT COALESCE(sum(c.amount), 0) AS deposited FROM cash_deposits c WHERE c.agent_id = a.id) dep
    CROSS JOIN LATERAL (SELECT COALESCE(sum(y.amount), 0) AS paid FROM payouts y WHERE y.party_type = 'agent' AND y.party_id = a.id) p
   WHERE (p_franchise IS NULL OR a.franchise_id = p_franchise)
   GROUP BY a.id, t.collected, t.earned, dep.deposited, p.paid
   ORDER BY count(o.id) FILTER (WHERE o.status = 'delivered') DESC, a.name
$$;

-- ---------------------------------------------------------------------------
-- COLLECTIONS: what each rider collected, by DELIVERY date (India time), both ends included.
--   handed_over  = cash deposits recorded in the range
--   cash_in_hand = all-time cash still with the rider (not limited to the range)
-- Riders with no deliveries in the range and nothing in hand are left out.
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_report_collections(p_franchise INT, p_from DATE, p_to DATE)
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
      SELECT count(*) AS deliveries,
             COALESCE(sum(o.total), 0) AS order_value,
             COALESCE(sum(o.delivery_fee), 0) AS delivery_fees,
             COALESCE(sum(o.agent_earning), 0) AS partner_pay,
             count(*) FILTER (WHERE o.collected_via = 'cash') AS cash_orders,
             COALESCE(sum(o.total) FILTER (WHERE o.collected_via = 'cash'), 0) AS cash_amount,
             count(*) FILTER (WHERE o.collected_via = 'upi') AS upi_orders,
             COALESCE(sum(o.total) FILTER (WHERE o.collected_via = 'upi'), 0) AS upi_amount,
             count(*) FILTER (WHERE o.collected_via = 'upi' AND o.upi_verified_at IS NULL) AS upi_unverified_orders,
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

-- Super admin's city table shows the delivery-charge mode too
DROP FUNCTION fn_report_franchises(DATE, DATE);
CREATE FUNCTION fn_report_franchises(p_from DATE, p_to DATE)
RETURNS TABLE (franchise_id INT, code TEXT, name TEXT, status TEXT, delivery_fee NUMERIC, commission_pct NUMERIC,
               shops_approved BIGINT, shops_pending BIGINT, agents_approved BIGINT, agents_online BIGINT,
               orders BIGINT, delivered BIGINT, cancelled BIGINT, gross_sales NUMERIC, platform_income NUMERIC,
               franchise_earnings NUMERIC, hq_earnings NUMERIC,
               delivery_fee_to TEXT, delivery_fees NUMERIC, cash_collected NUMERIC, upi_collected NUMERIC)
LANGUAGE sql STABLE AS $$
  SELECT f.id, f.code, f.name, f.status, f.delivery_fee, f.commission_pct,
         (SELECT count(*) FROM shops s WHERE s.franchise_id = f.id AND s.status = 'approved'),
         (SELECT count(*) FROM shops s WHERE s.franchise_id = f.id AND s.status = 'pending'),
         (SELECT count(*) FROM agents a WHERE a.franchise_id = f.id AND a.status = 'approved'),
         (SELECT count(*) FROM agents a WHERE a.franchise_id = f.id AND a.status = 'approved' AND a.is_online),
         count(o.id),
         count(o.id) FILTER (WHERE o.status = 'delivered'),
         count(o.id) FILTER (WHERE o.status IN ('cancelled','rejected')),
         COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.platform_income)   FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.franchise_earning) FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.hq_earning)        FILTER (WHERE o.status = 'delivered'), 0),
         f.delivery_fee_to,
         COALESCE(sum(o.delivery_fee)      FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'cash'), 0),
         COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered' AND o.collected_via = 'upi'), 0)
    FROM franchises f
    LEFT JOIN orders o ON o.franchise_id = f.id AND fn_order_in_scope(o, NULL, NULL, NULL, p_from, p_to)
   GROUP BY f.id
   ORDER BY f.name
$$;
