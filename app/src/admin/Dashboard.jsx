import React from 'react';
import { Link } from 'react-router-dom';
import { useDB, fmtCoins, fmtDateTime } from '../store/db';
import { Icon, StatCard, EmptyState, StatusBadge, SectionTitle } from '../components/ui';
import { BetBadge } from '../user/Play';

export default function Dashboard() {
  const db = useDB();

  const players = db.users.filter((u) => u.role === 'user');
  const coinsInWallets = players.reduce((s, u) => s + u.balance, 0);
  const pendDep = db.deposits.filter((d) => d.status === 'pending');
  const pendWd = db.withdrawals.filter((w) => w.status === 'pending');
  const totalDepositCoins = db.deposits.filter((d) => d.status === 'approved').reduce((s, d) => s + d.coinsAdded, 0);
  const totalWithdrawn = db.withdrawals.filter((w) => w.status === 'approved').reduce((s, w) => s + w.amount, 0);
  // house P/L only counts settled bets (pending stakes are not profit yet; refunds are not losses)
  const settledBets = db.bets.filter((b) => b.status === 'won' || b.status === 'lost');
  const totalStakes = settledBets.reduce((s, b) => s + b.amount, 0);
  const totalPaid = settledBets.reduce((s, b) => s + b.payout, 0);
  const houseProfit = totalStakes - totalPaid;
  const recentBets = db.bets.slice(0, 6);
  const recentAdj = db.adjustments.slice(0, 5);

  return (
    <div>
      <div className="page-h">
        <div>
          <h2>Owner Dashboard</h2>
          <div className="sub">Everything happening across the platform, live.</div>
        </div>
        <Link to="/admin/users" className="btn btn-gold btn-sm">
          <Icon name="plus" size={14} /> Create player account
        </Link>
      </div>

      <div className="stats">
        <StatCard icon="users" label="Players" value={players.length} />
        <StatCard icon="coin" label="Coins in wallets" value={fmtCoins(coinsInWallets)} tone="stat-green" />
        <StatCard icon="deposit" label="Pending deposits" value={pendDep.length} sub="awaiting approval" tone="stat-blue" />
        <StatCard icon="withdraw" label="Pending withdrawals" value={pendWd.length} sub="awaiting payout" tone="stat-red" />
        <StatCard icon="rupee" label="Coins credited (deposits)" value={fmtCoins(totalDepositCoins)} />
        <StatCard icon="bank" label="Coins withdrawn (paid)" value={fmtCoins(totalWithdrawn)} />
        <StatCard icon="dice" label="Total bets" value={fmtCoins(db.bets.length)} />
        <StatCard
          icon="trophy"
          label="House P/L (bets)"
          value={`${houseProfit >= 0 ? '+' : ''}${fmtCoins(houseProfit)}`}
          tone={houseProfit >= 0 ? 'stat-green' : 'stat-red'}
          sub={`staked ${fmtCoins(totalStakes)} · paid ${fmtCoins(totalPaid)}`}
        />
      </div>

      {(pendDep.length > 0 || pendWd.length > 0) && (
        <div className="note-box gold mt16">
          <Icon name="clock" size={16} />
          <span style={{ flex: 1 }}>
            <b>{pendDep.length}</b> deposit request(s) and <b>{pendWd.length}</b> withdrawal request(s) are waiting for you.
          </span>
          <span className="flex" style={{ gap: 8 }}>
            {pendDep.length > 0 && (
              <Link to="/admin/deposits" className="btn btn-gold btn-xs">
                Deposits <Icon name="chevronRight" size={11} />
              </Link>
            )}
            {pendWd.length > 0 && (
              <Link to="/admin/withdrawals" className="btn btn-ghost btn-xs">
                Withdrawals <Icon name="chevronRight" size={11} />
              </Link>
            )}
          </span>
        </div>
      )}

      <SectionTitle icon="dice" right={<Link to="/admin/bets">view all</Link>}>Latest bets</SectionTitle>
      {recentBets.length === 0 ? (
        <EmptyState icon="dice" title="No bets placed yet" sub="Bets from all players will appear here with automatic 95% payout calculation." />
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Player</th>
                <th>Game</th>
                <th>Pick / Result</th>
                <th>Stake</th>
                <th>Payout</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {recentBets.map((b) => (
                <tr key={b.id}>
                  <td>@{b.username}</td>
                  <td>{b.gameName}</td>
                  <td>
                    {b.choiceLabel} → {b.resultLabel || '—'} <BetBadge bet={b} />
                  </td>
                  <td className="num">{fmtCoins(b.amount)}</td>
                  <td className={`num ${b.win ? 'text-win' : 'text-lose'}`}>{b.win ? `+${fmtCoins(b.payout)}` : '—'}</td>
                  <td className="tbl-sub">{fmtDateTime(b.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {recentAdj.length > 0 && (
        <>
          <SectionTitle icon="sliders">Recent manual adjustments</SectionTitle>
          <div className="rows">
            {recentAdj.map((a) => (
              <div className="row-card" key={a.id}>
                <span className="term-ic">
                  <Icon name={a.delta > 0 ? 'plus' : 'minus'} size={16} />
                </span>
                <div className="row-main">
                  <div className="row-title">
                    @{a.username}
                    <StatusBadge status="active" />
                  </div>
                  <div className="row-sub">
                    {a.note} · {fmtDateTime(a.createdAt)} · balance now {fmtCoins(a.balanceAfter)}
                  </div>
                </div>
                <div className="row-side">
                  <span className={`row-amt ${a.delta > 0 ? 'text-win' : 'text-lose'}`}>
                    {a.delta > 0 ? '+' : ''}
                    {fmtCoins(a.delta)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
