-- ---------------------------------------------------------------------------
-- Offer: free delivery on a customer's first order — once per mobile number.
-- "First order" = this mobile number has no order that is placed / in progress / delivered.
-- A cancelled or rejected first order gives the offer back.
-- Switched on/off in Admin → Settings (settings.ordering.first_order_free_delivery, default on).
-- ---------------------------------------------------------------------------
ALTER TABLE orders ADD COLUMN IF NOT EXISTS first_order_offer BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION fn_first_order_free(p_customer_id INT) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
  SELECT p_customer_id IS NOT NULL
     AND COALESCE((SELECT (value->>'first_order_free_delivery')::boolean FROM settings WHERE key = 'ordering'), TRUE)
     AND NOT EXISTS (
       SELECT 1
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
        WHERE c.phone = (SELECT phone FROM customers WHERE id = p_customer_id)
          AND o.status NOT IN ('cancelled', 'rejected')
     );
$$;
