-- One category "Weddings & Other Occasions" instead of two, so the home page shows 12 category boxes (3 even rows of 4).
-- Every product of "Other Occasions" is also put in "Weddings"; "Other Occasions" is hidden (kept, not deleted,
-- so nothing linked to it breaks and it can be shown again from Admin → Categories).
-- Safe to run more than once; does nothing if either category is missing.

INSERT INTO product_categories (product_id, category_id)
SELECT pc.product_id, w.id
  FROM product_categories pc
  JOIN categories o ON o.id = pc.category_id AND o.slug = 'other-occasions'
  JOIN categories w ON w.slug = 'weddings'
ON CONFLICT DO NOTHING;

UPDATE categories
   SET name = 'Weddings & Other Occasions',
       name_te = 'పెళ్లి & ఇతర సందర్భాలు',
       description = 'Varmala, bridal flowers and wedding decoration — plus congratulations, thank-you and condolence flowers.',
       updated_at = now()
 WHERE slug = 'weddings' AND EXISTS (SELECT 1 FROM categories WHERE slug = 'other-occasions');

UPDATE categories SET is_visible = FALSE, updated_at = now() WHERE slug = 'other-occasions';
