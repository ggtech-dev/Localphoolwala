-- Remove a shop or delivery partner from the platform (city manager only).
--
-- Used for the "(Test)" shops and riders kept for trying the apps before real shops join: once local shops are
-- on board, the city manager removes them from the admin panel.
-- Only an account with NO money history can be removed: orders, price requests, subscriptions, payouts and cash
-- hand-overs must stay in the books, so an account that has them is suspended instead.
-- Its menu, item requests, open offers and phone alerts go with it; the audit log keeps who removed what and why.

CREATE OR REPLACE FUNCTION fn_admin_remove_account(p_kind TEXT, p_id INT, p_admin_id INT, p_reason TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_admin admins;
  v_fid   INT;
  v_name  TEXT;
  v_code  TEXT;
  v_phone TEXT;
  v_n     INT;
  v_what  TEXT := CASE p_kind WHEN 'shop' THEN 'shop' ELSE 'delivery partner' END;
BEGIN
  IF p_kind NOT IN ('shop', 'agent') THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = 'PW400'; END IF;
  IF COALESCE(length(trim(p_reason)), 0) < 3 THEN RAISE EXCEPTION 'Please give a reason' USING ERRCODE = 'PW400'; END IF;
  SELECT * INTO v_admin FROM admins WHERE id = p_admin_id AND is_active;
  IF NOT FOUND OR v_admin.role <> 'manager' THEN
    RAISE EXCEPTION 'Only the city manager can remove a %', v_what USING ERRCODE = 'PW403';
  END IF;

  IF p_kind = 'shop' THEN
    SELECT franchise_id, shop_name, code, phone INTO v_fid, v_name, v_code, v_phone FROM shops WHERE id = p_id FOR UPDATE;
  ELSE
    SELECT franchise_id, name, code, phone INTO v_fid, v_name, v_code, v_phone FROM agents WHERE id = p_id FOR UPDATE;
  END IF;
  IF v_fid IS NULL OR v_fid <> v_admin.franchise_id THEN
    RAISE EXCEPTION '% not found', initcap(v_what) USING ERRCODE = 'PW404';
  END IF;

  -- anything in the books keeps the account
  IF p_kind = 'shop' THEN
    SELECT (SELECT count(*) FROM orders WHERE shop_id = p_id)
         + (SELECT count(*) FROM price_requests WHERE shop_id = p_id)
         + (SELECT count(*) FROM price_offers WHERE shop_id = p_id)
         + (SELECT count(*) FROM subscriptions WHERE shop_id = p_id)
         + (SELECT count(*) FROM subscription_deliveries WHERE shop_id = p_id)
         + (SELECT count(*) FROM subscription_shop_payouts WHERE shop_id = p_id)
         + (SELECT count(*) FROM payouts WHERE party_type = 'shop' AND party_id = p_id)
      INTO v_n;
  ELSE
    SELECT (SELECT count(*) FROM orders WHERE agent_id = p_id)
         + (SELECT count(*) FROM cash_deposits WHERE agent_id = p_id)
         + (SELECT count(*) FROM subscriptions WHERE agent_id = p_id)
         + (SELECT count(*) FROM subscription_deliveries WHERE agent_id = p_id)
         + (SELECT count(*) FROM payouts WHERE party_type = 'agent' AND party_id = p_id)
      INTO v_n;
  END IF;
  IF v_n > 0 THEN
    RAISE EXCEPTION '% has orders or payments on record, so it cannot be removed. Suspend it instead.', v_name USING ERRCODE = 'PW409';
  END IF;

  DELETE FROM push_subscriptions WHERE role = p_kind AND owner_id = p_id;
  IF p_kind = 'shop' THEN
    DELETE FROM shops WHERE id = p_id;           -- menu (shop_products) and item requests go with it
  ELSE
    DELETE FROM agents WHERE id = p_id;          -- open offers (dispatch_offers) go with it
  END IF;

  INSERT INTO audit_log (franchise_id, actor_type, actor_id, action, entity, entity_id, details)
  VALUES (v_fid, 'admin', p_admin_id, 'removed', p_kind, p_id,
          jsonb_build_object('name', v_name, 'code', v_code, 'phone', v_phone, 'reason', trim(p_reason)));
END $$;
