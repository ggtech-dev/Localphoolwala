-- 012: Daily pooja flowers — monthly subscription.
--
--  Customer picks a ready pack (Small / Medium / Large) or makes their own list, the days of the week, a morning
--  time, 1 or 3 months and the start day, and sends a REQUEST (can ask for a phone call).
--  The city admin sees it, calls if asked, sets the price for the whole period, the shop that makes the packs,
--  what that shop gets per pack, and the morning rider → the customer sees the price and the city UPI QR,
--  pays by UPI (types the transaction number) or says "I will give cash" → the admin checks the money and ACTIVATES.
--  Activation lays out one delivery per chosen day. The customer can skip a day until 8 pm the evening before;
--  every skipped day is added at the END, so nothing is lost. Each morning the shop packs, the rider delivers.
--
--  Subscription drops are NOT orders: one rider does a whole morning route (orders allow one at a time),
--  and the money was paid in advance to the city. Money: customer pays the city the agreed price; the shop earns
--  shop_pack_price for every pack DELIVERED; the city pays the shop (subscription_shop_payouts) and keeps the rest.

CREATE TABLE subscription_packs (
  id          SERIAL PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  name_te     TEXT,
  description TEXT,
  icon        TEXT,
  items       JSONB NOT NULL,                 -- [{product_id, quantity}] for ONE delivery day
  sort_order  INT NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE SEQUENCE subscription_no_seq START 201;

CREATE TABLE subscriptions (
  id                 SERIAL PRIMARY KEY,
  sub_no             TEXT NOT NULL UNIQUE,
  franchise_id       INT NOT NULL REFERENCES franchises(id) ON DELETE RESTRICT,
  customer_id        INT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  pack_id            INT REFERENCES subscription_packs(id) ON DELETE SET NULL,
  title              TEXT NOT NULL,
  items              JSONB NOT NULL,          -- per delivery day: [{product_id, quantity, name, name_te, unit_label, unit_grams}]
  days_of_week       INT[] NOT NULL,          -- 1 = Monday … 7 = Sunday
  time_slot          TEXT NOT NULL,
  months             INT NOT NULL CHECK (months IN (1, 3)),
  start_date         DATE NOT NULL,
  end_date           DATE,                    -- last delivery day (set on activation; moves when a day is skipped)
  address_id         INT REFERENCES customer_addresses(id) ON DELETE SET NULL,
  address            JSONB NOT NULL,
  drop_lat           NUMERIC(9,6) NOT NULL,
  drop_lng           NUMERIC(9,6) NOT NULL,
  call_me            BOOLEAN NOT NULL DEFAULT FALSE,
  called_at          TIMESTAMPTZ,
  customer_note      TEXT,
  status             TEXT NOT NULL DEFAULT 'requested'
                     CHECK (status IN ('requested','quoted','payment_review','active','completed','cancelled','declined','stopped')),
  deliveries_planned INT NOT NULL CHECK (deliveries_planned BETWEEN 1 AND 100),
  estimate           NUMERIC(10,2) NOT NULL CHECK (estimate >= 0),   -- suggested price when the request was sent
  price              NUMERIC(10,2) CHECK (price > 0),                -- agreed price for the whole period
  shop_id            INT REFERENCES shops(id) ON DELETE RESTRICT,
  shop_pack_price    NUMERIC(10,2) CHECK (shop_pack_price > 0),      -- shop's money for one delivered pack
  agent_id           INT REFERENCES agents(id) ON DELETE SET NULL,   -- the morning rider
  team_message       TEXT,
  quoted_at          TIMESTAMPTZ,
  quoted_by          INT REFERENCES admins(id) ON DELETE SET NULL,
  pay_method         TEXT CHECK (pay_method IN ('upi','cash')),
  pay_ref            TEXT,
  paid_claimed_at    TIMESTAMPTZ,
  activated_at       TIMESTAMPTZ,
  activated_by       INT REFERENCES admins(id) ON DELETE SET NULL,
  refund_amount      NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
  close_reason       TEXT,
  closed_at          TIMESTAMPTZ,
  renewed_from       INT REFERENCES subscriptions(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (refund_amount <= COALESCE(price, 0)),
  CHECK (status NOT IN ('quoted','payment_review','active','completed','stopped') OR (price IS NOT NULL AND shop_id IS NOT NULL AND shop_pack_price IS NOT NULL)),
  CHECK (status NOT IN ('active','completed','stopped') OR (activated_at IS NOT NULL AND pay_method IS NOT NULL))
);
CREATE INDEX idx_subscriptions_franchise ON subscriptions (franchise_id, status);
CREATE INDEX idx_subscriptions_customer ON subscriptions (customer_id, created_at DESC);

CREATE TABLE subscription_deliveries (
  id               SERIAL PRIMARY KEY,
  subscription_id  INT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  day              DATE NOT NULL,
  status           TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','packed','delivered','skipped','missed','cancelled')),
  shop_id          INT NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  agent_id         INT REFERENCES agents(id) ON DELETE SET NULL,
  shop_amount      NUMERIC(10,2) NOT NULL CHECK (shop_amount >= 0),   -- earned by the shop only when delivered
  packed_at        TIMESTAMPTZ,
  delivered_at     TIMESTAMPTZ,
  skipped_at       TIMESTAMPTZ,
  note             TEXT,
  UNIQUE (subscription_id, day)
);
CREATE INDEX idx_sub_deliveries_day ON subscription_deliveries (day, status);
CREATE INDEX idx_sub_deliveries_shop ON subscription_deliveries (shop_id, day);
CREATE INDEX idx_sub_deliveries_agent ON subscription_deliveries (agent_id, day);

CREATE TABLE subscription_shop_payouts (
  id            SERIAL PRIMARY KEY,
  franchise_id  INT NOT NULL REFERENCES franchises(id) ON DELETE RESTRICT,
  shop_id       INT NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  amount        NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  method        TEXT NOT NULL CHECK (method IN ('bank','upi','cash')),
  reference     TEXT,
  admin_id      INT REFERENCES admins(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sub_payouts_shop ON subscription_shop_payouts (shop_id);

-- ---------------------------------------------------------------------------
-- Ready packs (quantities are for ONE morning; weight items are 50 g packs)
-- ---------------------------------------------------------------------------
INSERT INTO subscription_packs (slug, name, name_te, description, icon, items, sort_order)
SELECT v.slug, v.name, v.name_te, v.description, v.icon,
       (SELECT COALESCE(jsonb_agg(jsonb_build_object('product_id', p.id, 'quantity', x.q) ORDER BY x.ord), '[]')
          FROM unnest(v.slugs, v.qty) WITH ORDINALITY AS x(s, q, ord) JOIN products p ON p.slug = x.s),
       v.sort
  FROM (VALUES
    ('small', 'Small pack', 'చిన్న ప్యాక్', 'For a home altar: marigold and roses every morning', '🌼',
       ARRAY['marigold-banti-loose','loose-desi-roses'], ARRAY[1,1], 1),
    ('medium', 'Medium pack', 'మధ్యస్థ ప్యాక్', 'Marigold, roses, jasmine buds and tulasi for the daily pooja', '🪔',
       ARRAY['marigold-banti-loose','loose-desi-roses','loose-jasmine-buds','tulasi-leaves'], ARRAY[2,1,1,1], 2),
    ('large', 'Large pack', 'పెద్ద ప్యాక్', 'For a big pooja room: more marigold and roses, a jasmine string, chamanthi and tulasi', '🛕',
       ARRAY['marigold-banti-loose','loose-desi-roses','jasmine-malle-string','chrysanthemum-chamanthi-loose','tulasi-leaves'], ARRAY[2,2,1,1,1], 3)
  ) AS v(slug, name, name_te, description, icon, slugs, qty, sort);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_ist_today() RETURNS DATE LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;

CREATE OR REPLACE FUNCTION fn_sub_slots() RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
  SELECT '["6–7 am", "7–8 am", "8–9 am"]'::jsonb
$$;

/** The first p_n days from p_start (inclusive) that fall on the chosen weekdays (1 = Mon … 7 = Sun) */
CREATE OR REPLACE FUNCTION fn_sub_days(p_start DATE, p_dows INT[], p_n INT) RETURNS SETOF DATE LANGUAGE sql IMMUTABLE AS $$
  SELECT d::date FROM generate_series(p_start, p_start + 800, interval '1 day') AS d
   WHERE extract(isodow FROM d)::int = ANY(p_dows)
   ORDER BY d LIMIT GREATEST(p_n, 0)
$$;

/** How many delivery days a period has: chosen weekdays from p_start for 30 (1 month) or 90 (3 months) days */
CREATE OR REPLACE FUNCTION fn_sub_count(p_start DATE, p_dows INT[], p_months INT) RETURNS INT LANGUAGE sql IMMUTABLE AS $$
  SELECT count(*)::int FROM generate_series(p_start, p_start + (30 * p_months - 1), interval '1 day') AS d
   WHERE extract(isodow FROM d)::int = ANY(p_dows)
$$;

/** Price of ONE morning's pack in a city: each item at the average price of the city's shops (catalogue price if none) */
CREATE OR REPLACE FUNCTION fn_sub_day_price(p_franchise INT, p_items JSONB) RETURNS NUMERIC LANGUAGE sql STABLE AS $$
  SELECT COALESCE(sum((i->>'quantity')::int * COALESCE(
           (SELECT avg(sp.price) FROM shop_products sp JOIN shops s ON s.id = sp.shop_id
             WHERE sp.product_id = p.id AND s.franchise_id = p_franchise AND s.status = 'approved' AND s.shop_type = 'flowers'),
           p.suggested_price, 0)), 0)
    FROM jsonb_array_elements(p_items) AS i JOIN products p ON p.id = (i->>'product_id')::int
$$;

/** Suggested price for the whole period: day price × delivery days, 5 % less for 3 months, rounded to ₹10 */
CREATE OR REPLACE FUNCTION fn_sub_estimate(p_franchise INT, p_items JSONB, p_deliveries INT, p_months INT) RETURNS NUMERIC LANGUAGE sql STABLE AS $$
  SELECT round(fn_sub_day_price(p_franchise, p_items) * p_deliveries * CASE WHEN p_months = 3 THEN 0.95 ELSE 1 END / 10) * 10
$$;

CREATE OR REPLACE FUNCTION fn_sub_lock(p_id INT) RETURNS subscriptions LANGUAGE plpgsql AS $$
DECLARE s subscriptions;
BEGIN
  SELECT * INTO s FROM subscriptions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'PW404'; END IF;
  RETURN s;
END $$;

CREATE OR REPLACE FUNCTION fn_sub_team_check(s subscriptions, p_admin INT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM admins WHERE id = p_admin AND franchise_id = s.franchise_id AND is_active) THEN
    RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'PW404';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Customer sends a request
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_sub_create(p_customer INT, p_pack INT, p_title TEXT, p_items JSONB, p_dows INT[], p_slot TEXT,
                                         p_months INT, p_start DATE, p_address INT, p_call_me BOOLEAN, p_note TEXT,
                                         p_renewed_from INT DEFAULT NULL)
RETURNS INT LANGUAGE plpgsql AS $$
DECLARE
  a customer_addresses; v_fid INT; v_items JSONB; v_n INT; v_id INT; v_code TEXT; v_today DATE := fn_ist_today();
  v_dows INT[]; v_max_ahead INT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM customers WHERE id = p_customer AND is_active) THEN
    RAISE EXCEPTION 'Please sign in again' USING ERRCODE = 'PW401';
  END IF;
  IF (SELECT count(*) FROM subscriptions WHERE customer_id = p_customer AND status IN ('requested','quoted','payment_review')) >= 3 THEN
    RAISE EXCEPTION 'You already have 3 requests waiting. Please finish or cancel one first.' USING ERRCODE = 'PW409';
  END IF;
  IF p_months NOT IN (1, 3) THEN RAISE EXCEPTION 'Choose 1 month or 3 months' USING ERRCODE = 'PW400'; END IF;
  -- a new plan starts within 45 days; a renewal may start the day after a 3-month plan ends
  v_max_ahead := CASE WHEN p_renewed_from IS NULL THEN 45 ELSE 200 END;
  IF p_start IS NULL OR p_start <= v_today OR p_start > v_today + v_max_ahead THEN
    RAISE EXCEPTION 'Start from tomorrow or a day within the next 45 days' USING ERRCODE = 'PW400';
  END IF;
  SELECT array_agg(DISTINCT d ORDER BY d) INTO v_dows FROM unnest(p_dows) AS d;
  IF v_dows IS NULL OR NOT (v_dows <@ ARRAY[1,2,3,4,5,6,7]) THEN
    RAISE EXCEPTION 'Choose at least one day of the week' USING ERRCODE = 'PW400';
  END IF;
  IF NOT (fn_sub_slots() ? p_slot) THEN RAISE EXCEPTION 'Choose a delivery time' USING ERRCODE = 'PW400'; END IF;

  SELECT * INTO a FROM customer_addresses WHERE id = p_address AND customer_id = p_customer AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose one of your saved addresses' USING ERRCODE = 'PW400'; END IF;
  v_fid := fn_franchise_for_point(a.lat, a.lng);
  IF v_fid IS NULL THEN RAISE EXCEPTION 'We do not deliver to this address yet' USING ERRCODE = 'PW400'; END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 20 THEN
    RAISE EXCEPTION 'Choose the flowers for your daily pack (1 to 20 items)' USING ERRCODE = 'PW400';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('product_id', p.id, 'quantity', q.qty, 'name', p.name, 'name_te', p.name_te,
                                      'unit_label', p.unit_label, 'unit_grams', p.unit_grams) ORDER BY q.ord)
    INTO v_items
    FROM (SELECT (i->>'product_id')::int AS pid, (i->>'quantity')::int AS qty, ord
            FROM jsonb_array_elements(p_items) WITH ORDINALITY AS x(i, ord)) q
    JOIN products p ON p.id = q.pid AND p.is_active AND p.department = 'flowers'
   WHERE q.qty BETWEEN 1 AND 100;
  IF v_items IS NULL OR jsonb_array_length(v_items) <> jsonb_array_length(p_items) THEN
    RAISE EXCEPTION 'Some flowers in the pack are not available or the amounts are not right (1–100)' USING ERRCODE = 'PW400';
  END IF;
  IF (SELECT count(DISTINCT x->>'product_id') FROM jsonb_array_elements(v_items) x) <> jsonb_array_length(v_items) THEN
    RAISE EXCEPTION 'A flower is in the list twice' USING ERRCODE = 'PW400';
  END IF;

  v_n := fn_sub_count(p_start, v_dows, p_months);
  SELECT code INTO v_code FROM franchises WHERE id = v_fid;
  INSERT INTO subscriptions (sub_no, franchise_id, customer_id, pack_id, title, items, days_of_week, time_slot, months, start_date,
                             address_id, address, drop_lat, drop_lng, call_me, customer_note, deliveries_planned, estimate, renewed_from)
  VALUES ('SUB-' || v_code || '-' || nextval('subscription_no_seq'), v_fid, p_customer,
          (SELECT id FROM subscription_packs WHERE id = p_pack), COALESCE(NULLIF(trim(p_title), ''), 'My daily pooja flowers'),
          v_items, v_dows, p_slot, p_months, p_start, a.id,
          jsonb_build_object('label', a.label, 'contact_name', a.contact_name, 'contact_phone', a.contact_phone, 'line1', a.line1,
                             'landmark', a.landmark, 'city', a.city, 'pincode', a.pincode),
          a.lat, a.lng, COALESCE(p_call_me, FALSE), NULLIF(trim(p_note), ''), v_n, fn_sub_estimate(v_fid, v_items, v_n, p_months), p_renewed_from)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- ---------------------------------------------------------------------------
-- City team: price, shop, shop's money per pack, morning rider
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_sub_quote(p_id INT, p_admin INT, p_price NUMERIC, p_shop INT, p_shop_pack_price NUMERIC, p_agent INT, p_message TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s subscriptions;
BEGIN
  s := fn_sub_lock(p_id);
  PERFORM fn_sub_team_check(s, p_admin);
  IF s.status NOT IN ('requested', 'quoted') THEN
    RAISE EXCEPTION 'The price can be changed only before the customer pays' USING ERRCODE = 'PW409';
  END IF;
  IF p_price IS NULL OR p_price <= 0 OR p_price > 500000 THEN RAISE EXCEPTION 'Enter the price for the whole period' USING ERRCODE = 'PW400'; END IF;
  IF NOT EXISTS (SELECT 1 FROM shops WHERE id = p_shop AND franchise_id = s.franchise_id AND status = 'approved' AND shop_type = 'flowers') THEN
    RAISE EXCEPTION 'Choose an approved flower shop of this city' USING ERRCODE = 'PW400';
  END IF;
  IF p_shop_pack_price IS NULL OR p_shop_pack_price <= 0 THEN RAISE EXCEPTION 'Enter what the shop gets for one pack' USING ERRCODE = 'PW400'; END IF;
  IF p_shop_pack_price * s.deliveries_planned > p_price THEN
    RAISE EXCEPTION 'The shop''s money (₹% × % days = ₹%) is more than the price ₹%', p_shop_pack_price, s.deliveries_planned,
      p_shop_pack_price * s.deliveries_planned, p_price USING ERRCODE = 'PW400';
  END IF;
  IF p_agent IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agents WHERE id = p_agent AND franchise_id = s.franchise_id AND status = 'approved') THEN
    RAISE EXCEPTION 'Choose an approved rider of this city' USING ERRCODE = 'PW400';
  END IF;
  UPDATE subscriptions SET price = round(p_price, 2), shop_id = p_shop, shop_pack_price = round(p_shop_pack_price, 2), agent_id = p_agent,
         team_message = NULLIF(trim(p_message), ''), quoted_at = now(), quoted_by = p_admin, status = 'quoted', updated_at = now()
   WHERE id = p_id;
END $$;

/** The team rang the customer (clears the "please call me" flag on the list) */
CREATE OR REPLACE FUNCTION fn_sub_called(p_id INT, p_admin INT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s subscriptions;
BEGIN
  s := fn_sub_lock(p_id);
  PERFORM fn_sub_team_check(s, p_admin);
  UPDATE subscriptions SET called_at = now(), updated_at = now() WHERE id = p_id;
END $$;

-- ---------------------------------------------------------------------------
-- Customer pays (UPI with transaction number, or "I will give cash")
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_sub_pay(p_id INT, p_customer INT, p_method TEXT, p_ref TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s subscriptions;
BEGIN
  s := fn_sub_lock(p_id);
  IF s.customer_id <> p_customer THEN RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'PW404'; END IF;
  IF s.status <> 'quoted' THEN RAISE EXCEPTION 'There is no price to pay yet' USING ERRCODE = 'PW409'; END IF;
  IF p_method NOT IN ('upi', 'cash') THEN RAISE EXCEPTION 'Choose UPI or cash' USING ERRCODE = 'PW400'; END IF;
  IF p_method = 'upi' AND (p_ref IS NULL OR trim(p_ref) !~ '^[A-Za-z0-9]{6,30}$') THEN
    RAISE EXCEPTION 'Type the UPI transaction number (UTR, 12 digits) from your UPI app' USING ERRCODE = 'PW400';
  END IF;
  UPDATE subscriptions SET pay_method = p_method, pay_ref = CASE WHEN p_method = 'upi' THEN trim(p_ref) END, paid_claimed_at = now(),
         status = 'payment_review', updated_at = now()
   WHERE id = p_id;
END $$;

-- ---------------------------------------------------------------------------
-- Team checks the money and activates: one delivery row per chosen day
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_sub_activate(p_id INT, p_admin INT, p_agent INT, p_method TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s subscriptions; v_start DATE; v_agent INT; v_method TEXT;
BEGIN
  s := fn_sub_lock(p_id);
  PERFORM fn_sub_team_check(s, p_admin);
  IF s.status = 'quoted' AND p_method = 'cash' THEN
    v_method := 'cash';                         -- the team took cash in person before the customer pressed anything
  ELSIF s.status = 'payment_review' THEN
    v_method := s.pay_method;
  ELSE
    RAISE EXCEPTION 'Activate after the customer has paid' USING ERRCODE = 'PW409';
  END IF;
  v_agent := COALESCE(p_agent, s.agent_id);
  IF v_agent IS NULL OR NOT EXISTS (SELECT 1 FROM agents WHERE id = v_agent AND franchise_id = s.franchise_id AND status = 'approved') THEN
    RAISE EXCEPTION 'Choose the morning rider for this customer' USING ERRCODE = 'PW400';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM shops WHERE id = s.shop_id AND status = 'approved') THEN
    RAISE EXCEPTION 'The chosen shop is not active any more — send a new price with another shop' USING ERRCODE = 'PW409';
  END IF;
  v_start := GREATEST(s.start_date, fn_ist_today() + 1);   -- if the start day passed while waiting, start tomorrow
  INSERT INTO subscription_deliveries (subscription_id, day, shop_id, agent_id, shop_amount)
  SELECT s.id, d, s.shop_id, v_agent, s.shop_pack_price FROM fn_sub_days(v_start, s.days_of_week, s.deliveries_planned) AS d;
  UPDATE subscriptions SET status = 'active', agent_id = v_agent, pay_method = v_method, start_date = v_start,
         end_date = (SELECT max(day) FROM subscription_deliveries WHERE subscription_id = s.id),
         activated_at = now(), activated_by = p_admin, updated_at = now()
   WHERE id = p_id;
END $$;

-- ---------------------------------------------------------------------------
-- Skip a day (until 8 pm the evening before) → one more day is added at the end; undo the same way
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_sub_can_change(p_day DATE) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
  SELECT p_day > fn_ist_today() + 1
      OR (p_day = fn_ist_today() + 1 AND (now() AT TIME ZONE 'Asia/Kolkata')::time < TIME '20:00')
$$;

CREATE OR REPLACE FUNCTION fn_sub_skip(p_id INT, p_customer INT, p_day DATE) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s subscriptions; d subscription_deliveries; v_next DATE;
BEGIN
  s := fn_sub_lock(p_id);
  IF s.customer_id <> p_customer THEN RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'PW404'; END IF;
  IF s.status <> 'active' THEN RAISE EXCEPTION 'Only an active subscription can skip days' USING ERRCODE = 'PW409'; END IF;
  SELECT * INTO d FROM subscription_deliveries WHERE subscription_id = p_id AND day = p_day FOR UPDATE;
  IF NOT FOUND OR d.status <> 'planned' THEN RAISE EXCEPTION 'There is no delivery to skip on that day' USING ERRCODE = 'PW409'; END IF;
  IF NOT fn_sub_can_change(p_day) THEN
    RAISE EXCEPTION 'Too late to skip this day — change it by 8 pm the evening before' USING ERRCODE = 'PW409';
  END IF;
  IF (SELECT count(*) FROM subscription_deliveries WHERE subscription_id = p_id AND status = 'skipped') >= s.deliveries_planned THEN
    RAISE EXCEPTION 'You have skipped as many days as the plan has. Please call us.' USING ERRCODE = 'PW409';
  END IF;
  UPDATE subscription_deliveries SET status = 'skipped', skipped_at = now() WHERE id = d.id;
  SELECT x INTO v_next FROM fn_sub_days(s.end_date + 1, s.days_of_week, 1) AS x;
  INSERT INTO subscription_deliveries (subscription_id, day, shop_id, agent_id, shop_amount)
  VALUES (p_id, v_next, s.shop_id, s.agent_id, s.shop_pack_price);
  UPDATE subscriptions SET end_date = v_next, updated_at = now() WHERE id = p_id;
END $$;

CREATE OR REPLACE FUNCTION fn_sub_unskip(p_id INT, p_customer INT, p_day DATE) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s subscriptions; d subscription_deliveries; v_last subscription_deliveries;
BEGIN
  s := fn_sub_lock(p_id);
  IF s.customer_id <> p_customer THEN RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'PW404'; END IF;
  IF s.status <> 'active' THEN RAISE EXCEPTION 'Only an active subscription can change days' USING ERRCODE = 'PW409'; END IF;
  SELECT * INTO d FROM subscription_deliveries WHERE subscription_id = p_id AND day = p_day FOR UPDATE;
  IF NOT FOUND OR d.status <> 'skipped' THEN RAISE EXCEPTION 'That day is not skipped' USING ERRCODE = 'PW409'; END IF;
  IF NOT fn_sub_can_change(p_day) THEN
    RAISE EXCEPTION 'Too late to change this day — change it by 8 pm the evening before' USING ERRCODE = 'PW409';
  END IF;
  SELECT * INTO v_last FROM subscription_deliveries WHERE subscription_id = p_id AND status = 'planned' ORDER BY day DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND OR v_last.day <= p_day THEN RAISE EXCEPTION 'That day cannot be brought back any more' USING ERRCODE = 'PW409'; END IF;
  DELETE FROM subscription_deliveries WHERE id = v_last.id;
  UPDATE subscription_deliveries SET status = 'planned', skipped_at = NULL WHERE id = d.id;
  UPDATE subscriptions SET end_date = (SELECT max(day) FROM subscription_deliveries WHERE subscription_id = p_id AND status <> 'cancelled'),
         updated_at = now() WHERE id = p_id;
END $$;

-- ---------------------------------------------------------------------------
-- Closing: customer cancels before activation, team declines, team stops an active one (with refund)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_sub_cancel(p_id INT, p_customer INT, p_reason TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s subscriptions;
BEGIN
  s := fn_sub_lock(p_id);
  IF s.customer_id <> p_customer THEN RAISE EXCEPTION 'Subscription not found' USING ERRCODE = 'PW404'; END IF;
  IF s.status NOT IN ('requested', 'quoted') THEN
    RAISE EXCEPTION '%', CASE WHEN s.status = 'payment_review' THEN 'You have paid — please call us to cancel and get your money back'
                              ELSE 'This subscription cannot be cancelled here — please call us' END USING ERRCODE = 'PW409';
  END IF;
  UPDATE subscriptions SET status = 'cancelled', close_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Cancelled by the customer'),
         closed_at = now(), updated_at = now() WHERE id = p_id;
END $$;

CREATE OR REPLACE FUNCTION fn_sub_decline(p_id INT, p_admin INT, p_reason TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s subscriptions;
BEGIN
  s := fn_sub_lock(p_id);
  PERFORM fn_sub_team_check(s, p_admin);
  IF s.status NOT IN ('requested', 'quoted', 'payment_review') THEN RAISE EXCEPTION 'This request is already closed or active' USING ERRCODE = 'PW409'; END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN RAISE EXCEPTION 'Give a reason for the customer' USING ERRCODE = 'PW400'; END IF;
  UPDATE subscriptions SET status = 'declined', close_reason = trim(p_reason), closed_at = now(), updated_at = now() WHERE id = p_id;
END $$;

CREATE OR REPLACE FUNCTION fn_sub_stop(p_id INT, p_admin INT, p_reason TEXT, p_refund NUMERIC) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s subscriptions;
BEGIN
  s := fn_sub_lock(p_id);
  PERFORM fn_sub_team_check(s, p_admin);
  IF s.status <> 'active' THEN RAISE EXCEPTION 'Only an active subscription can be stopped' USING ERRCODE = 'PW409'; END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN RAISE EXCEPTION 'Give a reason' USING ERRCODE = 'PW400'; END IF;
  IF COALESCE(p_refund, 0) < 0 OR COALESCE(p_refund, 0) > s.price THEN
    RAISE EXCEPTION 'The money back must be between ₹0 and ₹%', s.price USING ERRCODE = 'PW400';
  END IF;
  UPDATE subscription_deliveries SET status = 'cancelled' WHERE subscription_id = p_id AND status IN ('planned', 'packed') AND day > fn_ist_today();
  UPDATE subscriptions SET status = 'stopped', refund_amount = round(COALESCE(p_refund, 0), 2), close_reason = trim(p_reason),
         closed_at = now(), updated_at = now() WHERE id = p_id;
END $$;

/** Team changes the shop / pack money / rider of an active subscription: applies to every delivery not yet packed */
CREATE OR REPLACE FUNCTION fn_sub_change_team(p_id INT, p_admin INT, p_shop INT, p_shop_pack_price NUMERIC, p_agent INT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE s subscriptions;
BEGIN
  s := fn_sub_lock(p_id);
  PERFORM fn_sub_team_check(s, p_admin);
  IF s.status <> 'active' THEN RAISE EXCEPTION 'Only an active subscription can change shop or rider' USING ERRCODE = 'PW409'; END IF;
  IF NOT EXISTS (SELECT 1 FROM shops WHERE id = p_shop AND franchise_id = s.franchise_id AND status = 'approved' AND shop_type = 'flowers') THEN
    RAISE EXCEPTION 'Choose an approved flower shop of this city' USING ERRCODE = 'PW400';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM agents WHERE id = p_agent AND franchise_id = s.franchise_id AND status = 'approved') THEN
    RAISE EXCEPTION 'Choose an approved rider of this city' USING ERRCODE = 'PW400';
  END IF;
  IF p_shop_pack_price IS NULL OR p_shop_pack_price <= 0 THEN RAISE EXCEPTION 'Enter what the shop gets for one pack' USING ERRCODE = 'PW400'; END IF;
  UPDATE subscription_deliveries SET shop_id = p_shop, agent_id = p_agent, shop_amount = round(p_shop_pack_price, 2)
   WHERE subscription_id = p_id AND status = 'planned';
  UPDATE subscriptions SET shop_id = p_shop, agent_id = p_agent, shop_pack_price = round(p_shop_pack_price, 2), updated_at = now() WHERE id = p_id;
END $$;

-- ---------------------------------------------------------------------------
-- Every morning: shop packs, rider delivers. Team can correct a day.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_sub_packed(p_delivery INT, p_shop INT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE d subscription_deliveries;
BEGIN
  SELECT * INTO d FROM subscription_deliveries WHERE id = p_delivery FOR UPDATE;
  IF NOT FOUND OR d.shop_id <> p_shop THEN RAISE EXCEPTION 'Pack not found' USING ERRCODE = 'PW404'; END IF;
  IF d.status <> 'planned' THEN RAISE EXCEPTION 'This pack is already %', d.status USING ERRCODE = 'PW409'; END IF;
  IF d.day <> fn_ist_today() THEN RAISE EXCEPTION 'Packs are marked packed on their delivery morning' USING ERRCODE = 'PW409'; END IF;
  UPDATE subscription_deliveries SET status = 'packed', packed_at = now() WHERE id = p_delivery;
END $$;

CREATE OR REPLACE FUNCTION fn_sub_delivered(p_delivery INT, p_agent INT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE d subscription_deliveries;
BEGIN
  SELECT * INTO d FROM subscription_deliveries WHERE id = p_delivery FOR UPDATE;
  IF NOT FOUND OR d.agent_id IS DISTINCT FROM p_agent THEN RAISE EXCEPTION 'Drop not found' USING ERRCODE = 'PW404'; END IF;
  IF d.status NOT IN ('planned', 'packed') THEN RAISE EXCEPTION 'This drop is already %', d.status USING ERRCODE = 'PW409'; END IF;
  IF d.day <> fn_ist_today() THEN RAISE EXCEPTION 'Only today''s drops can be marked delivered' USING ERRCODE = 'PW409'; END IF;
  UPDATE subscription_deliveries SET status = 'delivered', delivered_at = now(), packed_at = COALESCE(packed_at, now()) WHERE id = p_delivery;
END $$;

CREATE OR REPLACE FUNCTION fn_sub_admin_mark(p_delivery INT, p_admin INT, p_status TEXT, p_note TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE d subscription_deliveries; s subscriptions;
BEGIN
  SELECT * INTO d FROM subscription_deliveries WHERE id = p_delivery FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Delivery not found' USING ERRCODE = 'PW404'; END IF;
  SELECT * INTO s FROM subscriptions WHERE id = d.subscription_id;
  PERFORM fn_sub_team_check(s, p_admin);
  IF p_status NOT IN ('delivered', 'missed') THEN RAISE EXCEPTION 'Mark it delivered or missed' USING ERRCODE = 'PW400'; END IF;
  IF d.status NOT IN ('planned', 'packed', 'missed', 'delivered') OR d.day > fn_ist_today() THEN
    RAISE EXCEPTION 'Only today''s or past deliveries can be corrected' USING ERRCODE = 'PW409';
  END IF;
  IF p_status = 'missed' AND (p_note IS NULL OR length(trim(p_note)) < 3) THEN RAISE EXCEPTION 'Say why it was missed' USING ERRCODE = 'PW400'; END IF;
  UPDATE subscription_deliveries SET status = p_status, note = NULLIF(trim(p_note), ''),
         delivered_at = CASE WHEN p_status = 'delivered' THEN COALESCE(delivered_at, now()) END
   WHERE id = p_delivery;
END $$;

/** Run often: yesterday's undelivered drops become "missed"; finished subscriptions become "completed" */
CREATE OR REPLACE FUNCTION fn_sub_tick() RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE v_missed INT; v_done INT;
BEGIN
  UPDATE subscription_deliveries SET status = 'missed', note = COALESCE(note, 'Not marked delivered that day')
   WHERE status IN ('planned', 'packed') AND day < fn_ist_today();
  GET DIAGNOSTICS v_missed = ROW_COUNT;
  UPDATE subscriptions s SET status = 'completed', closed_at = now(), updated_at = now()
   WHERE s.status = 'active' AND s.end_date < fn_ist_today()
     AND NOT EXISTS (SELECT 1 FROM subscription_deliveries d WHERE d.subscription_id = s.id AND d.status IN ('planned', 'packed'));
  GET DIAGNOSTICS v_done = ROW_COUNT;
  RETURN jsonb_build_object('missed', v_missed, 'completed', v_done);
END $$;

-- ---------------------------------------------------------------------------
-- Reports: one city (p_franchise) or all (NULL), money in by activation day, packs by delivery day
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_sub_summary(p_franchise INT, p_from DATE, p_to DATE) RETURNS JSONB LANGUAGE sql STABLE AS $$
  WITH s AS (SELECT * FROM subscriptions WHERE p_franchise IS NULL OR franchise_id = p_franchise),
       d AS (SELECT d.* FROM subscription_deliveries d JOIN s ON s.id = d.subscription_id),
       paid AS (SELECT * FROM s WHERE activated_at IS NOT NULL AND (activated_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to)
  SELECT jsonb_build_object(
    'from', p_from, 'to', p_to,
    'requested',        (SELECT count(*) FROM s WHERE status = 'requested'),
    'call_me',          (SELECT count(*) FROM s WHERE status IN ('requested','quoted') AND call_me AND called_at IS NULL),
    'quoted',           (SELECT count(*) FROM s WHERE status = 'quoted'),
    'payment_review',   (SELECT count(*) FROM s WHERE status = 'payment_review'),
    'active',           (SELECT count(*) FROM s WHERE status = 'active'),
    'ending_soon',      (SELECT count(*) FROM s WHERE status = 'active' AND end_date <= fn_ist_today() + 3),
    'activated',        (SELECT count(*) FROM paid),
    'collected',        (SELECT COALESCE(sum(price), 0) FROM paid),
    'collected_upi',    (SELECT COALESCE(sum(price), 0) FROM paid WHERE pay_method = 'upi'),
    'collected_cash',   (SELECT COALESCE(sum(price), 0) FROM paid WHERE pay_method = 'cash'),
    'refunds',          (SELECT COALESCE(sum(refund_amount), 0) FROM s WHERE status = 'stopped' AND (closed_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to),
    'packs_delivered',  (SELECT count(*) FROM d WHERE status = 'delivered' AND day BETWEEN p_from AND p_to),
    'packs_skipped',    (SELECT count(*) FROM d WHERE status = 'skipped' AND day BETWEEN p_from AND p_to),
    'packs_missed',     (SELECT count(*) FROM d WHERE status = 'missed' AND day BETWEEN p_from AND p_to),
    'packs_today',      (SELECT count(*) FROM d WHERE status IN ('planned','packed','delivered') AND day = fn_ist_today()),
    'packs_tomorrow',   (SELECT count(*) FROM d WHERE status IN ('planned','packed') AND day = fn_ist_today() + 1),
    'shop_cost',        (SELECT COALESCE(sum(shop_amount), 0) FROM d WHERE status = 'delivered' AND day BETWEEN p_from AND p_to),
    'shop_paid',        (SELECT COALESCE(sum(p.amount), 0) FROM subscription_shop_payouts p
                          WHERE (p_franchise IS NULL OR p.franchise_id = p_franchise) AND (p.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to),
    'shop_due',         (SELECT COALESCE(sum(shop_amount), 0) FROM d WHERE status = 'delivered')
                        - (SELECT COALESCE(sum(p.amount), 0) FROM subscription_shop_payouts p WHERE p_franchise IS NULL OR p.franchise_id = p_franchise),
    -- money already paid for packs still to come (the city owes these mornings to its customers)
    'prepaid_ahead',    (SELECT COALESCE(sum(round(s.price * (SELECT count(*) FROM subscription_deliveries x WHERE x.subscription_id = s.id AND x.status IN ('planned','packed'))
                                                   / s.deliveries_planned, 2)), 0) FROM s WHERE s.status = 'active')
  )
$$;

/** Per shop: packs delivered (in the period and all time), money earned, paid and still due */
CREATE OR REPLACE FUNCTION fn_sub_shop_dues(p_franchise INT, p_from DATE, p_to DATE)
RETURNS TABLE (shop_id INT, shop_name TEXT, franchise_id INT, packs INT, earned NUMERIC, packs_all INT, earned_all NUMERIC, paid_all NUMERIC, due NUMERIC)
LANGUAGE sql STABLE AS $$
  SELECT sh.id, sh.shop_name, sh.franchise_id,
         count(d.id) FILTER (WHERE d.status = 'delivered' AND d.day BETWEEN p_from AND p_to)::int,
         COALESCE(sum(d.shop_amount) FILTER (WHERE d.status = 'delivered' AND d.day BETWEEN p_from AND p_to), 0),
         count(d.id) FILTER (WHERE d.status = 'delivered')::int,
         COALESCE(sum(d.shop_amount) FILTER (WHERE d.status = 'delivered'), 0),
         COALESCE((SELECT sum(p.amount) FROM subscription_shop_payouts p WHERE p.shop_id = sh.id), 0),
         COALESCE(sum(d.shop_amount) FILTER (WHERE d.status = 'delivered'), 0) - COALESCE((SELECT sum(p.amount) FROM subscription_shop_payouts p WHERE p.shop_id = sh.id), 0)
    FROM shops sh JOIN subscription_deliveries d ON d.shop_id = sh.id
   WHERE p_franchise IS NULL OR sh.franchise_id = p_franchise
   GROUP BY sh.id, sh.shop_name, sh.franchise_id
   ORDER BY sh.shop_name
$$;
