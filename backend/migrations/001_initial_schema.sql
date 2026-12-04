-- 001_initial_schema.sql
-- Core schema for the Telangana flower & fruit marketplace.
-- Money: NUMERIC(10,2). Timestamps: TIMESTAMPTZ (shown in Asia/Kolkata). Delivery dates: DATE (IST calendar date).

-- ---------------------------------------------------------------------------
-- Departments (feature types): flowers and fruits are managed separately
-- ---------------------------------------------------------------------------
CREATE TABLE departments (
  code        TEXT PRIMARY KEY CHECK (code IN ('flowers', 'fruits')),
  name        TEXT NOT NULL,
  name_te     TEXT,
  is_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order  INT NOT NULL DEFAULT 0
);

INSERT INTO departments (code, name, name_te, is_enabled, sort_order) VALUES
  ('flowers', 'Flowers', 'పూలు', TRUE, 1),
  ('fruits',  'Fruits',  'పండ్లు', FALSE, 2);   -- Fruits = Phase 2, off until admin enables it

CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Admin users (separate from customers)
-- ---------------------------------------------------------------------------
CREATE TABLE admin_users (
  id             SERIAL PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'staff')),
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Customers, OTP login, addresses, saved carts
-- ---------------------------------------------------------------------------
CREATE TABLE customers (
  id                  SERIAL PRIMARY KEY,
  phone               TEXT NOT NULL UNIQUE,
  name                TEXT,
  email               TEXT,
  preferred_language  TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'te')),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE otp_codes (
  id           SERIAL PRIMARY KEY,
  phone        TEXT NOT NULL,
  code_hash    TEXT NOT NULL,
  expires_at   TIMESTAMPTZ NOT NULL,
  attempts     INT NOT NULL DEFAULT 0,
  consumed_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_otp_phone ON otp_codes (phone, created_at DESC);

CREATE TABLE delivery_areas (
  id                   SERIAL PRIMARY KEY,
  name                 TEXT NOT NULL,
  city                 TEXT NOT NULL DEFAULT 'Hyderabad',
  pincodes             TEXT[] NOT NULL DEFAULT '{}',
  delivery_fee         NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  free_delivery_above  NUMERIC(10,2) CHECK (free_delivery_above >= 0),
  min_order_amount     NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
  asap_enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  asap_eta_minutes     INT NOT NULL DEFAULT 90 CHECK (asap_eta_minutes > 0),
  asap_fee             NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (asap_fee >= 0),
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_delivery_areas_pincodes ON delivery_areas USING GIN (pincodes);

CREATE TABLE addresses (
  id             SERIAL PRIMARY KEY,
  customer_id    INT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label          TEXT,
  contact_name   TEXT NOT NULL,
  contact_phone  TEXT NOT NULL,
  line1          TEXT NOT NULL,
  line2          TEXT,
  landmark       TEXT,
  city           TEXT NOT NULL,
  pincode        TEXT NOT NULL,
  is_default     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_addresses_customer ON addresses (customer_id);

CREATE TABLE carts (
  customer_id  INT PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
  items        JSONB NOT NULL DEFAULT '[]',
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Delivery slots and closed dates
-- ---------------------------------------------------------------------------
CREATE TABLE delivery_slots (
  id              SERIAL PRIMARY KEY,
  label           TEXT NOT NULL,
  start_time      TIME NOT NULL,
  end_time        TIME NOT NULL,
  capacity        INT NOT NULL DEFAULT 10 CHECK (capacity >= 0),
  cutoff_minutes  INT NOT NULL DEFAULT 60 CHECK (cutoff_minutes >= 0),
  area_ids        INT[],               -- NULL = all areas
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order      INT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_time > start_time)
);

CREATE TABLE delivery_closed_dates (
  closed_date  DATE PRIMARY KEY,
  reason       TEXT
);

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------
CREATE TABLE categories (
  id           SERIAL PRIMARY KEY,
  department   TEXT NOT NULL REFERENCES departments(code),
  slug         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  name_te      TEXT,
  description  TEXT,
  icon         TEXT,
  image_url    TEXT,
  is_purpose   BOOLEAN NOT NULL DEFAULT FALSE,   -- shown as a "What do you need flowers for?" tile
  sort_order   INT NOT NULL DEFAULT 0,
  is_visible   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id                   SERIAL PRIMARY KEY,
  department           TEXT NOT NULL REFERENCES departments(code),
  slug                 TEXT NOT NULL UNIQUE,
  name                 TEXT NOT NULL,
  name_te              TEXT,
  short_description    TEXT,
  description          TEXT,
  contents             TEXT,                       -- what is included
  unit                 TEXT NOT NULL CHECK (unit IN ('piece','stem','bunch','garland','string','set','basket','kg','box','dozen','pack','tray','metre')),
  unit_label           TEXT,                       -- e.g. "12 stems", "approx. 1.2 m (1 mura)"
  price                NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  compare_at_price     NUMERIC(10,2) CHECK (compare_at_price >= 0),
  min_qty              NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (min_qty > 0),
  qty_step             NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (qty_step > 0),
  max_qty              NUMERIC(10,2) NOT NULL DEFAULT 50 CHECK (max_qty > 0),
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,  -- false = hidden from customers
  is_available         BOOLEAN NOT NULL DEFAULT TRUE,  -- false = sold out (manual switch)
  is_featured          BOOLEAN NOT NULL DEFAULT FALSE,
  is_customizable      BOOLEAN NOT NULL DEFAULT FALSE,
  is_combo             BOOLEAN NOT NULL DEFAULT FALSE,
  includes_fruits      BOOLEAN NOT NULL DEFAULT FALSE, -- flower+fruit combos hidden while Fruits is off
  track_stock          BOOLEAN NOT NULL DEFAULT TRUE,
  default_daily_stock  NUMERIC(10,2) CHECK (default_daily_stock >= 0),
  low_stock_threshold  NUMERIC(10,2) NOT NULL DEFAULT 5,
  occasion_tags        TEXT[] NOT NULL DEFAULT '{}',
  colors               TEXT[] NOT NULL DEFAULT '{}',
  available_months     INT[],                      -- NULL = all year; else 1..12
  lead_time_hours      INT NOT NULL DEFAULT 0 CHECK (lead_time_hours >= 0),
  delivery_note        TEXT,
  attributes           JSONB NOT NULL DEFAULT '{}', -- fruits: grade, ripeness, size
  sort_order           INT NOT NULL DEFAULT 0,
  deleted_at           TIMESTAMPTZ,                -- soft delete keeps order history intact
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (min_qty <= max_qty)
);
CREATE INDEX idx_products_department ON products (department) WHERE deleted_at IS NULL;
CREATE INDEX idx_products_tags ON products USING GIN (occasion_tags);

CREATE TABLE product_categories (
  product_id   INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  category_id  INT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, category_id)
);
CREATE INDEX idx_product_categories_category ON product_categories (category_id);

CREATE TABLE product_images (
  id          SERIAL PRIMARY KEY,
  product_id  INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  alt         TEXT,
  sort_order  INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_product_images_product ON product_images (product_id, sort_order);

-- Single-choice option groups, e.g. Size / Wrapping / Colour, each with a price change
CREATE TABLE product_options (
  id           SERIAL PRIMARY KEY,
  product_id   INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  group_name   TEXT NOT NULL,
  name         TEXT NOT NULL,
  price_delta  NUMERIC(10,2) NOT NULL DEFAULT 0,
  is_default   BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order   INT NOT NULL DEFAULT 0
);
CREATE INDEX idx_product_options_product ON product_options (product_id);

-- Items shown inside combos / baskets (with individual value, to show the bundle discount)
CREATE TABLE combo_items (
  id              SERIAL PRIMARY KEY,
  product_id      INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  item_name       TEXT NOT NULL,
  quantity_label  TEXT,
  value           NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (value >= 0),
  sort_order      INT NOT NULL DEFAULT 0
);

CREATE TABLE product_substitutes (
  product_id     INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  substitute_id  INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, substitute_id),
  CHECK (product_id <> substitute_id)
);

-- Festival / seasonal collections
CREATE TABLE collections (
  id           SERIAL PRIMARY KEY,
  slug         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  name_te      TEXT,
  description  TEXT,
  starts_on    DATE,
  ends_on      DATE,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order   INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE collection_products (
  collection_id  INT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  product_id     INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  PRIMARY KEY (collection_id, product_id)
);

-- Date-based stock (perishable)
CREATE TABLE inventory (
  product_id   INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  stock_date   DATE NOT NULL,
  stock_qty    NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  sold_qty     NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (sold_qty >= 0),
  is_sold_out  BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, stock_date)
);

-- ---------------------------------------------------------------------------
-- Custom / bulk enquiries and quotations
-- ---------------------------------------------------------------------------
CREATE TABLE enquiries (
  id                   SERIAL PRIMARY KEY,
  customer_id          INT REFERENCES customers(id) ON DELETE SET NULL,
  name                 TEXT NOT NULL,
  phone                TEXT NOT NULL,
  occasion             TEXT NOT NULL,
  event_date           DATE,
  guest_count          INT,
  budget               NUMERIC(10,2),
  location             TEXT,
  requested_items      TEXT NOT NULL,
  reference_image_url  TEXT,
  status               TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_review','quoted','accepted','declined','converted','closed')),
  admin_note           TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_enquiries_phone ON enquiries (phone);

CREATE TABLE quotations (
  id           SERIAL PRIMARY KEY,
  enquiry_id   INT NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  items        JSONB NOT NULL DEFAULT '[]',     -- [{name, quantity, unit_price}]
  delivery_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  amount       NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
  notes        TEXT,
  valid_until  DATE,
  status       TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','accepted','declined','expired')),
  created_by   INT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ
);

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------
CREATE SEQUENCE order_number_seq START 1001;

CREATE TABLE orders (
  id                       SERIAL PRIMARY KEY,
  order_number             TEXT NOT NULL UNIQUE,
  customer_id              INT REFERENCES customers(id) ON DELETE SET NULL,
  source                   TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web','quotation')),
  enquiry_id               INT REFERENCES enquiries(id) ON DELETE SET NULL,
  status                   TEXT NOT NULL DEFAULT 'placed'
                           CHECK (status IN ('placed','accepted','preparing','out_for_delivery','delivered','cancelled','rejected')),
  delivery_type            TEXT NOT NULL CHECK (delivery_type IN ('asap','slot')),
  delivery_date            DATE NOT NULL,
  slot_id                  INT REFERENCES delivery_slots(id) ON DELETE SET NULL,
  slot_label               TEXT,
  window_start             TIMESTAMPTZ,
  window_end               TIMESTAMPTZ,
  area_id                  INT REFERENCES delivery_areas(id) ON DELETE SET NULL,
  address                  JSONB NOT NULL,             -- snapshot at order time
  substitution_preference  TEXT NOT NULL DEFAULT 'contact' CHECK (substitution_preference IN ('similar','contact')),
  customer_note            TEXT,
  admin_note               TEXT,
  subtotal                 NUMERIC(10,2) NOT NULL,
  discount_total           NUMERIC(10,2) NOT NULL DEFAULT 0,
  delivery_fee             NUMERIC(10,2) NOT NULL DEFAULT 0,
  total                    NUMERIC(10,2) NOT NULL,
  has_flowers              BOOLEAN NOT NULL DEFAULT FALSE,
  has_fruits               BOOLEAN NOT NULL DEFAULT FALSE,
  payment_method           TEXT NOT NULL,
  payment_status           TEXT NOT NULL DEFAULT 'pending'
                           CHECK (payment_status IN ('pending','awaiting_verification','paid','refund_pending','refunded','failed')),
  payment_reference        TEXT,
  acknowledged_at          TIMESTAMPTZ,
  acknowledged_by          INT REFERENCES admin_users(id) ON DELETE SET NULL,
  cancel_reason            TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_orders_customer ON orders (customer_id, created_at DESC);
CREATE INDEX idx_orders_delivery ON orders (delivery_date, slot_id);
CREATE INDEX idx_orders_status ON orders (status);
CREATE INDEX idx_orders_created ON orders (created_at);

CREATE TABLE order_items (
  id            SERIAL PRIMARY KEY,
  order_id      INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id    INT REFERENCES products(id) ON DELETE SET NULL,
  department    TEXT NOT NULL REFERENCES departments(code),
  product_name  TEXT NOT NULL,
  unit          TEXT NOT NULL,
  unit_label    TEXT,
  unit_price    NUMERIC(10,2) NOT NULL,
  quantity      NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
  options       JSONB NOT NULL DEFAULT '[]',   -- [{group, name, price_delta}]
  line_total    NUMERIC(10,2) NOT NULL,
  substitution  JSONB                          -- {product_id, name, note, status: proposed|approved|declined}
);
CREATE INDEX idx_order_items_order ON order_items (order_id);
CREATE INDEX idx_order_items_product ON order_items (product_id);

CREATE TABLE order_gifts (
  order_id         INT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  sender_name      TEXT,
  recipient_name   TEXT NOT NULL,
  recipient_phone  TEXT NOT NULL,
  message          TEXT,
  card_language    TEXT NOT NULL DEFAULT 'en' CHECK (card_language IN ('en','te')),
  hide_price       BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE payments (
  id           SERIAL PRIMARY KEY,
  order_id     INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL DEFAULT 'payment' CHECK (kind IN ('payment','refund')),
  method       TEXT NOT NULL,
  amount       NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
  status       TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('pending','success','failed')),
  reference    TEXT,
  note         TEXT,
  recorded_by  INT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_payments_order ON payments (order_id);

CREATE TABLE order_status_history (
  id          SERIAL PRIMARY KEY,
  order_id    INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status      TEXT NOT NULL,   -- order status, or payment events: refund_pending / refunded / payment_received
  note        TEXT,
  actor       TEXT NOT NULL DEFAULT 'system' CHECK (actor IN ('customer','admin','system')),
  admin_id    INT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_status_history_order ON order_status_history (order_id, created_at);

CREATE TABLE customer_notifications (
  id           SERIAL PRIMARY KEY,
  customer_id  INT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  order_id     INT REFERENCES orders(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  body         TEXT,
  read_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_customer ON customer_notifications (customer_id, created_at DESC);
