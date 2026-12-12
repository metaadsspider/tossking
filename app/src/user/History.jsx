import React, { useState } from 'react';
import { useDB, fmtCoins, fmtDateTime } from '../store/db';
import { useOutletContext } from 'react-router-dom';
import { Icon, EmptyState, StatusBadge, SectionTitle } from '../components/ui';
import { BetBadge } from './Play';

const gameIcon = (b) => (b.game === 'toss' ? 'coin' : b.game === 'dice' ? 'dice' : 'flag');

export default function History() {
  const { user } = useOutletContext();
  const db = useDB();
  const [tab, setTab] = useState('bets');
  const [filter, setFilter] = useState('all');

  const bets = db.bets.filter((b) => b.userId === user.id);
  const deps = db.deposits.filter((d) => d.userId === user.id);
  const wds = db.withdrawals.filter((w) => w.userId === user.id);

  const pendingCount = bets.filter((b) => b.status === 'pending').length;
  const shown =
    filter === 'all'
      ? bets
      : filter === 'pending'
      ? bets.filter((b) => b.status === 'pending')
      : filter === 'wins'
      ? bets.filter((b) => b.status === 'won')
      : bets.filter((b) => b.status === 'lost');
  // only settled bets count towards net result (pending = still in play, cancelled = refunded)
  const stats = bets.reduce(
    (a, b) => {
      if (b.status !== 'won' && b.status !== 'lost') return a;
      a.staked += b.amount;
      a.returned += b.payout;
      a.wins += b.win ? 1 : 0;
      return a;
    },
    { staked: 0, returned: 0, wins: 0 }
  );

  return (
    <div>
      <div className="tabs">
        <button className={`tab ${tab === 'bets' ? 'active' : ''}`} onClick={() => setTab('bets')}>
          <Icon name="dice" size={14} /> Bets ({bets.length})
        </button>
        <button className={`tab ${tab === 'deposits' ? 'active' : ''}`} onClick={() => setTab('deposits')}>
          <Icon name="deposit" size={14} /> Deposits ({deps.length})
        </button>
        <button className={`tab ${tab === 'withdrawals' ? 'active' : ''}`} onClick={() => setTab('withdrawals')}>
          <Icon name="withdraw" size={14} /> Withdrawals ({wds.length})
        </button>
      </div>

      {tab === 'bets' && (
        <>
          <div className="stats mt16" style={{ gridTemplateColumns: '1fr 1fr 1fr 1fr' }}>
            <div className="stat">
              <div className="stat-v">{bets.length}</div>
              <div className="stat-l">Total bets</div>
            </div>
            <div className="stat stat-green">
              <div className="stat-v">{stats.wins}</div>
              <div className="stat-l">Wins</div>
            </div>
            <div className="stat stat-blue">
              <div className="stat-v">{stats.returned - stats.staked >= 0 ? '+' : ''}{fmtCoins(stats.returned - stats.staked)}</div>
              <div className="stat-l">Net (coins)</div>
            </div>
            <div className="stat stat-gold">
              <div className="stat-v">{pendingCount}</div>
              <div className="stat-l">In play</div>
            </div>
          </div>

          <div className="tabs mt12">
            {[
              ['all', 'All'],
              ['wins', 'Wins'],
              ['losses', 'Losses'],
              ['pending', 'Pending'],
            ].map(([k, label]) => (
              <button key={k} className={`tab ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>
                {label}
              </button>
            ))}
          </div>

          <div className="rows mt12">
            {shown.length === 0 ? (
              <EmptyState icon="history" title="Nothing here yet" sub="Your settled bets will appear here with automatic win/loss calculation." />
            ) : (
              shown.map((b) => (
                <div className="row-card" key={b.id}>
                  <span className={`term-ic ${b.win === null ? '' : b.win ? 'text-win' : 'text-lose'}`}>
                    <Icon name={gameIcon(b)} size={18} />
                  </span>
                  <div className="row-main">
                    <div className="row-title">
                      {b.gameName} · {b.choiceLabel}
                      <BetBadge bet={b} />
                    </div>
                    <div className="row-sub">
                      Result: {b.resultLabel || '—'} · {fmtDateTime(b.createdAt)}
                    </div>
                  </div>
                  <div className="row-side">
                    <div className={`row-amt ${b.win === null ? 'text-muted2' : b.win ? 'text-win' : 'text-lose'}`}>
                      {b.win === null ? '—' : b.win ? `+${fmtCoins(b.payout)}` : `-${fmtCoins(b.amount)}`}
                    </div>
                    <div className="row-sub">after: {fmtCoins(b.balanceAfter)}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {tab === 'deposits' && (
        <div className="rows mt16">
          {deps.length === 0 ? (
            <EmptyState icon="deposit" title="No deposits yet" />
          ) : (
            deps.map((d) => (
              <div className="row-card" key={d.id}>
                <span className="term-ic"><Icon name="deposit" size={18} /></span>
                <div className="row-main">
                  <div className="row-title">
                    ₹{fmtCoins(d.amount)} <StatusBadge status={d.status} />
                  </div>
                  <div className="row-sub">
                    UTR {d.txnRef} · {fmtDateTime(d.createdAt)}
                    {d.note && <> · Owner: {d.note}</>}
                  </div>
                </div>
                <div className="row-side">
                  {d.status === 'approved' ? (
                    <span className="row-amt text-win">+{fmtCoins(d.coinsAdded)} coins</span>
                  ) : (
                    <span className="row-sub">{d.status === 'pending' ? 'verifying' : 'rejected'}</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'withdrawals' && (
        <div className="rows mt16">
          {wds.length === 0 ? (
            <EmptyState icon="withdraw" title="No withdrawals yet" />
          ) : (
            wds.map((w) => (
              <div className="row-card" key={w.id}>
                <span className="term-ic"><Icon name="withdraw" size={18} /></span>
                <div className="row-main">
                  <div className="row-title">
                    {fmtCoins(w.amount)} coins <StatusBadge status={w.status} />
                  </div>
                  <div className="row-sub">
                    {w.method === 'upi' ? `UPI ${w.upiId}` : `${w.bankName || 'Bank'} · ${w.ifsc}`} · {fmtDateTime(w.createdAt)}
                    {w.note && <> · Owner: {w.note}</>}
                  </div>
                </div>
                <div className="row-side">
                  {w.status === 'approved' ? (
                    <span className="row-amt text-win">paid ₹{fmtCoins(w.amount)}</span>
                  ) : w.status === 'pending' ? (
                    <span className="badge badge-warn">held</span>
                  ) : (
                    <span className="row-amt text-lose">refunded</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
