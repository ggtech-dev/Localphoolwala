-- 002_functions_procedures_triggers.sql
-- Database-side business logic used by the API:
--   triggers   : auto updated_at, new-order notification (LISTEN/NOTIFY)
--   functions  : order numbers, stock remaining/reserve, slot & day counts, area lookup, reports
--   procedures : release stock of a cancelled order
--   views      : low stock today

-- ---------------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['admin_users','customers','delivery_areas','categories','products','inventory','enquiries','orders']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at()',
                   'set_updated_at_' || t, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Order number: PP<yymmdd>-<sequence>, e.g. PP261204-1001
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_next_order_number() RETURNS TEXT
LANGUAGE sql AS $$
  SELECT 'PP' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD') || '-' || nextval('order_number_seq')::text;
$$;

-- ---------------------------------------------------------------------------
-- Stock
-- ---------------------------------------------------------------------------
-- Remaining sellable quantity for a product on a date. NULL = stock not tracked (unlimited).
CREATE OR REPLACE FUNCTION fn_product_remaining(p_product_id INT, p_date DATE) RETURNS NUMERIC
LANGUAGE sql STABLE AS $$
  SELECT CASE
           WHEN NOT p.track_stock THEN NULL
           WHEN i.product_id IS NOT NULL THEN
             CASE WHEN i.is_sold_out THEN 0 ELSE GREATEST(i.stock_qty - i.sold_qty, 0) END
           ELSE COALESCE(p.default_daily_stock, 0)
         END
    FROM products p
    LEFT JOIN inventory i ON i.product_id = p.id AND i.stock_date = p_date
   WHERE p.id = p_product_id;
$$;

-- Atomically reserve stock for an order line. Creates the day's inventory row from
-- default_daily_stock if missing, locks it, and returns FALSE if not enough is left.
CREATE OR REPLACE FUNCTION fn_reserve_stock(p_product_id INT, p_date DATE, p_qty NUMERIC) RETURNS BOOLEAN
LANGUAGE plpgsql AS $$
DECLARE
  v_track BOOLEAN;
  v_inv   inventory%ROWTYPE;
BEGIN
  SELECT track_stock INTO v_track FROM products WHERE id = p_product_id;
  IF v_track IS NULL THEN RETURN FALSE; END IF;
  IF NOT v_track THEN RETURN TRUE; END IF;

  INSERT INTO inventory (product_id, stock_date, stock_qty)
  SELECT id, p_date, COALESCE(default_daily_stock, 0) FROM products WHERE id = p_product_id
  ON CONFLICT (product_id, stock_date) DO NOTHING;

  SELECT * INTO v_inv FROM inventory WHERE product_id = p_product_id AND stock_date = p_date FOR UPDATE;

  IF v_inv.is_sold_out OR (v_inv.stock_qty - v_inv.sold_qty) < p_qty THEN
    RETURN FALSE;
  END IF;

  UPDATE inventory SET sold_qty = sold_qty + p_qty WHERE product_id = p_product_id AND stock_date = p_date;
  RETURN TRUE;
END $$;

-- Give back the stock of every tracked item in an order (used when cancelling / rejecting).
CREATE OR REPLACE PROCEDURE sp_release_order_stock(p_order_id INT)
LANGUAGE plpgsql AS $$
DECLARE
  v_date DATE;
  r RECORD;
BEGIN
  SELECT delivery_date INTO v_date FROM orders WHERE id = p_order_id;
  IF v_date IS NULL THEN RETURN; END IF;

  FOR r IN
    SELECT oi.product_id, SUM(oi.quantity) AS qty
      FROM order_items oi
      JOIN products p ON p.id = oi.product_id AND p.track_stock
     WHERE oi.order_id = p_order_id
     GROUP BY oi.product_id
  LOOP
    UPDATE inventory
       SET sold_qty = GREATEST(sold_qty - r.qty, 0)
     WHERE product_id = r.product_id AND stock_date = v_date;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Delivery capacity
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_slot_booked_count(p_slot_id INT, p_date DATE) RETURNS INT
LANGUAGE sql STABLE AS $$
  SELECT COUNT(*)::int FROM orders
   WHERE slot_id = p_slot_id AND delivery_date = p_date AND delivery_type = 'slot'
     AND status NOT IN ('cancelled','rejected');
$$;

CREATE OR REPLACE FUNCTION fn_day_order_count(p_date DATE, p_type TEXT DEFAULT NULL) RETURNS INT
LANGUAGE sql STABLE AS $$
  SELECT COUNT(*)::int FROM orders
   WHERE delivery_date = p_date
     AND status NOT IN ('cancelled','rejected')
     AND (p_type IS NULL OR delivery_type = p_type);
$$;

CREATE OR REPLACE FUNCTION fn_find_area_by_pincode(p_pincode TEXT) RETURNS SETOF delivery_areas
LANGUAGE sql STABLE AS $$
  SELECT * FROM delivery_areas WHERE is_active AND p_pincode = ANY(pincodes) ORDER BY id LIMIT 1;
$$;

-- ---------------------------------------------------------------------------
-- New order → NOTIFY 'new_order' so every API process can alert open admin portals
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_notify_new_order() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('new_order', json_build_object(
    'id', NEW.id, 'order_number', NEW.order_number, 'total', NEW.total,
    'delivery_type', NEW.delivery_type, 'delivery_date', NEW.delivery_date,
    'slot_label', NEW.slot_label, 'created_at', NEW.created_at)::text);
  RETURN NEW;
END $$;

CREATE TRIGGER notify_new_order AFTER INSERT ON orders
FOR EACH ROW EXECUTE FUNCTION trg_notify_new_order();

-- ---------------------------------------------------------------------------
-- Reports (dates are IST calendar days of the order's created_at)
-- Completed = delivered. Cancelled/rejected never count as sales.
-- Gross = item value; Net = gross - discounts + delivery - refunds (completed orders).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_report_summary(p_from DATE, p_to DATE)
RETURNS TABLE (
  total_orders INT, completed_orders INT, pending_orders INT, cancelled_orders INT,
  gross_sales NUMERIC, discounts NUMERIC, delivery_charges NUMERIC, refunds NUMERIC, net_sales NUMERIC,
  cancelled_value NUMERIC, pending_value NUMERIC, avg_order_value NUMERIC,
  flower_sales NUMERIC, fruit_sales NUMERIC
)
LANGUAGE sql STABLE AS $$
  WITH o AS (
    SELECT * FROM orders WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
  ),
  done AS (SELECT * FROM o WHERE status = 'delivered'),
  ref AS (
    SELECT COALESCE(SUM(p.amount), 0) AS amt FROM payments p
      JOIN o ON o.id = p.order_id
     WHERE p.kind = 'refund' AND p.status = 'success'
  ),
  dept AS (
    SELECT COALESCE(SUM(oi.line_total) FILTER (WHERE oi.department = 'flowers'), 0) AS flowers,
           COALESCE(SUM(oi.line_total) FILTER (WHERE oi.department = 'fruits'), 0)  AS fruits
      FROM order_items oi JOIN done ON done.id = oi.order_id
  )
  SELECT
    (SELECT COUNT(*) FROM o)::int,
    (SELECT COUNT(*) FROM done)::int,
    (SELECT COUNT(*) FROM o WHERE status IN ('placed','accepted','preparing','out_for_delivery'))::int,
    (SELECT COUNT(*) FROM o WHERE status IN ('cancelled','rejected'))::int,
    (SELECT COALESCE(SUM(subtotal), 0) FROM done),
    (SELECT COALESCE(SUM(discount_total), 0) FROM done),
    (SELECT COALESCE(SUM(delivery_fee), 0) FROM done),
    (SELECT amt FROM ref),
    (SELECT COALESCE(SUM(total), 0) FROM done) - (SELECT amt FROM ref),
    (SELECT COALESCE(SUM(total), 0) FROM o WHERE status IN ('cancelled','rejected')),
    (SELECT COALESCE(SUM(total), 0) FROM o WHERE status IN ('placed','accepted','preparing','out_for_delivery')),
    (SELECT COALESCE(ROUND(AVG(total), 2), 0) FROM done),
    (SELECT flowers FROM dept),
    (SELECT fruits FROM dept);
$$;

CREATE OR REPLACE FUNCTION fn_report_top_products(p_from DATE, p_to DATE, p_limit INT DEFAULT 10)
RETURNS TABLE (product_id INT, product_name TEXT, department TEXT, quantity NUMERIC, sales NUMERIC, orders INT)
LANGUAGE sql STABLE AS $$
  SELECT oi.product_id, MAX(oi.product_name), MAX(oi.department),
         SUM(oi.quantity), SUM(oi.line_total), COUNT(DISTINCT o.id)::int
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
   WHERE o.status = 'delivered'
     AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
   GROUP BY oi.product_id
   ORDER BY SUM(oi.line_total) DESC
   LIMIT p_limit;
$$;

-- ---------------------------------------------------------------------------
-- Low stock for today (IST), tracked + active products only
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_low_stock_today AS
SELECT p.id AS product_id, p.name, p.department, p.unit, p.low_stock_threshold,
       fn_product_remaining(p.id, (now() AT TIME ZONE 'Asia/Kolkata')::date) AS remaining
  FROM products p
 WHERE p.deleted_at IS NULL AND p.is_active AND p.track_stock
   AND fn_product_remaining(p.id, (now() AT TIME ZONE 'Asia/Kolkata')::date) <= p.low_stock_threshold;
