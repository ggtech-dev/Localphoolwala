-- Report fixes found in the pre-launch test (5 Dec 2026)
-- 1. Net sales subtracted refunds of CANCELLED orders (e.g. paid in advance, then cancelled and refunded), although
--    those orders were never counted as sales. Net sales now = completed totals − refunds on completed orders.
--    "refunds" still reports every refund paid in the range (money that went out).
-- 2. Top products grouped every line without a catalogue product (event quotation items, pooja extras such as
--    camphor or decoration) into ONE row under a random name. They are now grouped by their own name.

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
    SELECT COALESCE(SUM(p.amount), 0) AS amt,
           COALESCE(SUM(p.amount) FILTER (WHERE o.status = 'delivered'), 0) AS on_done
      FROM payments p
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
    (SELECT COALESCE(SUM(total), 0) FROM done) - (SELECT on_done FROM ref),
    (SELECT COALESCE(SUM(total), 0) FROM o WHERE status IN ('cancelled','rejected')),
    (SELECT COALESCE(SUM(total), 0) FROM o WHERE status IN ('placed','accepted','preparing','out_for_delivery')),
    (SELECT COALESCE(ROUND(AVG(total), 2), 0) FROM done),
    (SELECT flowers FROM dept),
    (SELECT fruits FROM dept);
$$;

CREATE OR REPLACE FUNCTION fn_report_top_products(p_from DATE, p_to DATE, p_limit INT DEFAULT 10)
RETURNS TABLE (product_id INT, product_name TEXT, department TEXT, quantity NUMERIC, sales NUMERIC, orders INT)
LANGUAGE sql STABLE AS $$
  SELECT MAX(oi.product_id), MAX(oi.product_name), MAX(oi.department),
         SUM(oi.quantity), SUM(oi.line_total), COUNT(DISTINCT o.id)::int
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
   WHERE o.status = 'delivered'
     AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
   GROUP BY COALESCE(oi.product_id::text, 'name:' || lower(oi.product_name))
   ORDER BY SUM(oi.line_total) DESC
   LIMIT p_limit;
$$;

-- ---------------------------------------------------------------------------
-- Order numbers start with LP (LocalPhoolwala), e.g. LP261206-1052. Old PP… numbers stay as they are.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_next_order_number() RETURNS TEXT
LANGUAGE sql AS $$
  SELECT 'LP' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD') || '-' || nextval('order_number_seq')::text;
$$;
