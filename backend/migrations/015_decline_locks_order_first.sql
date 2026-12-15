-- 015: a rider's "no" takes the order lock first, like every other order action
--
-- Found by the busy-day test (with the deadlock details the API now logs): rider B declined order X while rider A
-- accepted order X. Decline changed B's offer row first and then locked order X (to offer it to the next riders);
-- accept locked order X first and then withdrew B's offer → each waited for the other. The API's automatic retry
-- hid it from the riders, but the fix is to take the locks in the same order everywhere: order first, then offers.
CREATE OR REPLACE FUNCTION fn_agent_decline_offer(p_order_id INT, p_agent_id INT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE v_rows INT;
BEGIN
  PERFORM fn_lock_order(p_order_id);
  UPDATE dispatch_offers SET status = 'declined', responded_at = now()
   WHERE order_id = p_order_id AND agent_id = p_agent_id AND status = 'offered';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN RAISE EXCEPTION 'This offer is no longer open' USING ERRCODE = 'PW409'; END IF;
  PERFORM fn_order_event(p_order_id, 'partner_declined', 'agent', p_agent_id);
  PERFORM fn_dispatch(p_order_id);   -- sends to the next nearest partners if nobody else is still deciding
END $$;
