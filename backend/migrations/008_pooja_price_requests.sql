-- Pooja price requests: the customer sends a list (from a ready-made pooja list such as Ayyappa Padi Pooja),
-- the shop sends a price, the customer may bargain (at most 2 counter-offers, never below 70 % of the
-- shop's price), the shop can mark a price FINAL, and when the customer accepts, a normal order is placed.

-- ---------------------------------------------------------------------------
-- Ready-made lists the owner manages (Admin → Price requests → Pooja lists)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pooja_templates (
  id               SERIAL PRIMARY KEY,
  slug             TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  name_te          TEXT,
  description      TEXT,
  icon             TEXT NOT NULL DEFAULT '🪔',
  category_slug    TEXT,                                  -- also shown as a card on this category page
  items            JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array'),  -- [{product_id, quantity}]
  min_notice_hours INT NOT NULL DEFAULT 24 CHECK (min_notice_hours BETWEEN 0 AND 720),
  sort_order       INT NOT NULL DEFAULT 0,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- One price talk per request
-- status / whose turn:
--   new       → shop must send a price
--   quoted    → customer must accept, bargain (if allowed) or cancel   (is_final = no more bargaining)
--   countered → shop must accept the customer's price, counter, send FINAL or decline
--   accepted  → order placed (order_id)
--   cancelled (customer) · declined (shop) · expired (48 h without answer, or pooja date passed)
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS price_request_number_seq START 101;

CREATE TABLE IF NOT EXISTS price_requests (
  id               SERIAL PRIMARY KEY,
  request_number   TEXT NOT NULL UNIQUE DEFAULT ('PR-' || nextval('price_request_number_seq')),
  customer_id      INT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  template_id      INT REFERENCES pooja_templates(id) ON DELETE SET NULL,
  title            TEXT NOT NULL,
  pooja_date       DATE NOT NULL,
  slot_id          INT REFERENCES delivery_slots(id) ON DELETE SET NULL,
  slot_label       TEXT NOT NULL,
  window_start     TIMESTAMPTZ NOT NULL,
  window_end       TIMESTAMPTZ NOT NULL,
  area_id          INT REFERENCES delivery_areas(id) ON DELETE SET NULL,
  address          JSONB NOT NULL,
  items            JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array'),     -- [{product_id, name, quantity, unit}]
  extras           JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(extras) = 'array'),  -- [{name, quantity}] free text
  customer_note    TEXT,
  status           TEXT NOT NULL DEFAULT 'new'
                   CHECK (status IN ('new', 'quoted', 'countered', 'accepted', 'cancelled', 'declined', 'expired')),
  current_amount   NUMERIC(10,2),          -- the shop's latest price
  customer_amount  NUMERIC(10,2),          -- the customer's latest counter-offer
  is_final         BOOLEAN NOT NULL DEFAULT FALSE,
  counter_count    INT NOT NULL DEFAULT 0 CHECK (counter_count BETWEEN 0 AND 2),
  expires_at       TIMESTAMPTZ,            -- shop price valid until (48 h)
  order_id         INT REFERENCES orders(id) ON DELETE SET NULL,
  close_reason     TEXT,
  seen_by_shop_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS price_requests_customer ON price_requests (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS price_requests_status ON price_requests (status, created_at DESC);

-- Every price sent, by either side, in order (the history both sides see)
CREATE TABLE IF NOT EXISTS price_offers (
  id            SERIAL PRIMARY KEY,
  request_id    INT NOT NULL REFERENCES price_requests(id) ON DELETE CASCADE,
  side          TEXT NOT NULL CHECK (side IN ('shop', 'customer')),
  amount        NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  lines         JSONB,          -- shop only: [{product_id|null, name, quantity, unit, unit_price}]
  extra_charge  NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (extra_charge >= 0),   -- decoration / delivery
  discount      NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  is_final      BOOLEAN NOT NULL DEFAULT FALSE,
  message       TEXT,
  admin_id      INT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS price_offers_request ON price_offers (request_id, id);

-- Orders made from an agreed price
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_source_check;
ALTER TABLE orders ADD CONSTRAINT orders_source_check CHECK (source IN ('web', 'quotation', 'price_request'));

DROP TRIGGER IF EXISTS pooja_templates_updated_at ON pooja_templates;
CREATE TRIGGER pooja_templates_updated_at BEFORE UPDATE ON pooja_templates FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();
DROP TRIGGER IF EXISTS price_requests_updated_at ON price_requests;
CREATE TRIGGER price_requests_updated_at BEFORE UPDATE ON price_requests FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ---------------------------------------------------------------------------
-- Money and bargaining rules (one place, used by the API)
-- ---------------------------------------------------------------------------

-- Shop price for a list: Σ round(quantity × unit_price) + extra charge − discount
CREATE OR REPLACE FUNCTION fn_offer_amount(p_lines JSONB, p_extra NUMERIC, p_discount NUMERIC)
RETURNS NUMERIC LANGUAGE sql IMMUTABLE AS $$
  SELECT ROUND(fn_quotation_subtotal(p_lines) + COALESCE(p_extra, 0) - COALESCE(p_discount, 0), 2)
$$;

-- Lowest counter-offer the customer may make: 70 % of the shop's current price, rounded up to the rupee
CREATE OR REPLACE FUNCTION fn_min_counter(p_shop_amount NUMERIC)
RETURNS NUMERIC LANGUAGE sql IMMUTABLE AS $$
  SELECT CEIL(p_shop_amount * 0.70)
$$;

-- Close talks nobody answered: shop price older than 48 h, or the pooja day has passed. Returns how many.
CREATE OR REPLACE FUNCTION fn_expire_price_requests()
RETURNS INT LANGUAGE plpgsql AS $$
DECLARE n INT;
BEGIN
  UPDATE price_requests
     SET status = 'expired',
         close_reason = CASE WHEN pooja_date < (now() AT TIME ZONE 'Asia/Kolkata')::date
                             THEN 'The pooja date has passed' ELSE 'No answer within 48 hours' END
   WHERE status IN ('new', 'quoted', 'countered')
     AND (pooja_date < (now() AT TIME ZONE 'Asia/Kolkata')::date
          OR (status = 'quoted' AND expires_at IS NOT NULL AND expires_at < now()));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
