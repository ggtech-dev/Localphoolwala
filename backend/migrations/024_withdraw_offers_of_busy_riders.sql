-- A rider who became busy (accepted / was given another order) in the same moment an offer was being made to them
-- must not keep that offer: it would block the order until the offer expires and confuse the rider.
-- Runs every few seconds just before fn_dispatch_tick(), so the order is offered to the next free rider right away.
CREATE OR REPLACE FUNCTION fn_withdraw_busy_offers() RETURNS INT LANGUAGE plpgsql AS $$
DECLARE v INT;
BEGIN
  UPDATE dispatch_offers d SET status = 'withdrawn', responded_at = now()
   WHERE d.id IN (
     SELECT d2.id FROM dispatch_offers d2
      WHERE d2.status = 'offered'
        AND EXISTS (SELECT 1 FROM orders x WHERE x.agent_id = d2.agent_id AND x.id <> d2.order_id
                       AND x.status IN ('accepted','ready','picked_up'))
      ORDER BY d2.id FOR UPDATE SKIP LOCKED);
  GET DIAGNOSTICS v = ROW_COUNT;
  RETURN v;
END $$;
