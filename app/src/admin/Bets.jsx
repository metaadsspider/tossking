import React, { useMemo, useState } from 'react';
import { useDB, fmtCoins, fmtDateTime } from '../store/db';
import { Icon, EmptyState } from '../components/ui';
import { BetBadge } from '../user/Play';
import { downloadCSV } from '../store/csv';

const CSV = [
  ['ID', (r) => r.id],
  ['Time', (r) => r.createdAt],
  ['Player', (r) => r.username],
  ['Game', (r) => r.gameName],
  ['Pick', (r) => r.choiceLabel],
  ['Result', (r) => r.resultLabel],
  ['Stake', (r) => r.amount],
  ['Payout', (r) => r.payout],
  ['Status', (r) => r.status],
];

export default function Bets() {
  const db = useDB();
  const [outcome, setOutcome] = useState('all');
  const [game, setGame] = useState('all');
  const [q, setQ] = useState('');

  const filtered = useMemo(
    () =>
      db.bets.filter((b) => {
        if (outcome !== 'all') {
          if (outcome === 'pending' && b.status !== 'pending') return false;
          if (outcome === 'wins' && b.status !== 'won') return false;
          if (outcome === 'losses' && b.status !== 'lost') return false;
        }
        if (game !== 'all' && b.game !== game) return false;
        if (q && !b.username.toLowerCase().includes(q.toLowerCase())) return false;
        return true;
      }),
    [db, outcome, game, q]
  );

  const totals = filtered.reduce(
    (a, b) => {
      a.pending += b.status === 'pending' ? 1 : 0;
      if (b.status !== 'won' && b.status !== 'lost') return a; // margin = settled bets only
      a.staked += b.amount;
      a.paid += b.payout;
      a.wins += b.win ? 1 : 0;
      return a;
    },
    { staked: 0, paid: 0, wins: 0, pending: 0 }
  );

  return (
    <div>
      <div className="page-h">
        <div>
          <h2>All Bets</h2>
          <div className="sub">Every bet is settled automatically — wins pay at the platform payout rate, losses deduct the stake.</div>
        </div>
        <button className="btn btn-ghost btn-sm" disabled={!filtered.length} onClick={() => downloadCSV('bets', CSV, filtered)}>
          <Icon name="deposit" size={14} /> Export CSV
        </button>
      </div>

      <div className="stats" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
        <div className="stat">
          <div className="stat-v">{filtered.length}</div>
          <div className="stat-l">Bets shown</div>
        </div>
        <div className="stat stat-blue">
          <div className="stat-v">{fmtCoins(totals.staked)}</div>
          <div className="stat-l">Settled stakes</div>
        </div>
        <div className="stat stat-green">
          <div className="stat-v">{fmtCoins(totals.paid)}</div>
          <div className="stat-l">Total paid out</div>
        </div>
        <div className="stat stat-red">
          <div className="stat-v">{fmtCoins(totals.staked - totals.paid)}</div>
          <div className="stat-l">House margin</div>
        </div>
      </div>

      <div className="flex mt16 mb12" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="tabs" style={{ flex: 1, minWidth: 220 }}>
          {[
            ['all', 'All'],
            ['wins', 'Wins'],
            ['losses', 'Losses'],
            ['pending', 'Pending'],
          ].map(([k, label]) => (
            <button key={k} className={`tab ${outcome === k ? 'active' : ''}`} onClick={() => setOutcome(k)}>
              {label}
            </button>
          ))}
        </div>
        <div className="tabs" style={{ flex: 1, minWidth: 200 }}>
          {[
            ['all', 'All games'],
            ['toss', 'Coin Toss'],
            ['dice', 'Lucky Dice'],
            ['match', 'Match Toss'],
          ].map(([k, label]) => (
            <button key={k} className={`tab ${game === k ? 'active' : ''}`} onClick={() => setGame(k)}>
              {label}
            </button>
          ))}
        </div>
        <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
          <input className="input" placeholder="Search player…" value={q} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 38 }} />
          <div style={{ position: 'absolute', left: 12, top: 12, color: 'var(--muted)' }}>
            <Icon name="search" size={15} />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon="list" title="No bets match" sub="Change the filters, or wait for players to start tossing." />
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>#</th>
                <th>Player</th>
                <th>Game</th>
                <th>Pick</th>
                <th>Result</th>
                <th>Outcome</th>
                <th>Stake</th>
                <th>Payout</th>
                <th>After</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 100).map((b, i) => (
                <tr key={b.id}>
                  <td className="tbl-sub">{filtered.length - i}</td>
                  <td style={{ fontWeight: 600 }}>@{b.username}</td>
                  <td>{b.gameName}</td>
                  <td>{b.choiceLabel}</td>
                  <td>{b.resultLabel || '—'}</td>
                  <td><BetBadge bet={b} /></td>
                  <td className="num">{fmtCoins(b.amount)}</td>
                  <td className={`num ${b.win === null ? 'text-muted2' : b.win ? 'text-win' : 'text-lose'}`}>
                    {b.win === null ? '—' : b.win ? `+${fmtCoins(b.payout)}` : '0'}
                  </td>
                  <td className="num tbl-sub">{fmtCoins(b.balanceAfter)}</td>
                  <td className="tbl-sub">{fmtDateTime(b.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {filtered.length > 100 && (
        <div className="center-note">Showing latest 100 of {filtered.length} bets — refine filters to narrow down.</div>
      )}
    </div>
  );
}
