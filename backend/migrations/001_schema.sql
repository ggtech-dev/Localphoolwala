-- 001_schema.sql
-- LocalPhoolwala franchise marketplace: core tables.
-- Conventions: money NUMERIC(10,2); time TIMESTAMPTZ (sessions run in Asia/Kolkata);
-- coordinates NUMERIC(9,6); every franchise-owned row carries franchise_id (multi-tenancy).

-- ---------------------------------------------------------------------------
-- Platform settings (super admin)
-- ---------------------------------------------------------------------------
CREATE TABLE platform_settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  description TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO platform_settings (key, value, description) VALUES
  ('shop_accept_timeout_minutes', '10', 'A new order the shop has not accepted within this time is cancelled automatically'),
  ('agent_offer_seconds',         '60', 'How long a delivery partner has to accept an order offer'),
  ('agent_offer_batch_size',      '3',  'How many nearest delivery partners receive an offer at the same time'),
  ('agent_location_fresh_minutes','10', 'A delivery partner counts as reachable only if their location is newer than this'),
  ('agent_speed_kmph',            '20', 'Average delivery speed used for delivery time estimates'),
  ('support_phone',               '"+91 86886 87412"', 'Customer support number shown in all apps');

-- ---------------------------------------------------------------------------
-- Super admins (headquarters)
-- ---------------------------------------------------------------------------
CREATE TABLE super_admins (
  id             SERIAL PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  name           TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Franchises: one per city / district. Fees are set only by the super admin.
-- ---------------------------------------------------------------------------
CREATE TABLE franchises (
  id                      SERIAL PRIMARY KEY,
  code                    TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z]{2,5}$'),
  name                    TEXT NOT NULL,
  district                TEXT NOT NULL,
  state                   TEXT NOT NULL DEFAULT 'Telangana',
  center_lat              NUMERIC(9,6) NOT NULL CHECK (center_lat BETWEEN -90 AND 90),
  center_lng              NUMERIC(9,6) NOT NULL CHECK (center_lng BETWEEN -180 AND 180),
  service_radius_km       NUMERIC(6,2) NOT NULL DEFAULT 15 CHECK (service_radius_km > 0),
  shop_radius_km          NUMERIC(6,2) NOT NULL DEFAULT 8  CHECK (shop_radius_km > 0),   -- customer sees shops within this distance
  agent_radius_km         NUMERIC(6,2) NOT NULL DEFAULT 6  CHECK (agent_radius_km > 0),  -- partners offered an order within this distance of the shop
  delivery_fee            NUMERIC(10,2) NOT NULL DEFAULT 50 CHECK (delivery_fee >= 0),   -- customer pays per order
  agent_payout            NUMERIC(10,2) NOT NULL DEFAULT 40 CHECK (agent_payout >= 0),   -- delivery partner earns per delivered order
  commission_pct          NUMERIC(5,2)  NOT NULL DEFAULT 10 CHECK (commission_pct BETWEEN 0 AND 100),  -- platform commission on item value
  franchise_share_pct     NUMERIC(5,2)  NOT NULL DEFAULT 70 CHECK (franchise_share_pct BETWEEN 0 AND 100), -- franchise's share of platform income
  min_order_amount        NUMERIC(10,2) NOT NULL DEFAULT 99 CHECK (min_order_amount >= 0),
  owner_name              TEXT,
  owner_phone             TEXT,
  agreement_start         DATE,
  status                  TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every change to a franchise's money settings is kept (who, when, old → new)
CREATE TABLE franchise_fee_history (
  id             SERIAL PRIMARY KEY,
  franchise_id   INT NOT NULL REFERENCES franchises(id) ON DELETE CASCADE,
  field          TEXT NOT NULL,
  old_value      NUMERIC(10,2),
  new_value      NUMERIC(10,2),
  changed_by     INT REFERENCES super_admins(id) ON DELETE SET NULL,
  changed_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Franchise admins (one city each)
-- ---------------------------------------------------------------------------
CREATE TABLE admins (
  id             SERIAL PRIMARY KEY,
  franchise_id   INT NOT NULL REFERENCES franchises(id) ON DELETE RESTRICT,
  email          TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  name           TEXT NOT NULL,
  phone          TEXT,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT 'manager' CHECK (role IN ('manager','staff')),
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_by     INT REFERENCES super_admins(id) ON DELETE SET NULL,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_admins_franchise ON admins (franchise_id);

-- ---------------------------------------------------------------------------
-- Master catalogue (super admin). Shops choose items from it and set their own price & stock.
-- ---------------------------------------------------------------------------
CREATE TABLE categories (
  id           SERIAL PRIMARY KEY,
  slug         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  name_te      TEXT,
  description  TEXT,
  icon         TEXT,
  image_url    TEXT,
  sort_order   INT NOT NULL DEFAULT 0,
  is_visible   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id               SERIAL PRIMARY KEY,
  slug             TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  name_te          TEXT,
  description      TEXT,
  sell_unit        TEXT NOT NULL CHECK (sell_unit IN ('piece','bunch','garland','string','set','pack','basket','box','weight')),
  unit_label       TEXT NOT NULL,                 -- what one unit is: "50 g", "1 mura (approx. 1.2 m)", "12 stems"
  unit_grams       INT CHECK (unit_grams > 0),    -- weight items only: grams in one unit
  suggested_price  NUMERIC(10,2) CHECK (suggested_price >= 0),
  max_qty          INT NOT NULL DEFAULT 50 CHECK (max_qty > 0),
  image_url        TEXT,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order       INT NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((sell_unit = 'weight') = (unit_grams IS NOT NULL))
);

CREATE TABLE product_categories (
  product_id   INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  category_id  INT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, category_id)
);
CREATE INDEX idx_product_categories_category ON product_categories (category_id);

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------
CREATE TABLE customers (
  id             SERIAL PRIMARY KEY,
  phone          TEXT NOT NULL UNIQUE CHECK (phone ~ '^[6-9][0-9]{9}$'),
  name           TEXT NOT NULL,
  email          TEXT,
  password_hash  TEXT NOT NULL,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE customer_addresses (
  id             SERIAL PRIMARY KEY,
  customer_id    INT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label          TEXT NOT NULL DEFAULT 'Home',
  contact_name   TEXT NOT NULL,
  contact_phone  TEXT NOT NULL CHECK (contact_phone ~ '^[6-9][0-9]{9}$'),
  line1          TEXT NOT NULL,
  landmark       TEXT,
  city           TEXT NOT NULL,
  pincode        TEXT NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  lat            NUMERIC(9,6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng            NUMERIC(9,6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  is_default     BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_addresses_customer ON customer_addresses (customer_id) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- Shops (merchants). Sign up in the Shop app → franchise admin approves.
-- ---------------------------------------------------------------------------
CREATE SEQUENCE shop_code_seq START 1;

CREATE TABLE shops (
  id                 SERIAL PRIMARY KEY,
  franchise_id       INT NOT NULL REFERENCES franchises(id) ON DELETE RESTRICT,
  code               TEXT NOT NULL UNIQUE,
  shop_name          TEXT NOT NULL,
  owner_name         TEXT NOT NULL,
  phone              TEXT NOT NULL UNIQUE CHECK (phone ~ '^[6-9][0-9]{9}$'),
  email              TEXT,
  password_hash      TEXT NOT NULL,
  address_line       TEXT NOT NULL,
  landmark           TEXT,
  pincode            TEXT NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  lat                NUMERIC(9,6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng                NUMERIC(9,6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  gstin              TEXT,
  trade_licence_no   TEXT,
  bank_account_name  TEXT,
  bank_account_no    TEXT,
  bank_ifsc          TEXT,
  upi_id             TEXT,
  photo_url          TEXT,
  documents          JSONB NOT NULL DEFAULT '{}',  -- {"licence": "/files/…", "id_proof": "/files/…"}
  opens_at           TIME NOT NULL DEFAULT '06:00',
  closes_at          TIME NOT NULL DEFAULT '21:00',
  prep_minutes       INT NOT NULL DEFAULT 15 CHECK (prep_minutes BETWEEN 1 AND 240),
  is_open            BOOLEAN NOT NULL DEFAULT FALSE,   -- owner's open / closed switch
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','suspended')),
  status_reason      TEXT,
  reviewed_by        INT REFERENCES admins(id) ON DELETE SET NULL,
  reviewed_at        TIMESTAMPTZ,
  rating_sum         INT NOT NULL DEFAULT 0,
  rating_count       INT NOT NULL DEFAULT 0,
  last_login_at      TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_shops_franchise ON shops (franchise_id, status);

CREATE TABLE shop_products (
  shop_id       INT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  product_id    INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price         NUMERIC(10,2) NOT NULL CHECK (price > 0),
  stock_qty     INT NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),   -- units in stock (weight items: units of unit_grams)
  is_available  BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id, product_id)
);
CREATE INDEX idx_shop_products_product ON shop_products (product_id);

-- ---------------------------------------------------------------------------
-- Delivery partners. Sign up in the Partner app → franchise admin approves.
-- ---------------------------------------------------------------------------
CREATE SEQUENCE agent_code_seq START 1;

CREATE TABLE agents (
  id                 SERIAL PRIMARY KEY,
  franchise_id       INT NOT NULL REFERENCES franchises(id) ON DELETE RESTRICT,
  code               TEXT NOT NULL UNIQUE,
  name               TEXT NOT NULL,
  phone              TEXT NOT NULL UNIQUE CHECK (phone ~ '^[6-9][0-9]{9}$'),
  password_hash      TEXT NOT NULL,
  vehicle_type       TEXT NOT NULL CHECK (vehicle_type IN ('bike','scooter','ev_scooter','cycle')),
  vehicle_number     TEXT,
  driving_licence_no TEXT,
  aadhaar_last4      TEXT CHECK (aadhaar_last4 ~ '^[0-9]{4}$'),
  bank_account_name  TEXT,
  bank_account_no    TEXT,
  bank_ifsc          TEXT,
  upi_id             TEXT,
  photo_url          TEXT,
  documents          JSONB NOT NULL DEFAULT '{}',
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','suspended')),
  status_reason      TEXT,
  reviewed_by        INT REFERENCES admins(id) ON DELETE SET NULL,
  reviewed_at        TIMESTAMPTZ,
  is_online          BOOLEAN NOT NULL DEFAULT FALSE,
  lat                NUMERIC(9,6),
  lng                NUMERIC(9,6),
  location_at        TIMESTAMPTZ,
  rating_sum         INT NOT NULL DEFAULT 0,
  rating_count       INT NOT NULL DEFAULT 0,
  last_login_at      TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_agents_dispatch ON agents (franchise_id, status, is_online);

-- ---------------------------------------------------------------------------
-- Orders
-- status:          placed → accepted → ready → picked_up → delivered   (or cancelled / rejected)
-- dispatch_status: not_started → searching → assigned                (no_agent when nobody is free)
-- Money is frozen on the order at placement (franchise fees can change later).
-- ---------------------------------------------------------------------------
CREATE SEQUENCE order_no_seq START 100001;

CREATE TABLE orders (
  id                   SERIAL PRIMARY KEY,
  order_no             TEXT NOT NULL UNIQUE,
  franchise_id         INT NOT NULL REFERENCES franchises(id) ON DELETE RESTRICT,
  customer_id          INT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  shop_id              INT NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  agent_id             INT REFERENCES agents(id) ON DELETE RESTRICT,
  status               TEXT NOT NULL DEFAULT 'placed'
                       CHECK (status IN ('placed','accepted','ready','picked_up','delivered','cancelled','rejected')),
  dispatch_status      TEXT NOT NULL DEFAULT 'not_started'
                       CHECK (dispatch_status IN ('not_started','searching','assigned','no_agent','cancelled')),
  dispatch_round       INT NOT NULL DEFAULT 0,
  address              JSONB NOT NULL,              -- snapshot: label, contact, line1, landmark, city, pincode
  drop_lat             NUMERIC(9,6) NOT NULL,
  drop_lng             NUMERIC(9,6) NOT NULL,
  distance_km          NUMERIC(6,2) NOT NULL,       -- shop → customer
  -- money
  items_total          NUMERIC(10,2) NOT NULL CHECK (items_total >= 0),
  delivery_fee         NUMERIC(10,2) NOT NULL CHECK (delivery_fee >= 0),
  total                NUMERIC(10,2) NOT NULL CHECK (total >= 0),
  commission_pct       NUMERIC(5,2)  NOT NULL,
  franchise_share_pct  NUMERIC(5,2)  NOT NULL,
  commission_amount    NUMERIC(10,2) NOT NULL,
  shop_earning         NUMERIC(10,2) NOT NULL,
  agent_earning        NUMERIC(10,2) NOT NULL,
  platform_income      NUMERIC(10,2) NOT NULL,
  franchise_earning    NUMERIC(10,2) NOT NULL,
  hq_earning           NUMERIC(10,2) NOT NULL,
  payment_method       TEXT NOT NULL CHECK (payment_method IN ('cod','upi_on_delivery')),
  payment_status       TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending','collected','not_applicable')),
  delivery_otp         TEXT NOT NULL CHECK (delivery_otp ~ '^[0-9]{4}$'),
  customer_note        TEXT,
  cancel_reason        TEXT,
  cancelled_by         TEXT CHECK (cancelled_by IN ('customer','shop','admin','system')),
  placed_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at          TIMESTAMPTZ,
  ready_at             TIMESTAMPTZ,
  assigned_at          TIMESTAMPTZ,
  picked_up_at         TIMESTAMPTZ,
  delivered_at         TIMESTAMPTZ,
  cancelled_at         TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (total = items_total + delivery_fee),
  CHECK (shop_earning + agent_earning + franchise_earning + hq_earning = total)
);
CREATE INDEX idx_orders_franchise ON orders (franchise_id, placed_at DESC);
CREATE INDEX idx_orders_customer ON orders (customer_id, placed_at DESC);
CREATE INDEX idx_orders_shop ON orders (shop_id, placed_at DESC);
CREATE INDEX idx_orders_agent ON orders (agent_id, placed_at DESC);
CREATE INDEX idx_orders_open ON orders (status) WHERE status IN ('placed','accepted','ready','picked_up');
-- A delivery partner carries one order at a time
CREATE UNIQUE INDEX uq_agent_one_active_order ON orders (agent_id) WHERE status IN ('accepted','ready','picked_up') AND agent_id IS NOT NULL;

CREATE TABLE order_items (
  id            SERIAL PRIMARY KEY,
  order_id      INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id    INT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name  TEXT NOT NULL,
  unit_label    TEXT NOT NULL,
  unit_grams    INT,
  unit_price    NUMERIC(10,2) NOT NULL CHECK (unit_price > 0),
  quantity      INT NOT NULL CHECK (quantity > 0),
  line_total    NUMERIC(10,2) NOT NULL,
  CHECK (line_total = unit_price * quantity)
);
CREATE INDEX idx_order_items_order ON order_items (order_id);
CREATE INDEX idx_order_items_product ON order_items (product_id);

CREATE TABLE order_events (
  id          SERIAL PRIMARY KEY,
  order_id    INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  event       TEXT NOT NULL,
  note        TEXT,
  actor_type  TEXT NOT NULL CHECK (actor_type IN ('customer','shop','agent','admin','super','system')),
  actor_id    INT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_order_events_order ON order_events (order_id, created_at);

-- Offers sent to the nearest free delivery partners; the first to accept gets the order
CREATE TABLE dispatch_offers (
  id            SERIAL PRIMARY KEY,
  order_id      INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  agent_id      INT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  round         INT NOT NULL,
  distance_km   NUMERIC(6,2) NOT NULL,     -- partner → shop when offered
  status        TEXT NOT NULL DEFAULT 'offered' CHECK (status IN ('offered','accepted','declined','expired','withdrawn')),
  offered_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL,
  responded_at  TIMESTAMPTZ,
  UNIQUE (order_id, agent_id)
);
CREATE INDEX idx_offers_agent_open ON dispatch_offers (agent_id) WHERE status = 'offered';
CREATE INDEX idx_offers_order ON dispatch_offers (order_id);

CREATE TABLE order_ratings (
  order_id      INT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  shop_rating   INT NOT NULL CHECK (shop_rating BETWEEN 1 AND 5),
  agent_rating  INT CHECK (agent_rating BETWEEN 1 AND 5),
  comment       TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Money movements outside an order
-- cash_deposits: COD cash a partner hands over to the franchise office
-- payouts:       money the franchise pays to a shop or partner (settlement)
-- ---------------------------------------------------------------------------
CREATE TABLE cash_deposits (
  id            SERIAL PRIMARY KEY,
  franchise_id  INT NOT NULL REFERENCES franchises(id) ON DELETE RESTRICT,
  agent_id      INT NOT NULL REFERENCES agents(id) ON DELETE RESTRICT,
  amount        NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  note          TEXT,
  recorded_by   INT REFERENCES admins(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_cash_deposits_agent ON cash_deposits (agent_id);

CREATE TABLE payouts (
  id            SERIAL PRIMARY KEY,
  franchise_id  INT NOT NULL REFERENCES franchises(id) ON DELETE RESTRICT,
  party_type    TEXT NOT NULL CHECK (party_type IN ('shop','agent')),
  party_id      INT NOT NULL,
  amount        NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  method        TEXT NOT NULL DEFAULT 'bank' CHECK (method IN ('bank','upi','cash')),
  reference     TEXT,
  note          TEXT,
  recorded_by   INT REFERENCES admins(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_payouts_party ON payouts (party_type, party_id);

-- ---------------------------------------------------------------------------
-- Audit log: who changed what (approvals, fee changes, cancellations, payouts)
-- ---------------------------------------------------------------------------
CREATE TABLE audit_log (
  id            BIGSERIAL PRIMARY KEY,
  franchise_id  INT REFERENCES franchises(id) ON DELETE SET NULL,
  actor_type    TEXT NOT NULL CHECK (actor_type IN ('customer','shop','agent','admin','super','system')),
  actor_id      INT,
  action        TEXT NOT NULL,
  entity        TEXT NOT NULL,
  entity_id     INT,
  details       JSONB NOT NULL DEFAULT '{}',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_franchise ON audit_log (franchise_id, created_at DESC);
