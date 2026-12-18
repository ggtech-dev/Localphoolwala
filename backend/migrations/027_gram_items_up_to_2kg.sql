-- Items sold by grams (loose weight items, and packs labelled "100 g", "50 g" …) can be ordered up to at least 2 kg,
-- so a customer can tap 250 g / 500 g / 1 kg / 2 kg in the app. Bigger limits stay as they are.
UPDATE products
   SET max_qty = GREATEST(max_qty, ceil(2000.0 / g)::int), updated_at = now()
  FROM (SELECT id AS pid, COALESCE(unit_grams, NULLIF(substring(unit_label FROM '^\s*(\d+)\s*g\s*$'), '')::int) AS g FROM products) x
 WHERE x.pid = products.id AND x.g > 0 AND x.g <= 1000 AND products.max_qty < ceil(2000.0 / x.g);
