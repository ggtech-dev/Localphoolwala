-- 018: "one delivery at a time" per rider now means one TRIP: a combined order's parts travel with its lead part.
--  orders.group_part = TRUE for the non-lead parts of a combined order. The unique index that stops a rider holding
--  two deliveries now ignores those parts, so the rider can carry every part of one combined order (and nothing else).

ALTER TABLE orders ADD COLUMN group_part BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN orders.group_part IS 'TRUE = a part of a combined order other than its lead (it travels with the lead part).';
UPDATE orders o SET group_part = TRUE FROM order_groups g WHERE o.group_id = g.id AND o.id <> g.lead_order_id;

DROP INDEX uq_agent_one_active_order;
CREATE UNIQUE INDEX uq_agent_one_active_order ON orders (agent_id)
  WHERE status IN ('accepted','ready','picked_up') AND agent_id IS NOT NULL AND NOT group_part;

-- the lead part is the one with the delivery charge: keep the flag in step when it is set or moves
CREATE FUNCTION fn_group_lead_flags() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.lead_order_id IS NOT NULL THEN
    -- the other parts first, then the lead (so the rider index never sees two lead parts at once)
    UPDATE orders SET group_part = TRUE WHERE group_id = NEW.id AND id <> NEW.lead_order_id AND NOT group_part;
    UPDATE orders SET group_part = FALSE WHERE id = NEW.lead_order_id AND group_part;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_group_lead_flags AFTER INSERT OR UPDATE OF lead_order_id ON order_groups
  FOR EACH ROW EXECUTE FUNCTION fn_group_lead_flags();
