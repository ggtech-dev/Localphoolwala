import { query } from '../db.js';
import { getSettings } from '../lib/settings.js';
import { todayIST, istDateTime, daysBetween, isValidDateStr, formatTime12 } from '../lib/time.js';

export async function findAreaByPincode(runner, pincode) {
  const { rows } = await runner.query('SELECT * FROM fn_find_area_by_pincode($1)', [String(pincode || '').trim()]);
  return rows[0] || null;
}

export function publicArea(a) {
  return {
    id: a.id,
    name: a.name,
    city: a.city,
    delivery_fee: a.delivery_fee,
    free_delivery_above: a.free_delivery_above,
    min_order_amount: a.min_order_amount,
    asap_enabled: a.asap_enabled,
    asap_eta_minutes: a.asap_eta_minutes,
    asap_fee: a.asap_fee,
  };
}

/**
 * Everything a customer can book for one address (pincode) and date.
 * Only slots that are genuinely bookable are marked available.
 * leadTimeHours: largest product lead time in the cart (e.g. wedding garlands need 24h).
 */
export async function getDeliveryOptions(runner = { query }, { pincode, date, settings, leadTimeHours = 0 }) {
  settings = settings || (await getSettings(runner));
  const today = todayIST();
  const result = { date, area: null, closed: false, reason: null, asap: { available: false, reason: null }, slots: [] };

  const area = await findAreaByPincode(runner, pincode);
  if (!area) {
    result.reason = "Sorry, we don't deliver to this pincode yet.";
    return result;
  }
  result.area = publicArea(area);

  if (!isValidDateStr(date)) {
    result.reason = 'Please choose a valid date';
    return result;
  }
  const ahead = daysBetween(today, date);
  if (ahead < 0) {
    result.reason = 'This date has already passed';
    return result;
  }
  if (ahead > settings.ordering.max_days_ahead) {
    result.reason = `You can book up to ${settings.ordering.max_days_ahead} days ahead`;
    return result;
  }

  const closed = await runner.query('SELECT reason FROM delivery_closed_dates WHERE closed_date = $1', [date]);
  if (closed.rows[0]) {
    result.closed = true;
    result.reason = `We are closed on this day${closed.rows[0].reason ? ` (${closed.rows[0].reason})` : ''}`;
    return result;
  }

  const dayCount = (await runner.query('SELECT fn_day_order_count($1) AS n', [date])).rows[0].n;
  if (dayCount >= settings.ordering.max_orders_per_day) {
    result.reason = 'We are fully booked for this date. Please choose another day.';
    return result;
  }

  const now = new Date();
  const earliest = new Date(now.getTime() + leadTimeHours * 3600 * 1000);

  // ---- As soon as possible (today only) ----
  if (date !== today) {
    result.asap = { available: false, reason: 'Express delivery is only for today' };
  } else if (!settings.ordering.asap_enabled || !area.asap_enabled) {
    result.asap = { available: false, reason: 'Express delivery is not available in your area' };
  } else if (leadTimeHours > 0) {
    result.asap = { available: false, reason: `Some items need ${leadTimeHours} hours notice` };
  } else {
    const open = istDateTime(date, settings.hours.open_time);
    const close = istDateTime(date, settings.hours.close_time);
    const eta = new Date(now.getTime() + area.asap_eta_minutes * 60000);
    const asapCount = (await runner.query(`SELECT fn_day_order_count($1, 'asap') AS n`, [date])).rows[0].n;
    if (now < open) {
      result.asap = { available: false, reason: `Express delivery starts at ${formatTime12(settings.hours.open_time)}` };
    } else if (eta > close) {
      result.asap = { available: false, reason: 'Too late for express delivery today' };
    } else if (asapCount >= settings.ordering.asap_daily_capacity) {
      result.asap = { available: false, reason: 'Express delivery is fully booked today' };
    } else {
      result.asap = { available: true, eta_minutes: area.asap_eta_minutes, eta_at: eta.toISOString(), fee: area.asap_fee, reason: null };
    }
  }

  // ---- Time slots ----
  const { rows: slots } = await runner.query(
    `SELECT s.*, fn_slot_booked_count(s.id, $2::date) AS booked
       FROM delivery_slots s
      WHERE s.is_active AND (s.area_ids IS NULL OR $1 = ANY(s.area_ids))
      ORDER BY s.sort_order, s.start_time`,
    [area.id, date],
  );
  result.slots = slots.map((s) => {
    const start = istDateTime(date, s.start_time);
    const end = istDateTime(date, s.end_time);
    const cutoffAt = new Date(start.getTime() - s.cutoff_minutes * 60000);
    const remaining = Math.max(0, s.capacity - s.booked);
    let reason = null;
    if (now > cutoffAt) reason = 'Booking closed';
    else if (start < earliest) reason = `Needs ${leadTimeHours}h notice`;
    else if (remaining <= 0) reason = 'Full';
    return {
      id: s.id,
      label: s.label,
      start_time: s.start_time.slice(0, 5),
      end_time: s.end_time.slice(0, 5),
      window_start: start.toISOString(),
      window_end: end.toISOString(),
      available: !reason,
      remaining: reason ? 0 : remaining,
      reason,
    };
  });

  if (!result.asap.available && !result.slots.some((s) => s.available)) {
    result.reason = result.reason || 'No delivery times left for this date. Please choose another day.';
  }
  return result;
}

/** Delivery fee for a subtotal (paise) — base fee waived above the free-delivery threshold. */
export function deliveryFeePaise(area, subtotalPaise, isAsap, toPaise) {
  let fee = toPaise(area.delivery_fee);
  if (area.free_delivery_above !== null && subtotalPaise >= toPaise(area.free_delivery_above)) fee = 0;
  if (isAsap) fee += toPaise(area.asap_fee);
  return fee;
}
