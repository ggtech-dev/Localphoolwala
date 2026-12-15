-- 013: no deadlocks when two riders accept offers at the same moment
--
-- Found by the busy-day load test (npm run test:load): rider A accepts order X while rider B accepts order Y.
-- Each one withdraws the other open offers of its order AND its own offers for other orders, so A must touch
-- B's offer for X and B must touch A's offer for Y. The rows were updated in whatever order the table scan met
-- them, so the two could wait for each other → PostgreSQL "deadlock detected" → the rider saw "Something went wrong".
--
-- Fix: lock the offers to withdraw in one fixed order (by id) before changing them. Two accepts then always
-- queue in the same order and never wait on each other in a circle. (The API also retries a statement once
-- if PostgreSQL ever reports a deadlock: see src/db.js.)

CREATE OR REPLACE FUNCTION fn_withdraw_offers(p_order_id INT, p_agent_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  -- this order's open offers to other riders, and this rider's open offers for other orders
  PERFORM 1 FROM dispatch_offers
    WHERE status = 'offered'
      AND ((order_id = p_order_id AND agent_id <> p_agent_id) OR (agent_id = p_agent_id AND order_id <> p_order_id))
    ORDER BY id FOR UPDATE;
  UPDATE dispatch_offers SET status = 'withdrawn', responded_at = now()
   WHERE status = 'offered'
     AND ((order_id = p_order_id AND agent_id <> p_agent_id) OR (agent_id = p_agent_id AND order_id <> p_order_id));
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

  SELECT * INTO a FROM agents WHERE id = p_agent_id FOR UPDATE;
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

  SELECT * INTO a FROM agents WHERE id = p_agent_id AND franchise_id = o.franchise_id FOR UPDATE;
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

-- The 10-second timer never waits for a row someone is changing right now: it skips it and takes it on the next tick.
CREATE OR REPLACE FUNCTION fn_dispatch_tick()
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_expired INT; v_redispatched INT := 0; v_timeouts INT := 0; r RECORD;
  v_timeout INT := fn_setting_int('shop_accept_timeout_minutes');
BEGIN
  UPDATE dispatch_offers SET status = 'expired', responded_at = now()
   WHERE id IN (SELECT id FROM dispatch_offers WHERE status = 'offered' AND expires_at <= now() ORDER BY id FOR UPDATE SKIP LOCKED);
  GET DIAGNOSTICS v_expired = ROW_COUNT;

  FOR r IN SELECT o.id FROM orders o
            WHERE o.status IN ('accepted','ready') AND o.agent_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = o.id AND d.status = 'offered')
            ORDER BY o.accepted_at, o.id
            FOR UPDATE OF o SKIP LOCKED
  LOOP
    v_redispatched := v_redispatched + fn_dispatch(r.id);
  END LOOP;

  FOR r IN SELECT o.id FROM orders o WHERE o.status = 'placed' AND o.placed_at < now() - make_interval(mins => v_timeout)
            ORDER BY o.id FOR UPDATE OF o SKIP LOCKED LOOP
    PERFORM fn_cancel_order(r.id, 'system', NULL, 'Shop did not accept within ' || v_timeout || ' minutes');
    v_timeouts := v_timeouts + 1;
  END LOOP;

  RETURN jsonb_build_object('expired_offers', v_expired, 'offers_sent', v_redispatched, 'shop_timeouts', v_timeouts);
END $$;


-- ---------------------------------------------------------------------------
-- A rider's "no" is not forever
--
-- Also found by the busy-day test: the demo Gajwel has one rider, who declined an order once and the order was never offered
-- to anyone again (declined riders were skipped for good), so it waited for a rider until the city admin noticed.
-- Now a rider who declined is offered the order again after agent_decline_cooldown_minutes (head office setting).
-- ---------------------------------------------------------------------------
INSERT INTO platform_settings (key, value, description) VALUES
  ('agent_decline_cooldown_minutes', '3', 'A delivery partner who declined an order is offered it again after this many minutes if nobody else took it')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION fn_dispatch_auto(p_order_id INT)
RETURNS INT LANGUAGE plpgsql AS $$
DECLARE
  o orders; s RECORD; f RECORD;
  v_sent INT := 0;
  v_batch INT := fn_setting_int('agent_offer_batch_size');
  v_secs INT := fn_setting_int('agent_offer_seconds');
  v_fresh INT := fn_setting_int('agent_location_fresh_minutes');
  v_cool INT := fn_setting_int('agent_decline_cooldown_minutes');
BEGIN
  o := fn_lock_order(p_order_id);
  IF o.status NOT IN ('accepted', 'ready') OR o.agent_id IS NOT NULL THEN RETURN 0; END IF;
  -- still waiting on live offers → nothing to do
  IF EXISTS (SELECT 1 FROM dispatch_offers WHERE order_id = o.id AND status = 'offered' AND expires_at > now()) THEN
    RETURN 0;
  END IF;

  SELECT * INTO s FROM shops WHERE id = o.shop_id;
  SELECT * INTO f FROM franchises WHERE id = o.franchise_id;

  WITH candidates AS (
    SELECT a.id, fn_distance_km(a.lat, a.lng, s.lat, s.lng) AS dist
      FROM agents a
     WHERE a.franchise_id = o.franchise_id
       AND a.status = 'approved' AND a.is_online
       AND a.location_at > now() - make_interval(mins => v_fresh)
       AND NOT EXISTS (SELECT 1 FROM orders x WHERE x.agent_id = a.id AND x.status IN ('accepted','ready','picked_up'))
       -- a rider who said no is asked again after a few minutes (in a small city they may be the only rider)
       AND NOT EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = o.id AND d.agent_id = a.id
                         AND (d.status = 'offered' OR (d.status = 'declined' AND d.responded_at > now() - make_interval(mins => v_cool))))
  ), chosen AS (
    SELECT id, dist FROM candidates WHERE dist <= f.agent_radius_km ORDER BY dist, id LIMIT v_batch
  ), ins AS (
    INSERT INTO dispatch_offers AS d (order_id, agent_id, round, distance_km, status, offered_at, expires_at, responded_at)
    SELECT o.id, chosen.id, o.dispatch_round + 1, chosen.dist, 'offered', now(), now() + make_interval(secs => v_secs), NULL
      FROM chosen
    ON CONFLICT (order_id, agent_id) DO UPDATE
       SET round = EXCLUDED.round, distance_km = EXCLUDED.distance_km, status = 'offered',
           offered_at = EXCLUDED.offered_at, expires_at = EXCLUDED.expires_at, responded_at = NULL
    RETURNING 1
  )
  SELECT count(*) INTO v_sent FROM ins;

  IF v_sent > 0 THEN
    UPDATE orders SET dispatch_status = 'searching', dispatch_round = dispatch_round + 1, updated_at = now() WHERE id = o.id;
    PERFORM fn_order_event(o.id, 'offered_to_partners', 'system', NULL, v_sent || ' partner(s), round ' || (o.dispatch_round + 1));
  ELSIF o.dispatch_status <> 'no_agent' THEN
    UPDATE orders SET dispatch_status = 'no_agent', updated_at = now() WHERE id = o.id;
    PERFORM fn_order_event(o.id, 'no_partner_free', 'system', NULL, 'No free delivery partner nearby; retrying automatically');
  END IF;
  RETURN v_sent;
END $$;
