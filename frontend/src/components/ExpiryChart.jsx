import { useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtDate, monthLabel } from '../services/format.js';
import { useSize } from './ui.jsx';

const M = { top: 24, right: 6, bottom: 40, left: 26 };
const NEAR_MONTHS = 3;

function roundedColumn(x, y, w, h, r) {
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

/** Documents expiring per month for the next 12 months. One measure, one axis. */
export default function ExpiryChart({ data }) {
  const [ref, { width, height }] = useSize();
  const H = Math.max(height, 200);
  const [active, setActive] = useState(null);

  const max = Math.max(...data.map((d) => d.count), 0);
  const step = max <= 4 ? 1 : Math.ceil(max / 4);
  const top = Math.max(step * Math.ceil(max / step), step * 2);
  const ticks = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);

  const innerW = Math.max(0, width - M.left - M.right);
  const innerH = H - M.top - M.bottom;
  const band = innerW / data.length;
  const barW = Math.max(6, Math.min(24, band * 0.56));
  const y = (v) => M.top + innerH - (v / top) * innerH;

  const tip = active !== null ? data[active] : null;
  // Tooltip sits beside the hovered column so it never covers the bar or leaves the card.
  const tipW = 248;
  const colRight = M.left + band * (active ?? 0) + band;
  const tipLeft = colRight + 6 + tipW <= width ? colRight + 6 : Math.max(0, colRight - band - 6 - tipW);

  return (
    <div className="chart" onMouseLeave={() => setActive(null)}>
      <div className="plot" ref={ref}>
      {width > 0 && (
        <svg role="img" aria-label="Documents expiring in each of the next 12 months">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--bt-200)' : 'var(--line-soft)'} strokeWidth="1" />
              <text x={M.left - 8} y={y(t) + 4} textAnchor="end" className="num">
                {t}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = M.left + band * i + band / 2;
            const label = monthLabel(d.month);
            const near = i < NEAR_MONTHS;
            const showValue = d.count > 0 && (near || d.count === max);
            const names = d.documents.map((x) => x.title).join(', ');
            return (
              <g
                key={d.month}
                className={`col${active === i ? ' on' : ''}`}
                tabIndex={0}
                role="img"
                aria-label={`${label.long}: ${d.count} document${d.count === 1 ? '' : 's'} expiring${names ? ` — ${names}` : ''}`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              >
                <rect className="hit" x={cx - band / 2 + 1} y={M.top - 16} width={Math.max(0, band - 2)} height={innerH + 16} rx="8" />
                {d.count > 0 && <path d={roundedColumn(cx - barW / 2, y(d.count), barW, innerH - (y(d.count) - M.top), 4)} fill={near ? 'var(--bt-700)' : 'var(--bt-300)'} />}
                {showValue && (
                  <text className="val" x={cx} y={y(d.count) - 7} textAnchor="middle">
                    {d.count}
                  </text>
                )}
                {(band >= 34 || i % 2 === 0) && (
                  <text x={cx} y={H - M.bottom + 17} textAnchor="middle">
                    {label.short}
                  </text>
                )}
                {(i === 0 || label.short === 'Jan') && (
                  <text className="yr" x={cx} y={H - M.bottom + 31} textAnchor="middle">
                    {label.year}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {tip && (
        <div className="tooltip" style={{ left: tipLeft, top: M.top - 8 }} role="status">
          <h4>
            {monthLabel(tip.month).long} · {tip.count} expiring
          </h4>
          {tip.count === 0 ? (
            <span className="muted">Nothing expires this month.</span>
          ) : (
            <ul>
              {tip.documents.slice(0, 5).map((doc) => (
                <li key={doc.id}>
                  <span>{doc.title}</span>
                  <span>{fmtDate(doc.expiryDate).slice(0, -5)}</span>
                </li>
              ))}
              {tip.documents.length > 5 && <li className="muted">+{tip.documents.length - 5} more</li>}
            </ul>
          )}
        </div>
      )}
      </div>
      <div className="legend">
        <span>
          <i className="swatch" style={{ background: 'var(--bt-700)' }} /> Due within 3 months
        </span>
        <span>
          <i className="swatch" style={{ background: 'var(--bt-300)' }} /> Later
        </span>
      </div>
    </div>
  );
}

export function ExpiryTable({ data }) {
  return (
    <div className="table-wrap">
      <table className="table compact">
        <thead>
          <tr>
            <th>Month</th>
            <th className="r">Expiring</th>
            <th>Documents</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.month}>
              <td className="nowrap">{monthLabel(d.month).long}</td>
              <td className="r num">{d.count}</td>
              <td>
                {d.documents.length === 0
                  ? '—'
                  : d.documents.map((doc, i) => (
                      <span key={doc.id}>
                        {i > 0 && ', '}
                        <Link to={`/documents/${doc.id}`}>{doc.title}</Link>
                      </span>
                    ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
