-- "Big pooja? Get your price"
-- The customer sends a list (a ready-made pooja list such as Ayyappa Padi Pooja, or their own list).
-- The request goes to the CITY ADMIN team only (not to shops). The team phones local shops, agrees a price with one
-- shop and sends the customer a price. The customer may bargain at most 2 times (lower than the team's price, never
-- below 70 % of it). The team can make any price FINAL; after the customer's 2nd counter-offer the next price is
-- always final. When one side accepts the other's price, a normal order is placed for the chosen shop, already
-- accepted by it (agreed by phone), cash on delivery. These orders are never offered to riders automatically:
-- the city admin assigns the rider of their choice.

-- ---------------------------------------------------------------------------
-- Ready-made lists
-- ---------------------------------------------------------------------------
CREATE TABLE pooja_templates (
  id             SERIAL PRIMARY KEY,
  slug           TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  name_te        TEXT,
  description    TEXT,
  icon           TEXT NOT NULL DEFAULT '🪔',
  category_slug  TEXT,                                   -- shown as a card on this category page
  items          JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(items) = 'array'),   -- [{product_id, quantity}]
  sort_order     INT NOT NULL DEFAULT 0,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- amounts are in kg for loose flowers (turned into the product's 50 g packs) and in pieces for the rest
WITH lists(slug, name, name_te, description, icon, sort_order, items) AS (VALUES
  ('ayyappa-padi-pooja', 'Ayyappa Padi Pooja', 'అయ్యప్ప పడి పూజ',
   'Flowers, garlands and leaves for the 18 holy steps (padi) and Swamy pooja. Tell us the number of steps and swamis in the note.', '🪔', 0,
   '[["marigold-banti-loose",3],["loose-marigold-yellow",2],["chrysanthemum-chamanthi-loose",1],["loose-desi-roses",1],["loose-jasmine-buds",0.5],["lotus-tamara",18],["marigold-garland-big",1],["tulsi-mala",2],["mixed-flower-garland",4],["jasmine-malle-string",6],["tulasi-leaves",3],["mango-leaves",2],["banana-leaves",2]]'::jsonb),
  ('satyanarayana-vratham', 'Satyanarayana Vratham', 'సత్యనారాయణ వ్రతం',
   'Garlands, loose flowers and leaves for Satyanarayana Swamy vratham at home.', '🙏', 1,
   '[["marigold-garland",2],["rose-garland-temple",1],["jasmine-malle-string",4],["marigold-banti-loose",1],["chrysanthemum-chamanthi-loose",0.5],["loose-desi-roses",0.25],["tulasi-leaves",2],["mango-leaves",2],["banana-leaves",1]]'::jsonb),
  ('gruhapravesam', 'Gruhapravesam', 'గృహప్రవేశం',
   'Mango-leaf and marigold torans, garlands and pooja flowers for the house-warming.', '🏠', 2,
   '[["mango-leaves",4],["marigold-banti-loose",2],["marigold-garland",4],["rose-garland-temple",2],["jasmine-malle-string",6],["loose-desi-roses",0.5],["lotus-tamara",5],["banana-leaves",2]]'::jsonb)
)
INSERT INTO pooja_templates (slug, name, name_te, description, icon, category_slug, sort_order, items)
SELECT l.slug, l.name, l.name_te, l.description, l.icon, 'god-seasonal-flowers', l.sort_order,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('product_id', p.id,
                   'quantity', CASE WHEN p.unit_grams IS NOT NULL THEN GREATEST(1, round((x.e->>1)::numeric * 1000 / p.unit_grams))
                                    ELSE GREATEST(1, ceil((x.e->>1)::numeric)) END) ORDER BY x.ord)
                   FROM jsonb_array_elements(l.items) WITH ORDINALITY AS x(e, ord)
                   JOIN products p ON p.slug = x.e->>0 AND p.is_active), '[]')
  FROM lists l;

-- ---------------------------------------------------------------------------
-- The price talk
--   new       → the team must send a price
--   quoted    → the customer must accept, bargain (if allowed) or cancel   (is_final = no more bargaining)
--   countered → the team must accept the customer's price, send a new price, send a FINAL price or decline
--   accepted  → order placed (order_id) · cancelled (customer) · declined (team) · expired
-- ---------------------------------------------------------------------------
CREATE SEQUENCE price_request_no_seq START 101;

CREATE TABLE price_requests (
  id               SERIAL PRIMARY KEY,
  request_no       TEXT NOT NULL UNIQUE,
  franchise_id     INT NOT NULL REFERENCES franchises(id) ON DELETE RESTRICT,
  customer_id      INT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  template_id      INT REFERENCES pooja_templates(id) ON DELETE SET NULL,
  title            TEXT NOT NULL CHECK (length(title) BETWEEN 3 AND 80),
  pooja_date       DATE NOT NULL,
  time_slot        TEXT NOT NULL,
  address          JSONB NOT NULL,
  drop_lat         NUMERIC(9,6) NOT NULL,
  drop_lng         NUMERIC(9,6) NOT NULL,
  items            JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array'),   -- [{product_id, name, name_te, quantity, unit_label, unit_grams}]
  extras           JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(extras) = 'array'),  -- [{name, quantity}] in the customer's words
  customer_note    TEXT,
  status           TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','quoted','countered','accepted','cancelled','declined','expired')),
  shop_id          INT REFERENCES shops(id) ON DELETE RESTRICT,   -- the shop the team agreed the price with
  current_amount   NUMERIC(10,2),         -- the team's latest price (delivery included)
  customer_amount  NUMERIC(10,2),         -- the customer's latest counter-offer
  is_final         BOOLEAN NOT NULL DEFAULT FALSE,
  counter_count    INT NOT NULL DEFAULT 0 CHECK (counter_count BETWEEN 0 AND 2),
  expires_at       TIMESTAMPTZ,           -- the team's price is open for 48 hours
  order_id         INT,
  close_reason     TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_price_requests_franchise ON price_requests (franchise_id, status, created_at DESC);
CREATE INDEX idx_price_requests_customer ON price_requests (customer_id, created_at DESC);

-- Every price sent by either side, in order (the history both sides see)
CREATE TABLE price_offers (
  id            SERIAL PRIMARY KEY,
  request_id    INT NOT NULL REFERENCES price_requests(id) ON DELETE CASCADE,
  side          TEXT NOT NULL CHECK (side IN ('team','customer')),
  amount        NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  shop_id       INT REFERENCES shops(id) ON DELETE RESTRICT,
  lines         JSONB,                  -- team only: [{product_id|null, name, quantity, unit_label, unit_price}]
  delivery_fee  NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  discount      NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  is_final      BOOLEAN NOT NULL DEFAULT FALSE,
  message       TEXT,
  admin_id      INT REFERENCES admins(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_price_offers_request ON price_offers (request_id, id);

-- Orders made from an agreed price
ALTER TABLE orders
  ADD COLUMN source            TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app','price_request')),
  ADD COLUMN price_request_id  INT REFERENCES price_requests(id) ON DELETE SET NULL,
  ADD COLUMN discount          NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  ADD COLUMN scheduled_for     DATE,
  ADD COLUMN scheduled_slot    TEXT;
COMMENT ON COLUMN orders.discount IS 'Pooja orders: bargain discount. items_total = sum(order_items.line_total) - discount.';
ALTER TABLE price_requests ADD CONSTRAINT price_requests_order_fk FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL;
-- lines the team wrote in its own words (e.g. coconuts) have no catalogue product
ALTER TABLE order_items ALTER COLUMN product_id DROP NOT NULL;

-- ---------------------------------------------------------------------------
-- Rules
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_pr_slots() RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['Early morning (5–7 am)', 'Morning (7–10 am)', 'Late morning (10 am–1 pm)', 'Afternoon (1–4 pm)', 'Evening (4–7 pm)']
$$;

-- Lowest counter-offer: 70 % of the team's price, rounded up to the rupee
CREATE FUNCTION fn_pr_min_counter(p_amount NUMERIC) RETURNS NUMERIC LANGUAGE sql IMMUTABLE AS $$
  SELECT ceil(p_amount * 0.70)
$$;

-- Close talks nobody answered: the team's price is older than 48 h, or the pooja day has passed
CREATE FUNCTION fn_pr_expire() RETURNS INT LANGUAGE plpgsql AS $$
DECLARE n INT;
BEGIN
  UPDATE price_requests
     SET status = 'expired', updated_at = now(), expires_at = NULL,
         close_reason = CASE WHEN pooja_date < (now() AT TIME ZONE 'Asia/Kolkata')::date
                             THEN 'The pooja date has passed' ELSE 'No answer within 48 hours' END
   WHERE status IN ('new','quoted','countered')
     AND (pooja_date < (now() AT TIME ZONE 'Asia/Kolkata')::date
          OR (status = 'quoted' AND expires_at IS NOT NULL AND expires_at < now()));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- Lock an open talk (closing it first if its time is over)
CREATE FUNCTION fn_pr_lock(p_id INT) RETURNS price_requests LANGUAGE plpgsql AS $$
DECLARE r price_requests;
BEGIN
  PERFORM fn_pr_expire();
  SELECT * INTO r FROM price_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Price request not found' USING ERRCODE = 'PW404'; END IF;
  IF r.status = 'expired' THEN
    RAISE EXCEPTION 'This price request has expired (%). Please send a new one.', lower(COALESCE(r.close_reason, 'no answer in time')) USING ERRCODE = 'PW409';
  END IF;
  IF r.status NOT IN ('new','quoted','countered') THEN RAISE EXCEPTION 'This price request is already closed' USING ERRCODE = 'PW409'; END IF;
  RETURN r;
END $$;

CREATE FUNCTION fn_pr_team_check(p_r price_requests, p_admin_id INT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM admins WHERE id = p_admin_id AND franchise_id = p_r.franchise_id AND is_active) THEN
    RAISE EXCEPTION 'Price request not found' USING ERRCODE = 'PW404';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Customer: send a list.  p_items: [{product_id, quantity}]   p_extras: [{name, quantity}]
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_pr_create(p_customer_id INT, p_template_id INT, p_title TEXT, p_date DATE, p_slot TEXT,
                             p_address_id INT, p_items JSONB, p_extras JSONB, p_note TEXT)
RETURNS INT LANGUAGE plpgsql AS $$
DECLARE
  a RECORD; f RECORD; v_items JSONB; v_extras JSONB; v_wanted INT; v_id INT;
  v_today DATE := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM customers WHERE id = p_customer_id AND is_active) THEN
    RAISE EXCEPTION 'Your account is not active' USING ERRCODE = 'PW403';
  END IF;
  IF length(trim(COALESCE(p_title, ''))) NOT BETWEEN 3 AND 80 THEN RAISE EXCEPTION 'Give your pooja a name' USING ERRCODE = 'PW400'; END IF;
  IF p_date IS NULL OR p_date <= v_today THEN
    RAISE EXCEPTION 'Pooja orders are delivered from tomorrow onwards. Please pick tomorrow or a later day.' USING ERRCODE = 'PW400';
  END IF;
  IF p_date > v_today + 60 THEN RAISE EXCEPTION 'Please pick a day within the next 60 days' USING ERRCODE = 'PW400'; END IF;
  IF p_slot IS NULL OR NOT (p_slot = ANY (fn_pr_slots())) THEN RAISE EXCEPTION 'Choose a time for the pooja' USING ERRCODE = 'PW400'; END IF;

  SELECT * INTO a FROM customer_addresses WHERE id = p_address_id AND customer_id = p_customer_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Please choose the address for the pooja' USING ERRCODE = 'PW400'; END IF;
  SELECT * INTO f FROM franchises WHERE id = fn_franchise_for_point(a.lat, a.lng);
  IF NOT FOUND OR f.status <> 'active' THEN
    RAISE EXCEPTION 'Sorry, LocalPhoolwala does not deliver to this address yet' USING ERRCODE = 'PW400';
  END IF;

  IF jsonb_typeof(COALESCE(p_items, '[]')) <> 'array' OR jsonb_typeof(COALESCE(p_extras, '[]')) <> 'array' THEN
    RAISE EXCEPTION 'Check your list' USING ERRCODE = 'PW400';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(p_items, '[]')) e
              WHERE COALESCE(e->>'product_id', '') !~ '^[0-9]{1,9}$' OR COALESCE(e->>'quantity', '') !~ '^[0-9]{1,6}$'
                 OR (e->>'quantity')::int NOT BETWEEN 1 AND 5000) THEN
    RAISE EXCEPTION 'Check the amounts in your list' USING ERRCODE = 'PW400';
  END IF;
  -- the same product twice → one line; every product must still be on sale
  SELECT count(DISTINCT (e->>'product_id')::int) INTO v_wanted FROM jsonb_array_elements(COALESCE(p_items, '[]')) e;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('product_id', p.id, 'name', p.name, 'name_te', p.name_te, 'quantity', q.qty,
                                               'unit_label', p.unit_label, 'unit_grams', p.unit_grams) ORDER BY p.sort_order, p.id), '[]')
    INTO v_items
    FROM (SELECT (e->>'product_id')::int AS pid, sum((e->>'quantity')::int)::int AS qty
            FROM jsonb_array_elements(COALESCE(p_items, '[]')) e GROUP BY 1) q
    JOIN products p ON p.id = q.pid AND p.is_active;
  IF jsonb_array_length(v_items) <> v_wanted THEN
    RAISE EXCEPTION 'Some items in your list are no longer sold. Please remove them and try again.' USING ERRCODE = 'PW400';
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('name', left(trim(e->>'name'), 80), 'quantity', left(trim(COALESCE(e->>'quantity', '')), 40))), '[]')
    INTO v_extras
    FROM jsonb_array_elements(COALESCE(p_extras, '[]')) e WHERE length(trim(COALESCE(e->>'name', ''))) >= 2;
  IF jsonb_array_length(v_items) + jsonb_array_length(v_extras) = 0 THEN
    RAISE EXCEPTION 'Add at least one item to your list' USING ERRCODE = 'PW400';
  END IF;
  IF jsonb_array_length(v_items) > 60 OR jsonb_array_length(v_extras) > 40 THEN
    RAISE EXCEPTION 'Your list is too long. Please send it in two parts.' USING ERRCODE = 'PW400';
  END IF;

  INSERT INTO price_requests (request_no, franchise_id, customer_id, template_id, title, pooja_date, time_slot, address, drop_lat, drop_lng,
                              items, extras, customer_note)
  VALUES ('PR-' || f.code || '-' || nextval('price_request_no_seq'), f.id, p_customer_id,
          (SELECT id FROM pooja_templates WHERE id = p_template_id AND is_active), trim(p_title), p_date, p_slot,
          jsonb_build_object('label', a.label, 'contact_name', a.contact_name, 'contact_phone', a.contact_phone,
                             'line1', a.line1, 'landmark', a.landmark, 'city', a.city, 'pincode', a.pincode),
          a.lat, a.lng, v_items, v_extras, NULLIF(left(trim(COALESCE(p_note, '')), 500), ''))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- ---------------------------------------------------------------------------
-- City team: send a price (agreed with one shop by phone)
--   p_lines:  [{product_id|null, name, quantity, unit_label, unit_price}]
--   p_amount: the price to send, delivery included; NULL = the full total. Lower than the full total = discount.
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_pr_quote(p_id INT, p_admin_id INT, p_shop_id INT, p_lines JSONB, p_delivery_fee NUMERIC,
                            p_amount NUMERIC, p_final BOOLEAN, p_message TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r price_requests; v_lines JSONB; v_full NUMERIC; v_amount NUMERIC; v_final BOOLEAN;
BEGIN
  r := fn_pr_lock(p_id);
  PERFORM fn_pr_team_check(r, p_admin_id);
  IF r.status = 'quoted' AND r.is_final THEN
    RAISE EXCEPTION 'You already sent the FINAL price. The customer can only accept it or cancel now.' USING ERRCODE = 'PW409';
  END IF;
  IF p_shop_id IS NULL OR NOT EXISTS (SELECT 1 FROM shops WHERE id = p_shop_id AND franchise_id = r.franchise_id AND status = 'approved') THEN
    RAISE EXCEPTION 'Choose the shop you agreed the price with' USING ERRCODE = 'PW400';
  END IF;
  IF p_delivery_fee IS NULL OR p_delivery_fee < 0 OR p_delivery_fee > 5000 THEN
    RAISE EXCEPTION 'Check the delivery charge' USING ERRCODE = 'PW400';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 OR jsonb_array_length(p_lines) > 80 THEN
    RAISE EXCEPTION 'Add at least one line with a price' USING ERRCODE = 'PW400';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_lines) e
              WHERE length(trim(COALESCE(e->>'name', ''))) < 2
                 OR COALESCE(e->>'quantity', '') !~ '^[0-9]{1,6}$' OR (e->>'quantity')::int < 1
                 OR COALESCE(e->>'unit_price', '') !~ '^[0-9]{1,7}(\.[0-9]{1,2})?$' OR (e->>'unit_price')::numeric <= 0
                 OR (NULLIF(e->>'product_id', '') IS NOT NULL
                     AND (e->>'product_id' !~ '^[0-9]{1,9}$' OR NOT EXISTS (SELECT 1 FROM products p WHERE p.id = (e->>'product_id')::int)))) THEN
    RAISE EXCEPTION 'Every line needs a name, a whole quantity and a price above ₹0' USING ERRCODE = 'PW400';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('product_id', NULLIF(e->>'product_id', '')::int, 'name', left(trim(e->>'name'), 120),
                                      'quantity', (e->>'quantity')::int,
                                      'unit_label', left(COALESCE(NULLIF(trim(e->>'unit_label'), ''), 'set'), 40),
                                      'unit_price', round((e->>'unit_price')::numeric, 2)) ORDER BY ord)
    INTO v_lines FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS x(e, ord);
  SELECT sum((e->>'quantity')::int * (e->>'unit_price')::numeric) + p_delivery_fee INTO v_full FROM jsonb_array_elements(v_lines) e;
  v_amount := round(COALESCE(p_amount, v_full), 2);
  IF v_amount > v_full THEN
    RAISE EXCEPTION 'The price cannot be more than the full total (₹%). Change the item prices instead.', v_full USING ERRCODE = 'PW400';
  END IF;
  IF v_amount < p_delivery_fee + 1 THEN RAISE EXCEPTION 'The price must be more than the delivery charge' USING ERRCODE = 'PW400'; END IF;
  IF r.status = 'countered' AND v_amount <= r.customer_amount THEN
    RAISE EXCEPTION 'The customer offered ₹%. Use "Accept ₹%" instead.', r.customer_amount, r.customer_amount USING ERRCODE = 'PW400';
  END IF;
  IF r.current_amount IS NOT NULL AND v_amount > r.current_amount THEN
    RAISE EXCEPTION 'A new price cannot be more than your last price (₹%)', r.current_amount USING ERRCODE = 'PW400';
  END IF;
  -- after the customer's last counter-offer, the next price is always final
  v_final := COALESCE(p_final, FALSE) OR r.counter_count >= 2;

  INSERT INTO price_offers (request_id, side, amount, shop_id, lines, delivery_fee, discount, is_final, message, admin_id)
  VALUES (r.id, 'team', v_amount, p_shop_id, v_lines, p_delivery_fee, v_full - v_amount, v_final,
          NULLIF(left(trim(COALESCE(p_message, '')), 300), ''), p_admin_id);
  UPDATE price_requests SET status = 'quoted', current_amount = v_amount, is_final = v_final, shop_id = p_shop_id,
                            expires_at = now() + interval '48 hours', updated_at = now()
   WHERE id = r.id;
END $$;

-- Customer: bargain (at most 2 times, lower than the team's price, at least 70 % of it)
CREATE FUNCTION fn_pr_counter(p_id INT, p_customer_id INT, p_amount NUMERIC, p_message TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r price_requests; v_amount NUMERIC;
BEGIN
  r := fn_pr_lock(p_id);
  IF r.customer_id <> p_customer_id THEN RAISE EXCEPTION 'Price request not found' USING ERRCODE = 'PW404'; END IF;
  IF r.status <> 'quoted' THEN RAISE EXCEPTION 'Please wait for our price' USING ERRCODE = 'PW409'; END IF;
  IF r.is_final THEN RAISE EXCEPTION 'This is our final price. You can accept it or cancel.' USING ERRCODE = 'PW409'; END IF;
  IF r.counter_count >= 2 THEN RAISE EXCEPTION 'You have used both your counter-offers' USING ERRCODE = 'PW409'; END IF;
  IF p_amount IS NULL THEN RAISE EXCEPTION 'Enter your price' USING ERRCODE = 'PW400'; END IF;
  v_amount := round(p_amount);
  IF v_amount >= r.current_amount THEN
    RAISE EXCEPTION 'Your price must be lower than our price (₹%)', r.current_amount USING ERRCODE = 'PW400';
  END IF;
  IF v_amount < fn_pr_min_counter(r.current_amount) THEN
    RAISE EXCEPTION 'The lowest price you can offer is ₹% (70%% of ₹%)', fn_pr_min_counter(r.current_amount), r.current_amount USING ERRCODE = 'PW400';
  END IF;
  INSERT INTO price_offers (request_id, side, amount, message) VALUES (r.id, 'customer', v_amount, NULLIF(left(trim(COALESCE(p_message, '')), 300), ''));
  UPDATE price_requests SET status = 'countered', customer_amount = v_amount, counter_count = counter_count + 1,
                            expires_at = NULL, updated_at = now()
   WHERE id = r.id;
END $$;

CREATE FUNCTION fn_pr_cancel(p_id INT, p_customer_id INT, p_reason TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r price_requests;
BEGIN
  r := fn_pr_lock(p_id);
  IF r.customer_id <> p_customer_id THEN RAISE EXCEPTION 'Price request not found' USING ERRCODE = 'PW404'; END IF;
  UPDATE price_requests SET status = 'cancelled', expires_at = NULL, updated_at = now(),
                            close_reason = COALESCE(NULLIF(left(trim(COALESCE(p_reason, '')), 200), ''), 'Cancelled by the customer')
   WHERE id = r.id;
END $$;

CREATE FUNCTION fn_pr_decline(p_id INT, p_admin_id INT, p_reason TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r price_requests;
BEGIN
  IF length(trim(COALESCE(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Please give a reason' USING ERRCODE = 'PW400'; END IF;
  r := fn_pr_lock(p_id);
  PERFORM fn_pr_team_check(r, p_admin_id);
  UPDATE price_requests SET status = 'declined', close_reason = left(trim(p_reason), 200), expires_at = NULL, updated_at = now() WHERE id = r.id;
END $$;

-- ---------------------------------------------------------------------------
-- Agreed price → a normal order for the chosen shop, already accepted (agreed by phone), cash on delivery.
-- items_total = Σ lines − discount; the delivery charge and the city's commission rules apply as usual.
-- No stock is taken from the shop's app menu (the shop prepares this order separately).
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_pr_place_order(p_r price_requests, p_offer price_offers, p_actor TEXT, p_actor_id INT)
RETURNS INT LANGUAGE plpgsql AS $$
DECLARE s RECORD; f RECORD; m RECORD; line JSONB; v_lines_total NUMERIC; v_items NUMERIC; v_order INT;
BEGIN
  IF p_offer.id IS NULL OR p_offer.lines IS NULL THEN RAISE EXCEPTION 'We have not sent a price yet' USING ERRCODE = 'PW409'; END IF;
  SELECT * INTO s FROM shops WHERE id = p_offer.shop_id;
  IF NOT FOUND OR s.status <> 'approved' THEN
    RAISE EXCEPTION 'The shop is not available any more. Please wait for a new price.' USING ERRCODE = 'PW409';
  END IF;
  SELECT * INTO f FROM franchises WHERE id = p_r.franchise_id;
  SELECT sum((e->>'quantity')::int * (e->>'unit_price')::numeric) INTO v_lines_total FROM jsonb_array_elements(p_offer.lines) e;
  v_items := p_offer.amount - p_offer.delivery_fee;
  SELECT * INTO m FROM fn_money_split(v_items, p_offer.delivery_fee, f.agent_payout, f.commission_pct, f.franchise_share_pct, f.delivery_fee_to);

  INSERT INTO orders (
    order_no, franchise_id, customer_id, shop_id, status, accepted_at, address, drop_lat, drop_lng, distance_km,
    items_total, delivery_fee, total, commission_pct, franchise_share_pct, delivery_fee_to,
    commission_amount, shop_earning, agent_earning, platform_income, franchise_earning, hq_earning,
    payment_method, delivery_otp, customer_note, source, price_request_id, discount, scheduled_for, scheduled_slot)
  VALUES (
    'PW-' || f.code || '-' || nextval('order_no_seq'), f.id, p_r.customer_id, s.id, 'accepted', now(), p_r.address, p_r.drop_lat, p_r.drop_lng,
    round(fn_distance_km(s.lat, s.lng, p_r.drop_lat, p_r.drop_lng)::numeric, 2),
    v_items, p_offer.delivery_fee, p_offer.amount, f.commission_pct, f.franchise_share_pct, f.delivery_fee_to,
    m.commission_amount, m.shop_earning, m.agent_earning, m.platform_income, m.franchise_earning, m.hq_earning,
    'cod', lpad((floor(random() * 10000))::int::text, 4, '0'),
    '🪔 ' || p_r.title || ' · ' || to_char(p_r.pooja_date, 'DD Mon YYYY') || ', ' || p_r.time_slot || ' · price agreed in ' || p_r.request_no
      || COALESCE(' · ' || p_r.customer_note, ''),
    'price_request', p_r.id, v_lines_total - v_items, p_r.pooja_date, p_r.time_slot)
  RETURNING id INTO v_order;

  FOR line IN SELECT * FROM jsonb_array_elements(p_offer.lines) LOOP
    INSERT INTO order_items (order_id, product_id, product_name, unit_label, unit_grams, unit_price, quantity, line_total)
    VALUES (v_order, NULLIF(line->>'product_id', '')::int, line->>'name', line->>'unit_label',
            (SELECT unit_grams FROM products WHERE id = NULLIF(line->>'product_id', '')::int),
            (line->>'unit_price')::numeric, (line->>'quantity')::int, (line->>'quantity')::int * (line->>'unit_price')::numeric);
  END LOOP;

  PERFORM fn_order_event(v_order, 'placed', p_actor, p_actor_id, 'Price ₹' || p_offer.amount || ' agreed in ' || p_r.request_no);
  PERFORM fn_order_event(v_order, 'accepted', 'admin', p_offer.admin_id, s.shop_name || ' agreed by phone · the city team will assign the rider');
  UPDATE price_requests SET status = 'accepted', order_id = v_order, current_amount = p_offer.amount, expires_at = NULL, updated_at = now()
   WHERE id = p_r.id;
  RETURN v_order;
END $$;

-- Customer accepts the team's price
CREATE FUNCTION fn_pr_accept(p_id INT, p_customer_id INT) RETURNS INT LANGUAGE plpgsql AS $$
DECLARE r price_requests; o price_offers;
BEGIN
  r := fn_pr_lock(p_id);
  IF r.customer_id <> p_customer_id THEN RAISE EXCEPTION 'Price request not found' USING ERRCODE = 'PW404'; END IF;
  IF r.status <> 'quoted' THEN RAISE EXCEPTION 'Please wait for our price' USING ERRCODE = 'PW409'; END IF;
  SELECT * INTO o FROM price_offers WHERE request_id = r.id AND side = 'team' ORDER BY id DESC LIMIT 1;
  RETURN fn_pr_place_order(r, o, 'customer', p_customer_id);
END $$;

-- Team accepts the customer's counter-offer (same shop and lines, at the customer's price)
CREATE FUNCTION fn_pr_accept_counter(p_id INT, p_admin_id INT) RETURNS INT LANGUAGE plpgsql AS $$
DECLARE r price_requests; last price_offers; o price_offers;
BEGIN
  r := fn_pr_lock(p_id);
  PERFORM fn_pr_team_check(r, p_admin_id);
  IF r.status <> 'countered' THEN RAISE EXCEPTION 'There is no counter-offer to accept' USING ERRCODE = 'PW409'; END IF;
  SELECT * INTO last FROM price_offers WHERE request_id = r.id AND side = 'team' ORDER BY id DESC LIMIT 1;
  IF r.customer_amount < last.delivery_fee + 1 THEN RAISE EXCEPTION 'This price does not cover the delivery charge' USING ERRCODE = 'PW400'; END IF;
  INSERT INTO price_offers (request_id, side, amount, shop_id, lines, delivery_fee, discount, is_final, message, admin_id)
  VALUES (r.id, 'team', r.customer_amount, last.shop_id, last.lines, last.delivery_fee,
          last.amount + last.discount - r.customer_amount, TRUE, 'Your price is accepted', p_admin_id)
  RETURNING * INTO o;
  RETURN fn_pr_place_order(r, o, 'admin', p_admin_id);
END $$;

-- ---------------------------------------------------------------------------
-- Riders: pooja orders are assigned by the city admin by hand, never offered automatically.
-- The original offer logic keeps working for app orders under its new name.
-- ---------------------------------------------------------------------------
ALTER FUNCTION fn_dispatch(INT) RENAME TO fn_dispatch_auto;
CREATE FUNCTION fn_dispatch(p_order_id INT) RETURNS INT LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM orders WHERE id = p_order_id AND source = 'price_request') THEN RETURN 0; END IF;
  RETURN fn_dispatch_auto(p_order_id);
END $$;

-- A pooja order took no stock from the shop's app menu, so cancelling it gives none back
CREATE OR REPLACE FUNCTION fn_restore_stock(p_order_id INT)
RETURNS VOID LANGUAGE sql AS $$
  UPDATE shop_products sp SET stock_qty = sp.stock_qty + oi.quantity, updated_at = now()
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
   WHERE oi.order_id = p_order_id AND sp.shop_id = o.shop_id AND sp.product_id = oi.product_id AND o.source = 'app';
$$;
