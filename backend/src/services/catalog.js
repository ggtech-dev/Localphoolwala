import { query } from '../db.js';
import { monthOf } from '../lib/time.js';

// $1 is always the stock date used for availability.
export const PRODUCT_SELECT = `
  SELECT p.id, p.department, p.slug, p.name, p.name_te, p.short_description, p.description, p.contents,
         p.unit, p.unit_label, p.price, p.compare_at_price, p.min_qty, p.qty_step, p.max_qty,
         p.is_active, p.is_available, p.is_featured, p.is_customizable, p.is_combo, p.includes_fruits,
         p.track_stock, p.default_daily_stock, p.low_stock_threshold, p.occasion_tags, p.colors,
         p.available_months, p.lead_time_hours, p.delivery_note, p.attributes, p.sort_order, p.deleted_at,
         p.created_at, p.updated_at,
         d.is_enabled AS department_enabled,
         i.stock_qty, i.sold_qty, i.is_sold_out,
         (SELECT url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image_url,
         EXISTS (SELECT 1 FROM product_options po WHERE po.product_id = p.id) AS has_options
    FROM products p
    JOIN departments d ON d.code = p.department
    LEFT JOIN inventory i ON i.product_id = p.id AND i.stock_date = $1
`;

export async function isFruitsEnabled(runner = { query }) {
  const { rows } = await runner.query(`SELECT is_enabled FROM departments WHERE code = 'fruits'`);
  return Boolean(rows[0]?.is_enabled);
}

/** Remaining sellable quantity for the date (null = not stock-tracked / unlimited) */
export function remainingStock(row) {
  if (!row.track_stock) return null;
  if (row.stock_qty !== null && row.stock_qty !== undefined) return Number(row.stock_qty) - Number(row.sold_qty);
  return Number(row.default_daily_stock ?? 0);
}

/** Decide if a product row can be sold on `date`. Never throws. */
export function computeAvailability(row, date, fruitsEnabled) {
  if (row.deleted_at || !row.is_active || !row.department_enabled) return { available: false, reason: 'Not available' };
  if (row.includes_fruits && !fruitsEnabled) return { available: false, reason: 'Not available' };
  if (!row.is_available) return { available: false, reason: 'Sold out' };
  if (row.available_months?.length && !row.available_months.includes(monthOf(date))) {
    return { available: false, reason: 'Out of season', out_of_season: true };
  }
  const remaining = remainingStock(row);
  if (remaining === null) return { available: true, remaining: null };
  if (row.is_sold_out || remaining < Number(row.min_qty)) {
    return { available: false, remaining: Math.max(0, remaining), reason: 'Sold out for this date' };
  }
  return { available: true, remaining, low_stock: remaining <= Number(row.low_stock_threshold) };
}

/** Shape a product row for customers (no internal stock numbers unless running low) */
export function toPublicProduct(row, date, fruitsEnabled) {
  const a = computeAvailability(row, date, fruitsEnabled);
  return {
    id: row.id,
    department: row.department,
    slug: row.slug,
    name: row.name,
    name_te: row.name_te,
    short_description: row.short_description,
    unit: row.unit,
    unit_label: row.unit_label,
    price: row.price,
    compare_at_price: row.compare_at_price,
    min_qty: Number(row.min_qty),
    qty_step: Number(row.qty_step),
    max_qty: Number(row.max_qty),
    is_featured: row.is_featured,
    is_customizable: row.is_customizable,
    is_combo: row.is_combo,
    includes_fruits: row.includes_fruits,
    occasion_tags: row.occasion_tags,
    colors: row.colors,
    lead_time_hours: row.lead_time_hours,
    delivery_note: row.delivery_note,
    attributes: row.attributes,
    image_url: row.image_url,
    has_options: row.has_options,
    availability: {
      available: a.available,
      reason: a.reason || null,
      out_of_season: Boolean(a.out_of_season),
      only_left: a.available && a.low_stock ? a.remaining : null,
    },
  };
}

/** Full product detail for the product page */
export async function getProductDetail(where, value, date, { includeHidden = false } = {}) {
  const { rows } = await query(`${PRODUCT_SELECT} WHERE p.${where} = $2 AND p.deleted_at IS NULL`, [date, value]);
  const row = rows[0];
  if (!row) return null;
  const fruitsEnabled = await isFruitsEnabled();
  if (!includeHidden && (!row.is_active || !row.department_enabled || (row.includes_fruits && !fruitsEnabled))) return null;

  const [images, options, combo, categories, substitutes] = await Promise.all([
    query('SELECT id, url, alt FROM product_images WHERE product_id = $1 ORDER BY sort_order, id', [row.id]),
    query('SELECT id, group_name, name, price_delta, is_default FROM product_options WHERE product_id = $1 ORDER BY group_name, sort_order, id', [row.id]),
    query('SELECT item_name, quantity_label, value FROM combo_items WHERE product_id = $1 ORDER BY sort_order, id', [row.id]),
    query(`SELECT c.id, c.slug, c.name, c.name_te FROM categories c JOIN product_categories pc ON pc.category_id = c.id
            WHERE pc.product_id = $1 AND c.is_visible ORDER BY c.sort_order`, [row.id]),
    query(`${PRODUCT_SELECT} WHERE p.id IN (SELECT substitute_id FROM product_substitutes WHERE product_id = $2) AND p.deleted_at IS NULL`, [date, row.id]),
  ]);

  // Group options: [{ group, choices: [...] }]
  const groups = [];
  for (const o of options.rows) {
    let g = groups.find((x) => x.group === o.group_name);
    if (!g) groups.push((g = { group: o.group_name, choices: [] }));
    g.choices.push({ id: o.id, name: o.name, price_delta: o.price_delta, is_default: o.is_default });
  }

  return {
    ...toPublicProduct(row, date, fruitsEnabled),
    description: row.description,
    contents: row.contents,
    images: images.rows,
    option_groups: groups,
    combo_items: combo.rows,
    categories: categories.rows,
    substitutes: substitutes.rows
      .map((s) => toPublicProduct(s, date, fruitsEnabled))
      .filter((s) => s.availability.available),
  };
}
