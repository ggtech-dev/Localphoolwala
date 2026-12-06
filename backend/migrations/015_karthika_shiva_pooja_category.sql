-- "Karthika Masam – Shiva Pooja": one page with everything for Lord Shiva's pooja — bilva (maredu) leaves first,
-- lotus, jasmine, white chamanthi, crape jasmine, oleander… The Karthika banner opens it.
-- Categories get a "show on home page" switch, so a seasonal page can exist without a 13th tile on the home grid.
ALTER TABLE categories ADD COLUMN IF NOT EXISTS show_on_home BOOLEAN NOT NULL DEFAULT TRUE;

INSERT INTO categories (department, slug, name, name_te, description, icon, is_purpose, is_visible, show_on_home, sort_order)
VALUES ('flowers', 'karthika-shiva-pooja', 'Karthika Masam – Shiva Pooja', 'కార్తీక మాసం – శివ పూజ',
        'Bilva (maredu) leaves, lotus, jasmine, white chamanthi and garlands for Karthika Somavaram, Pournami and daily Shiva pooja. Banana leaves for Karthika deepam.',
        '🔱', FALSE, TRUE, FALSE, -4)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO product_categories (product_id, category_id)
SELECT p.id, c.id
  FROM products p
  JOIN categories c ON c.slug = 'karthika-shiva-pooja'
 WHERE p.deleted_at IS NULL
   AND p.slug IN ('bilva-leaves', 'banana-leaves', 'lotus-tamara', 'lotus-garland', 'jasmine-malle-string', 'loose-jasmine-buds',
                  'chrysanthemum-chamanthi-loose', 'chamanthi-garland', 'nandivardhanam-poolu', 'ganneru-oleander',
                  'parijatham-poolu', 'sampangi-tuberose', 'rose-garland-temple', 'marigold-garland')
ON CONFLICT DO NOTHING;

-- The banner button now opens this page (only if it still points to the old page)
UPDATE home_banners SET link_url = '/flowers/karthika-shiva-pooja'
 WHERE title = 'Karthika Masam — Flowers for Lord Shiva' AND link_url = '/flowers/god-seasonal-flowers';

-- Bilva (maredu) leaves first: the most important offering to Lord Shiva
UPDATE products SET is_featured = TRUE, sort_order = (SELECT MIN(sort_order) FROM products) - 1
 WHERE slug = 'bilva-leaves' AND deleted_at IS NULL AND sort_order > (SELECT MIN(sort_order) FROM products);
