-- 003_reports.sql
-- One set of report functions for every app. Filters: NULL = all.
-- Date range is on the order date (placed_at, India time), both ends included.
-- Money is counted on DELIVERED orders only; cancelled / rejected orders earn nothing.

CREATE FUNCTION fn_order_in_scope(o orders, p_franchise INT, p_shop INT, p_agent INT, p_from DATE, p_to DATE)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT (p_franchise IS NULL OR o.franchise_id = p_franchise)
     AND (p_shop IS NULL OR o.shop_id = p_shop)
     AND (p_agent IS NULL OR o.agent_id = p_agent)
     AND (o.placed_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
$$;

-- ---------------------------------------------------------------------------
-- Summary numbers (dashboard tiles)
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_report_summary(p_franchise INT, p_shop INT, p_agent INT, p_from DATE, p_to DATE)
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
    'cash_collected',     COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered' AND o.payment_status = 'collected'), 0),
    'avg_order_value',    COALESCE(round(avg(o.total)       FILTER (WHERE o.status = 'delivered'), 2), 0),
    'avg_delivery_minutes', COALESCE(round(avg(extract(epoch FROM o.delivered_at - o.placed_at) / 60) FILTER (WHERE o.status = 'delivered'))::int, 0),
    'completion_rate_pct', CASE WHEN count(*) FILTER (WHERE o.status IN ('delivered','cancelled','rejected')) = 0 THEN 0
                           ELSE round(100.0 * count(*) FILTER (WHERE o.status = 'delivered')
                                      / count(*) FILTER (WHERE o.status IN ('delivered','cancelled','rejected')), 1) END
  )
  FROM orders o
  WHERE fn_order_in_scope(o, p_franchise, p_shop, p_agent, p_from, p_to)
$$;

-- ---------------------------------------------------------------------------
-- Day by day (charts)
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_report_daily(p_franchise INT, p_shop INT, p_agent INT, p_from DATE, p_to DATE)
RETURNS TABLE (day DATE, orders BIGINT, delivered BIGINT, cancelled BIGINT, gross_sales NUMERIC,
               commission NUMERIC, shop_earnings NUMERIC, agent_earnings NUMERIC, platform_income NUMERIC,
               franchise_earnings NUMERIC, hq_earnings NUMERIC)
LANGUAGE sql STABLE AS $$
  SELECT d::date,
         count(o.id),
         count(o.id) FILTER (WHERE o.status = 'delivered'),
         count(o.id) FILTER (WHERE o.status IN ('cancelled','rejected')),
         COALESCE(sum(o.total)             FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.commission_amount) FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.shop_earning)      FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.agent_earning)     FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.platform_income)   FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.franchise_earning) FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.hq_earning)        FILTER (WHERE o.status = 'delivered'), 0)
    FROM generate_series(p_from, p_to, interval '1 day') d
    LEFT JOIN orders o ON (o.placed_at AT TIME ZONE 'Asia/Kolkata')::date = d::date
                      AND fn_order_in_scope(o, p_franchise, p_shop, p_agent, p_from, p_to)
   GROUP BY d
   ORDER BY d
$$;

-- ---------------------------------------------------------------------------
-- Per shop: sales in the range + all-time settlement balance (earned − paid out)
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_report_shops(p_franchise INT, p_from DATE, p_to DATE)
RETURNS TABLE (shop_id INT, code TEXT, shop_name TEXT, franchise_id INT, status TEXT, is_open BOOLEAN,
               orders BIGINT, delivered BIGINT, cancelled BIGINT, items_total NUMERIC, commission NUMERIC, shop_earning NUMERIC,
               rating NUMERIC, earned_all_time NUMERIC, paid_all_time NUMERIC, balance_due NUMERIC)
LANGUAGE sql STABLE AS $$
  SELECT s.id, s.code, s.shop_name, s.franchise_id, s.status, s.is_open,
         count(o.id),
         count(o.id) FILTER (WHERE o.status = 'delivered'),
         count(o.id) FILTER (WHERE o.status IN ('cancelled','rejected')),
         COALESCE(sum(o.items_total)       FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.commission_amount) FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.shop_earning)      FILTER (WHERE o.status = 'delivered'), 0),
         CASE WHEN s.rating_count = 0 THEN NULL ELSE round(s.rating_sum::numeric / s.rating_count, 1) END,
         e.earned, p.paid, e.earned - p.paid
    FROM shops s
    LEFT JOIN orders o ON o.shop_id = s.id AND fn_order_in_scope(o, NULL, NULL, NULL, p_from, p_to)
    CROSS JOIN LATERAL (SELECT COALESCE(sum(x.shop_earning), 0) AS earned FROM orders x WHERE x.shop_id = s.id AND x.status = 'delivered') e
    CROSS JOIN LATERAL (SELECT COALESCE(sum(y.amount), 0) AS paid FROM payouts y WHERE y.party_type = 'shop' AND y.party_id = s.id) p
   WHERE (p_franchise IS NULL OR s.franchise_id = p_franchise)
   GROUP BY s.id, e.earned, p.paid
   ORDER BY COALESCE(sum(o.items_total) FILTER (WHERE o.status = 'delivered'), 0) DESC, s.shop_name
$$;

-- ---------------------------------------------------------------------------
-- Per delivery partner: deliveries in the range + all-time cash and settlement
--   cash_in_hand = COD collected − cash deposited at the franchise office
--   balance_due  = earned − paid out
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_report_agents(p_franchise INT, p_from DATE, p_to DATE)
RETURNS TABLE (agent_id INT, code TEXT, name TEXT, phone TEXT, franchise_id INT, status TEXT, is_online BOOLEAN,
               deliveries BIGINT, earnings NUMERIC, distance_km NUMERIC, rating NUMERIC,
               cash_collected_all_time NUMERIC, cash_deposited_all_time NUMERIC, cash_in_hand NUMERIC,
               earned_all_time NUMERIC, paid_all_time NUMERIC, balance_due NUMERIC)
LANGUAGE sql STABLE AS $$
  SELECT a.id, a.code, a.name, a.phone, a.franchise_id, a.status, a.is_online,
         count(o.id) FILTER (WHERE o.status = 'delivered'),
         COALESCE(sum(o.agent_earning) FILTER (WHERE o.status = 'delivered'), 0),
         COALESCE(sum(o.distance_km)   FILTER (WHERE o.status = 'delivered'), 0),
         CASE WHEN a.rating_count = 0 THEN NULL ELSE round(a.rating_sum::numeric / a.rating_count, 1) END,
         t.collected, dep.deposited, t.collected - dep.deposited,
         t.earned, p.paid, t.earned - p.paid
    FROM agents a
    LEFT JOIN orders o ON o.agent_id = a.id AND fn_order_in_scope(o, NULL, NULL, NULL, p_from, p_to)
    CROSS JOIN LATERAL (SELECT COALESCE(sum(x.total) FILTER (WHERE x.payment_status = 'collected'), 0) AS collected,
                               COALESCE(sum(x.agent_earning), 0) AS earned
                          FROM orders x WHERE x.agent_id = a.id AND x.status = 'delivered') t
    CROSS JOIN LATERAL (SELECT COALESCE(sum(c.amount), 0) AS deposited FROM cash_deposits c WHERE c.agent_id = a.id) dep
    CROSS JOIN LATERAL (SELECT COALESCE(sum(y.amount), 0) AS paid FROM payouts y WHERE y.party_type = 'agent' AND y.party_id = a.id) p
   WHERE (p_franchise IS NULL OR a.franchise_id = p_franchise)
   GROUP BY a.id, t.collected, t.earned, dep.deposited, p.paid
   ORDER BY count(o.id) FILTER (WHERE o.status = 'delivered') DESC, a.name
$$;

-- ---------------------------------------------------------------------------
-- Per franchise (super admin)
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_report_franchises(p_from DATE, p_to DATE)
RETURNS TABLE (franchise_id INT, code TEXT, name TEXT, status TEXT, delivery_fee NUMERIC, commission_pct NUMERIC,
               shops_approved BIGINT, shops_pending BIGINT, agents_approved BIGINT, agents_online BIGINT,
               orders BIGINT, delivered BIGINT, cancelled BIGINT, gross_sales NUMERIC, platform_income NUMERIC,
               franchise_earnings NUMERIC, hq_earnings NUMERIC)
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
         COALESCE(sum(o.hq_earning)        FILTER (WHERE o.status = 'delivered'), 0)
    FROM franchises f
    LEFT JOIN orders o ON o.franchise_id = f.id AND fn_order_in_scope(o, NULL, NULL, NULL, p_from, p_to)
   GROUP BY f.id
   ORDER BY f.name
$$;

-- ---------------------------------------------------------------------------
-- Best-selling products (delivered orders)
-- ---------------------------------------------------------------------------
CREATE FUNCTION fn_report_top_products(p_franchise INT, p_shop INT, p_from DATE, p_to DATE, p_limit INT DEFAULT 10)
RETURNS TABLE (product_id INT, name TEXT, unit_label TEXT, quantity BIGINT, orders BIGINT, sales NUMERIC)
LANGUAGE sql STABLE AS $$
  SELECT oi.product_id, min(oi.product_name), min(oi.unit_label), sum(oi.quantity), count(DISTINCT o.id), sum(oi.line_total)
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
   WHERE o.status = 'delivered' AND fn_order_in_scope(o, p_franchise, p_shop, NULL, p_from, p_to)
   GROUP BY oi.product_id
   ORDER BY sum(oi.line_total) DESC, min(oi.product_name)
   LIMIT p_limit
$$;
