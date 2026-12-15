-- 011: Fruits (same as the live LocalPhoolwala "Fruits" tab) + two kinds of shop.
--  * categories / products get a department: 'flowers' (everything so far) or 'fruits'
--  * shops get a shop_type: 'flowers' or 'fruits', chosen when the owner registers
--  * a shop can only put items of its own type on its menu (checked here, whatever app sends it)
--  * fruits are sold by the dozen and functions get fruit trays: two new sell units

ALTER TABLE categories ADD COLUMN department TEXT NOT NULL DEFAULT 'flowers' CHECK (department IN ('flowers','fruits'));
ALTER TABLE products   ADD COLUMN department TEXT NOT NULL DEFAULT 'flowers' CHECK (department IN ('flowers','fruits'));
ALTER TABLE shops      ADD COLUMN shop_type  TEXT NOT NULL DEFAULT 'flowers' CHECK (shop_type IN ('flowers','fruits'));
CREATE INDEX idx_products_department ON products (department) WHERE is_active;
CREATE INDEX idx_shops_type ON shops (franchise_id, shop_type, status);

ALTER TABLE products DROP CONSTRAINT products_sell_unit_check;
ALTER TABLE products ADD CONSTRAINT products_sell_unit_check
  CHECK (sell_unit IN ('piece','bunch','garland','string','set','pack','basket','box','weight','dozen','tray'));

-- A product's categories must be of its own department
CREATE OR REPLACE FUNCTION fn_product_category_dept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT department FROM products WHERE id = NEW.product_id) IS DISTINCT FROM (SELECT department FROM categories WHERE id = NEW.category_id) THEN
    RAISE EXCEPTION 'A fruit goes in fruit categories and a flower in flower categories' USING ERRCODE = 'PW400';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_product_category_dept BEFORE INSERT OR UPDATE ON product_categories
  FOR EACH ROW EXECUTE FUNCTION fn_product_category_dept();

-- Fruits shops list fruits only, flower shops flowers only
CREATE OR REPLACE FUNCTION fn_shop_product_type() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_type TEXT; v_dept TEXT;
BEGIN
  SELECT shop_type INTO v_type FROM shops WHERE id = NEW.shop_id;
  SELECT department INTO v_dept FROM products WHERE id = NEW.product_id;
  IF v_type IS DISTINCT FROM v_dept THEN
    RAISE EXCEPTION '%', CASE WHEN v_type = 'fruits' THEN 'This is a fruits shop: only fruits can be added to the menu'
                              ELSE 'This is a flower shop: only flowers can be added to the menu' END
      USING ERRCODE = 'PW400';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_shop_product_type BEFORE INSERT OR UPDATE OF shop_id, product_id ON shop_products
  FOR EACH ROW EXECUTE FUNCTION fn_shop_product_type();

-- The shop type can change only while the menu is empty
CREATE OR REPLACE FUNCTION fn_shop_type_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.shop_type <> OLD.shop_type AND EXISTS (SELECT 1 FROM shop_products WHERE shop_id = NEW.id) THEN
    RAISE EXCEPTION 'Remove every item from the menu before changing the type of shop' USING ERRCODE = 'PW409';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_shop_type_change BEFORE UPDATE OF shop_type ON shops
  FOR EACH ROW EXECUTE FUNCTION fn_shop_type_change();
