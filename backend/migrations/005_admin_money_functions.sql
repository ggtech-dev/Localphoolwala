-- Admin money calculations in PostgreSQL: event quotations and payment / refund sums.

-- Quotation subtotal: sum of unit_price × quantity, each line rounded to paise.
-- p_items: [{"name": "...", "unit_price": 1500, "quantity": 2}, …]
CREATE OR REPLACE FUNCTION fn_quotation_subtotal(p_items JSONB)
RETURNS NUMERIC(10,2)
LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(SUM(fn_line_total((i->>'unit_price')::NUMERIC, (i->>'quantity')::NUMERIC)), 0)::NUMERIC(10,2)
    FROM jsonb_array_elements(p_items) AS i;
$$;

-- Quotation amount the customer pays = items + delivery fee
CREATE OR REPLACE FUNCTION fn_quotation_amount(p_items JSONB, p_delivery_fee NUMERIC)
RETURNS NUMERIC(10,2)
LANGUAGE sql IMMUTABLE AS $$
  SELECT (fn_quotation_subtotal(p_items) + COALESCE(p_delivery_fee, 0))::NUMERIC(10,2);
$$;

-- Money received and refunded for an order, what can still be refunded, and whether it is fully paid / refunded
CREATE OR REPLACE FUNCTION fn_order_payments(p_order_id INT)
RETURNS TABLE (paid NUMERIC(10,2), refunded NUMERIC(10,2), refundable NUMERIC(10,2), fully_paid BOOLEAN, fully_refunded BOOLEAN)
LANGUAGE sql STABLE AS $$
  WITH s AS (
    SELECT COALESCE(SUM(amount) FILTER (WHERE kind = 'payment' AND status = 'success'), 0)::NUMERIC(10,2) AS paid,
           COALESCE(SUM(amount) FILTER (WHERE kind = 'refund' AND status = 'success'), 0)::NUMERIC(10,2) AS refunded
      FROM payments WHERE order_id = p_order_id
  )
  SELECT s.paid, s.refunded, (s.paid - s.refunded)::NUMERIC(10,2),
         s.paid >= o.total,
         s.paid > 0 AND s.refunded >= s.paid
    FROM s CROSS JOIN orders o
   WHERE o.id = p_order_id;
$$;
