-- Shop and partner codes are numbered per city: SDP-S001, SDP-S002 … GJW-S001; SDP-D001 …
-- (002 used one global counter, which gave codes like GJW-S025 for a city's first shop.)
-- The city row is locked while the next number is worked out, so two sign-ups at once never get the same code.

CREATE OR REPLACE FUNCTION fn_next_code(p_franchise_id INT, p_kind TEXT)
RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
  v_prefix TEXT;
  v_n      INT;
BEGIN
  IF p_kind NOT IN ('S', 'D') THEN
    RAISE EXCEPTION 'Unknown code kind %', p_kind USING ERRCODE = 'PW400';
  END IF;
  SELECT code || '-' || p_kind INTO v_prefix FROM franchises WHERE id = p_franchise_id FOR UPDATE;
  IF v_prefix IS NULL THEN
    RAISE EXCEPTION 'City not found' USING ERRCODE = 'PW404';
  END IF;
  -- highest number already used with this prefix (in any city, in case a city code was ever reused)
  IF p_kind = 'S' THEN
    SELECT COALESCE(max(substring(code FROM '([0-9]+)$')::int), 0) + 1 INTO v_n FROM shops WHERE code LIKE v_prefix || '%';
  ELSE
    SELECT COALESCE(max(substring(code FROM '([0-9]+)$')::int), 0) + 1 INTO v_n FROM agents WHERE code LIKE v_prefix || '%';
  END IF;
  RETURN v_prefix || lpad(v_n::text, GREATEST(3, length(v_n::text)), '0');
END $$;

DROP SEQUENCE IF EXISTS shop_code_seq;
DROP SEQUENCE IF EXISTS agent_code_seq;
