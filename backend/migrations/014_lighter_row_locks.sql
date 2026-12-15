-- 014: lighter row locks, so busy moments queue instead of colliding
--
-- After 013 the busy-day test still saw two rare deadlocks (the API retried them, so nobody saw an error). Causes:
--  1. Orders and riders were locked with FOR UPDATE. That lock also blocks the small "key share" lock PostgreSQL takes
--     whenever another transaction inserts a row that points at the order or rider (an order event, a new offer).
--     FOR NO KEY UPDATE still makes two changes to the same order / rider wait for each other, but no longer blocks
--     those inserts — the standard choice when the row's id is not being changed.
--  2. Putting stock back after a cancel updated the shop's items in any order, while placing an order locks them in
--     product order. Now both use product order.

CREATE OR REPLACE FUNCTION fn_lock_order(p_order_id INT)
RETURNS orders LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404'; END IF;
  RETURN o;
END $$;

CREATE OR REPLACE FUNCTION fn_agent_accept_offer(p_order_id INT, p_agent_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders; a RECORD; d RECORD;
BEGIN
  o := fn_lock_order(p_order_id);
  IF o.agent_id = p_agent_id THEN RETURN; END IF;               -- double tap: already yours
  IF o.agent_id IS NOT NULL THEN
    RAISE EXCEPTION 'Another partner already took this order' USING ERRCODE = 'PW409';
  END IF;
  IF o.status NOT IN ('accepted', 'ready') THEN
    RAISE EXCEPTION 'This order is no longer available' USING ERRCODE = 'PW409';
  END IF;

  SELECT * INTO d FROM dispatch_offers WHERE order_id = o.id AND agent_id = p_agent_id FOR UPDATE;
  IF NOT FOUND OR d.status <> 'offered' OR d.expires_at <= now() THEN
    RAISE EXCEPTION 'This offer has expired' USING ERRCODE = 'PW409';
  END IF;

  SELECT * INTO a FROM agents WHERE id = p_agent_id FOR NO KEY UPDATE;
  IF a.status <> 'approved' OR NOT a.is_online THEN
    RAISE EXCEPTION 'Go online to accept orders' USING ERRCODE = 'PW403';
  END IF;
  IF EXISTS (SELECT 1 FROM orders WHERE agent_id = p_agent_id AND status IN ('accepted','ready','picked_up')) THEN
    RAISE EXCEPTION 'Finish your current delivery first' USING ERRCODE = 'PW409';
  END IF;

  UPDATE orders SET agent_id = p_agent_id, assigned_at = now(), dispatch_status = 'assigned', updated_at = now() WHERE id = o.id;
  UPDATE dispatch_offers SET status = 'accepted', responded_at = now() WHERE id = d.id;
  PERFORM fn_withdraw_offers(o.id, p_agent_id);
  PERFORM fn_order_event(o.id, 'partner_assigned', 'agent', p_agent_id, a.name);
END $$;

CREATE OR REPLACE FUNCTION fn_admin_assign_agent(p_order_id INT, p_agent_id INT, p_admin_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE o orders; a RECORD;
BEGIN
  o := fn_lock_order(p_order_id);
  IF NOT EXISTS (SELECT 1 FROM admins WHERE id = p_admin_id AND franchise_id = o.franchise_id AND is_active) THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PW404';
  END IF;
  IF o.status NOT IN ('accepted', 'ready') THEN
    RAISE EXCEPTION 'Partners can be assigned only to accepted orders (this one is %)', o.status USING ERRCODE = 'PW409';
  END IF;
  IF o.agent_id IS NOT NULL THEN RAISE EXCEPTION 'A partner is already assigned' USING ERRCODE = 'PW409'; END IF;

  SELECT * INTO a FROM agents WHERE id = p_agent_id AND franchise_id = o.franchise_id FOR NO KEY UPDATE;
  IF NOT FOUND OR a.status <> 'approved' THEN RAISE EXCEPTION 'Choose an approved partner of this city' USING ERRCODE = 'PW400'; END IF;
  IF EXISTS (SELECT 1 FROM orders WHERE agent_id = p_agent_id AND status IN ('accepted','ready','picked_up')) THEN
    RAISE EXCEPTION '% is busy with another delivery', a.name USING ERRCODE = 'PW409';
  END IF;

  UPDATE orders SET agent_id = p_agent_id, assigned_at = now(), dispatch_status = 'assigned', updated_at = now() WHERE id = o.id;
  -- every open offer for this order (the chosen rider's too) and the chosen rider's offers for other orders
  PERFORM 1 FROM dispatch_offers WHERE status = 'offered' AND (order_id = o.id OR agent_id = p_agent_id) ORDER BY id FOR UPDATE;
  UPDATE dispatch_offers SET status = 'withdrawn', responded_at = now()
   WHERE status = 'offered' AND (order_id = o.id OR agent_id = p_agent_id);
  PERFORM fn_order_event(o.id, 'partner_assigned', 'admin', p_admin_id, a.name || ' (assigned by admin)');
END $$;

-- A pooja order took no stock from the shop's app menu, so cancelling it gives none back
CREATE OR REPLACE FUNCTION fn_restore_stock(p_order_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM shop_products sp
    JOIN orders o ON o.id = p_order_id AND sp.shop_id = o.shop_id AND o.source = 'app'
   WHERE sp.product_id IN (SELECT product_id FROM order_items WHERE order_id = p_order_id)
   ORDER BY sp.product_id
     FOR NO KEY UPDATE OF sp;
  UPDATE shop_products sp SET stock_qty = sp.stock_qty + oi.quantity, updated_at = now()
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
   WHERE oi.order_id = p_order_id AND sp.shop_id = o.shop_id AND sp.product_id = oi.product_id AND o.source = 'app';
END $$;
