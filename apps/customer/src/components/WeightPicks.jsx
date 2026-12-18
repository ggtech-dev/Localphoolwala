import { gramsOf, qtyLabel, weightPicks, money } from '@phoolwala/shared/format.js';

/** "250 g · 500 g · 1 kg · 2 kg" buttons for items sold by grams, plus "= 1 kg · ₹400" */
export default function WeightPicks({ unitLabel, unitGrams, maxQty, qty, price, onPick, total = true }) {
  const picks = weightPicks(unitLabel, unitGrams, maxQty || 50);
  if (!picks.length) return null;
  return (
    <div className="weight-picks">
      <div className="chips" role="group" aria-label="Quick amount">
        {picks.map((p) => (
          <button key={p.grams} type="button" className={`chip ${qty === p.qty ? 'active' : ''}`} aria-pressed={qty === p.qty} onClick={() => onPick(p.qty)}>{p.label}</button>
        ))}
      </div>
      {total && qty > 0 && gramsOf(unitLabel, unitGrams) && <span className="tiny muted">= {qtyLabel(qty, unitLabel, unitGrams)}{price != null ? ` · ${money(qty * Number(price))}` : ''}</span>}
    </div>
  );
}
