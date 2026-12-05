-- Home page advertisement banners (scrolling carousel at the top of the shop).
-- The owner manages them in Admin → Home banners: text in English and Telugu, photos, colour theme,
-- where the button goes, and the dates they show (e.g. Ayyappa Mandala season, Bathukamma, Diwali).
CREATE TABLE IF NOT EXISTS home_banners (
  id          SERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  title_te    TEXT,
  subtitle    TEXT,
  subtitle_te TEXT,
  cta_label   TEXT NOT NULL DEFAULT 'Shop now',
  link_url    TEXT NOT NULL DEFAULT '/flowers' CHECK (link_url LIKE '/%'),   -- shop pages only
  images      JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(images) = 'array'),
  theme       TEXT NOT NULL DEFAULT 'saffron' CHECK (theme IN ('saffron', 'maroon', 'night', 'green', 'gold', 'pink')),
  starts_on   DATE,
  ends_on     DATE,
  sort_order  INT NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT home_banners_dates CHECK (starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on)
);

CREATE INDEX IF NOT EXISTS home_banners_active ON home_banners (is_active, sort_order);

DROP TRIGGER IF EXISTS home_banners_updated_at ON home_banners;
CREATE TRIGGER home_banners_updated_at BEFORE UPDATE ON home_banners FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();
