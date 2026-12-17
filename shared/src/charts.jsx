import { useMemo, useRef, useState } from 'react';
import { compact, fmtDay, money } from './format.js';

// Chart rules (shared by every report): one axis, thin columns (≤24px) with 4px rounded tops anchored to the baseline,
// hairline recessive grid, hover tooltip on every mark, a single series needs no legend, text never wears the series colour.

// Whole-number axis steps (1, 2, 5, 10, 20, 25, 50 …) so labels never round to repeats like "1, 1, 1, 0, 0"
function niceStep(v) {
  if (v <= 1) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 && p >= 10 ? 2.5 : f <= 5 ? 5 : 10) * p;
}
function axis(maxValue) {
  const step = niceStep(maxValue / 4);
  const max = Math.max(step, Math.ceil(maxValue / step) * step);
  const ticks = [];
  for (let t = 0; t <= max + step / 2; t += step) ticks.push(t);
  return { max, ticks };
}

/**
 * Column chart over days. data: [{ day, value }] · format: value → text · color: CSS colour (default series-1)
 * The table view of the same numbers is the report table beneath each chart.
 */
export function ColumnChart({ data, format = (v) => String(v), color = 'var(--series-1)', height = 220, label = 'Value' }) {
  const wrap = useRef(null);
  const [tip, setTip] = useState(null);
  const W = 720, H = height, padL = 46, padR = 8, padT = 12, padB = 28;
  const top = Math.max(0, ...data.map((d) => Number(d.value) || 0));
  const empty = top === 0;
  // nothing yet: a single zero baseline and a plain note, not a made-up scale
  const { max, ticks } = useMemo(() => (empty ? { max: 1, ticks: [0] } : axis(top)), [top, empty]);
  const band = (W - padL - padR) / Math.max(data.length, 1);
  const bw = Math.min(24, band * 0.62);
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const every = Math.ceil(data.length / 10);

  return (
    <div className="chart" ref={wrap} onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} by day`}>
        <g className="axis">
          {ticks.map((t) => (
            <g key={t}>
              <line className="gridline" x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end">{compact(t)}</text>
            </g>
          ))}
          {data.map((d, i) => (i % every === 0 || i === data.length - 1) && (
            <text key={d.day} x={padL + band * i + band / 2} y={H - 8} textAnchor="middle">{fmtDay(d.day)}</text>
          ))}
        </g>
        {empty && <text className="chart-empty" x={(padL + W - padR) / 2} y={(padT + H - padB) / 2} textAnchor="middle">No {label.toLowerCase()} yet in these days</text>}
        {data.map((d, i) => {
          const v = Number(d.value) || 0;
          const x = padL + band * i + (band - bw) / 2;
          const top = y(v), base = y(0), h = Math.max(0, base - top);
          const r = Math.min(4, h, bw / 2);
          const path = h <= 0 ? '' : `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${base} Z`;
          return (
            <g key={d.day}>
              <rect className="hit" x={padL + band * i} y={padT} width={band} height={H - padT - padB} fill="transparent"
                onMouseEnter={() => setTip({ i, x: ((padL + band * i + band / 2) / W) * 100, y: (Math.min(top, base - 2) / H) * 100 })}
                onFocus={() => setTip({ i, x: ((padL + band * i + band / 2) / W) * 100, y: (top / H) * 100 })} tabIndex={0} />
              {path && <path className={`bar ${tip && tip.i !== i ? 'dim' : ''}`} d={path} fill={color} pointerEvents="none" />}
            </g>
          );
        })}
      </svg>
      {tip && (
        <div className="chart-tip" style={{ left: `${tip.x}%`, top: `${tip.y}%` }}>
          <div className="muted tiny">{fmtDay(data[tip.i].day)}</div>
          <b>{format(Number(data[tip.i].value) || 0)}</b> <span className="muted small">{label.toLowerCase()}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Where each rupee of delivered sales went: shop / delivery partner / franchise / head office.
 * Stacked bar with 2px surface gaps + legend with values (legend doubles as the table view).
 */
export function MoneySplit({ parts }) {
  const total = parts.reduce((s, p) => s + Math.max(0, Number(p.value) || 0), 0);
  const [hover, setHover] = useState(null);
  return (
    <div className="stack" style={{ gap: '.7rem' }}>
      <div className="split-bar" role="img" aria-label="Split of delivered sales">
        {parts.map((p, i) => {
          const v = Math.max(0, Number(p.value) || 0);
          if (!v) return null;
          return <div key={p.label} title={`${p.label}: ${money(v)}`} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            style={{ flex: v, background: `var(--series-${i + 1})`, opacity: hover == null || hover === i ? 1 : 0.5, borderRadius: i === 0 ? '6px 0 0 6px' : i === parts.length - 1 ? '0 6px 6px 0' : 0 }} />;
        })}
        {!total && <div style={{ flex: 1, background: 'var(--fill)' }} />}
      </div>
      <div className="grid-2" style={{ gap: '.5rem 1rem' }}>
        {parts.map((p, i) => (
          <div key={p.label} className="row between small" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <span><span className="key" style={{ display: 'inline-block', width: 11, height: 11, borderRadius: 3, background: `var(--series-${i + 1})`, marginRight: 6, verticalAlign: -1 }} />{p.label}</span>
            <span className="strong num">{money(p.value, { exact: true })} <span className="muted">{total ? `${Math.round((Number(p.value) / total) * 100)}%` : ''}</span></span>
          </div>
        ))}
      </div>
    </div>
  );
}
