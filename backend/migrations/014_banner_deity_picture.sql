-- Festival banners can show a god's picture in a tall gold frame next to the flower photos
-- (Admin → Home banners → "God picture"). The two pictures below ship with the code in backend/media/deity.
ALTER TABLE home_banners ADD COLUMN IF NOT EXISTS deity_image TEXT CHECK (deity_image IS NULL OR deity_image LIKE '/%');

UPDATE home_banners SET deity_image = '/media/deity/lord-ayyappa.webp'
 WHERE title = 'Lord Ayyappa Season Flowers' AND deity_image IS NULL;
UPDATE home_banners SET deity_image = '/media/deity/lord-shiva.webp'
 WHERE title = 'Karthika Masam — Flowers for Lord Shiva' AND deity_image IS NULL;
