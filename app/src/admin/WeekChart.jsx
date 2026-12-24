import React, { useState } from 'react';
import { fmtCoins } from '../store/db';

const METRICS = [
  { id: 'profit', label: 'Profit', total: 'profit in 7 days' },
  { id: 'staked', label: 'Bets', total: 'coins bet in 7 days' },
  { id: 'deposits', label: 'Deposits', total: 'coins deposited in 7 days' },
  { id: 'withdrawals', label: 'Withdrawals', total: 'coins paid out in 7 days' },
];

const dayName = (d, opts) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', ...opts });
const signed = (id, n) => (id === 'profit' && n > 0 ? '+' : '') + fmtCoins(n);

/* One measure at a time; bars grow from zero, losses hang below the line. */
export default function WeekChart({ days }) {
  const [id, setId] = useState('profit');
  const metric = METRICS.find((m) => m.id === id);
  const values = days.map((d) => d[id]);
  const top = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const span = top - low || 1;
  const zero = values.some(Boolean) ? (top / span) * 100 : 100;

  return (
    <div className="card">
      <div className="chart-head">
        <div className="card-t">Last 7 days</div>
        <div className="chip-row" role="group" aria-label="Choose a figure">
          {METRICS.map((m) => (
            <button key={m.id} type="button" className={`chip ${m.id === id ? 'active' : ''}`} aria-pressed={m.id === id} onClick={() => setId(m.id)}>{m.label}</button>
          ))}
        </div>
      </div>
      <div className="chart-sum"><b>{signed(id, values.reduce((t, v) => t + v, 0))}</b>{metric.total}</div>

      <div className="bars">
        {days.map((d) => {
          const v = d[id];
          const h = (Math.abs(v) / span) * 100;
          return (
            <button type="button" className="bar-col" key={d.day} aria-label={`${dayName(d.day, { day: 'numeric', month: 'short' })}: ${signed(id, v)} coins`}>
              {v !== 0 && <span className={`bar ${v < 0 ? 'neg' : ''}`} style={{ top: `${v < 0 ? zero : zero - h}%`, height: `max(3px, ${h}%)` }} />}
              <span className="bar-tip"><b>{signed(id, v)}</b>{dayName(d.day, { weekday: 'short', day: 'numeric', month: 'short' })} · {d.bets} bet{d.bets === 1 ? '' : 's'}</span>
            </button>
          );
        })}
        <span className="bar-zero" style={{ top: `${zero}%` }} />
      </div>
      <div className="bar-days" aria-hidden="true">
        {days.map((d, i) => <span key={d.day}>{i === 6 ? 'Today' : dayName(d.day, { weekday: 'short' })}</span>)}
      </div>

      <details className="chart-table">
        <summary>Show as table</summary>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Day</th><th>Bets</th>{METRICS.map((m) => <th key={m.id}>{m.id === 'staked' ? 'Coins bet' : m.label}</th>)}</tr></thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day}>
                  <td>{dayName(d.day, { day: 'numeric', month: 'short' })}</td>
                  <td className="num">{d.bets}</td>
                  {METRICS.map((m) => <td className="num" key={m.id}>{signed(m.id, d[m.id])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
