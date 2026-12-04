-- Pricing and quantity calculations live in PostgreSQL.
-- The API only calls these functions; it does no price arithmetic itself.
-- Money is NUMERIC(10,2) everywhere and rounded to paise once per line (ROUND(x, 2)).

-- ---------------------------------------------------------------------------
-- Quantity rules
-- ---------------------------------------------------------------------------
-- A quantity is valid when min <= qty <= max and it sits on the step grid that starts at min
-- (e.g. loose flowers: min 0.05 kg, step 0.05 kg → 50 g, 100 g, 150 g …).
CREATE OR REPLACE FUNCTION fn_qty_is_valid(p_qty NUMERIC, p_min NUMERIC, p_step NUMERIC, p_max NUMERIC)
RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE AS $$
  SELECT p_qty IS NOT NULL AND p_qty > 0
     AND p_qty >= p_min AND p_qty <= p_max
     AND MOD(p_qty - p_min, p_step) = 0;
$$;

-- Human label for a quantity: 0.05 kg → '50 g', 1.5 kg → '1.5 kg', 3 pieces → '3'
CREATE OR REPLACE FUNCTION fn_qty_label(p_qty NUMERIC, p_unit TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_unit = 'kg' AND p_qty < 1 THEN ROUND(p_qty * 1000)::TEXT || ' g'
    WHEN p_unit = 'kg' THEN TRIM_SCALE(p_qty)::TEXT || ' kg'
    ELSE TRIM_SCALE(p_qty)::TEXT
  END;
$$;

-- ---------------------------------------------------------------------------
-- Prices
-- ---------------------------------------------------------------------------
-- Unit price = product price + price changes of the chosen options (never below zero)
CREATE OR REPLACE FUNCTION fn_unit_price(p_product_id INT, p_option_ids INT[])
RETURNS NUMERIC(10,2)
LANGUAGE sql STABLE AS $$
  SELECT GREATEST(0, p.price + COALESCE((
           SELECT SUM(o.price_delta) FROM product_options o
            WHERE o.product_id = p.id AND o.id = ANY(COALESCE(p_option_ids, '{}'))
         ), 0))::NUMERIC(10,2)
    FROM products p
   WHERE p.id = p_product_id;
$$;

-- Line total = unit price × quantity, rounded to paise (quantity may be a fraction, e.g. 0.05 kg)
CREATE OR REPLACE FUNCTION fn_line_total(p_unit_price NUMERIC, p_qty NUMERIC)
RETURNS NUMERIC(10,2)
LANGUAGE sql IMMUTABLE AS $$
  SELECT ROUND(p_unit_price * p_qty, 2)::NUMERIC(10,2);
$$;

-- Price every cart line in one call.
-- p_items: [{"product_id": 7, "quantity": 0.25, "option_ids": [3, 9]}, …]  (order is kept: idx 0, 1, 2 …)
CREATE OR REPLACE FUNCTION fn_price_lines(p_items JSONB)
RETURNS TABLE (idx INT, product_id INT, quantity NUMERIC, unit_price NUMERIC(10,2), line_total NUMERIC(10,2), qty_ok BOOLEAN)
LANGUAGE sql STABLE AS $$
  SELECT (e.ord - 1)::INT,
         p.id,
         x.qty,
         u.unit_price,
         fn_line_total(u.unit_price, x.qty),
         fn_qty_is_valid(x.qty, p.min_qty, p.qty_step, p.max_qty)
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS e(item, ord)
   CROSS JOIN LATERAL (
         SELECT (e.item->>'product_id')::INT AS pid,
                (e.item->>'quantity')::NUMERIC AS qty,
                ARRAY(SELECT jsonb_array_elements_text(COALESCE(e.item->'option_ids', '[]'::JSONB))::INT) AS option_ids
         ) x
    JOIN products p ON p.id = x.pid
   CROSS JOIN LATERAL (SELECT fn_unit_price(p.id, x.option_ids) AS unit_price) u
   ORDER BY e.ord;
$$;

-- Delivery fee: area fee, waived at/above the free-delivery amount, plus the express (ASAP) fee
CREATE OR REPLACE FUNCTION fn_delivery_fee(p_area_id INT, p_subtotal NUMERIC, p_is_asap BOOLEAN)
RETURNS NUMERIC(10,2)
LANGUAGE sql STABLE AS $$
  SELECT ((CASE WHEN a.free_delivery_above IS NOT NULL AND p_subtotal >= a.free_delivery_above THEN 0 ELSE a.delivery_fee END)
          + (CASE WHEN p_is_asap THEN COALESCE(a.asap_fee, 0) ELSE 0 END))::NUMERIC(10,2)
    FROM delivery_areas a
   WHERE a.id = p_area_id;
$$;

-- Cart totals for the lines that will actually be ordered.
-- p_area_id NULL → no delivery yet (fee NULL, total = subtotal).
CREATE OR REPLACE FUNCTION fn_cart_totals(p_items JSONB, p_area_id INT, p_is_asap BOOLEAN)
RETURNS TABLE (subtotal NUMERIC(10,2), delivery_fee NUMERIC(10,2), total NUMERIC(10,2), min_order_amount NUMERIC(10,2), below_minimum BOOLEAN)
LANGUAGE sql STABLE AS $$
  WITH s AS (SELECT COALESCE(SUM(l.line_total), 0)::NUMERIC(10,2) AS subtotal FROM fn_price_lines(p_items) l),
       f AS (SELECT CASE WHEN p_area_id IS NULL THEN NULL ELSE fn_delivery_fee(p_area_id, s.subtotal, p_is_asap) END AS fee FROM s)
  SELECT s.subtotal,
         f.fee,
         (s.subtotal + COALESCE(f.fee, 0))::NUMERIC(10,2),
         a.min_order_amount,
         COALESCE(s.subtotal < a.min_order_amount, FALSE)
    FROM s CROSS JOIN f
    LEFT JOIN delivery_areas a ON a.id = p_area_id;
$$;

-- ---------------------------------------------------------------------------
-- Display price: loose flowers (sold by kg from 50 g) are shown per 50 g, e.g. "₹20 / 50 g"
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_display_price(p_price NUMERIC, p_unit TEXT, p_min_qty NUMERIC)
RETURNS NUMERIC(10,2)
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_unit = 'kg' AND p_min_qty < 0.5 THEN fn_line_total(p_price, p_min_qty) ELSE p_price END::NUMERIC(10,2);
$$;

-- '50 g' for loose flowers; NULL = show the normal unit ("/ kg", "/ bunch" …)
CREATE OR REPLACE FUNCTION fn_display_per(p_unit TEXT, p_min_qty NUMERIC)
RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_unit = 'kg' AND p_min_qty < 0.5 THEN fn_qty_label(p_min_qty, 'kg') END;
$$;

-- Weight buttons for a product sold by kg: 50 g, 100 g, 250 g, 500 g, 750 g, 1 kg, 2 kg, 3 kg, 5 kg
-- (only those allowed by the product's min / step / max), each with its price.
CREATE OR REPLACE FUNCTION fn_weight_choices(p_product_id INT)
RETURNS TABLE (qty NUMERIC, label TEXT, amount NUMERIC(10,2))
LANGUAGE sql STABLE AS $$
  SELECT w.q, fn_qty_label(w.q, 'kg'), fn_line_total(fn_unit_price(p.id, '{}'), w.q)
    FROM products p
   CROSS JOIN unnest(ARRAY[0.05, 0.1, 0.25, 0.5, 0.75, 1, 2, 3, 5]::NUMERIC[]) AS w(q)
   WHERE p.id = p_product_id AND p.unit = 'kg'
     AND fn_qty_is_valid(w.q, p.min_qty, p.qty_step, p.max_qty)
   ORDER BY w.q;
$$;

-- Loose flowers: customers choose from 50 g up to 5 kg (bigger quantities go through Events & bulk orders)
UPDATE products SET max_qty = 5, unit_label = 'any weight · 50 g to 5 kg'
 WHERE unit = 'kg' AND min_qty = 0.05 AND department = 'flowers' AND max_qty > 5;
