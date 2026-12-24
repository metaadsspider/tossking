import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDB, fmtCoins, fmtDateTime, fetchStats, isMatchOpen, tossMs } from '../store/db';
import { Icon, StatCard, EmptyState, SectionTitle } from '../components/ui';
import TeamLogo from '../components/TeamLogo';
import { BetBadge } from '../user/Play';
import WeekChart from './WeekChart';

export default function Dashboard() {
  const db = useDB();
  const [stats, setStats] = useState(null);
  const [failed, setFailed] = useState(false);

  // `db` is replaced on every refresh, so the figures stay in step with the rest of the page
  useEffect(() => {
    let alive = true;
    fetchStats()
      .then((s) => { if (alive) { setStats(s); setFailed(false); } })
      .catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [db]);

  const players = db.users.filter((u) => u.role === 'user');
  const wallets = players.reduce((s, u) => s + u.balance, 0);
  const upcoming = db.matches.filter((m) => m.status === 'upcoming');
  const toSettle = upcoming.filter((m) => !isMatchOpen(m)).length;
  const next = upcoming
    .filter(isMatchOpen)
    .sort((a, b) => (tossMs(a.tossTime) || Infinity) - (tossMs(b.tossTime) || Infinity) || 0)
    .slice(0, 4);
  const staked = (id) => db.bets.filter((b) => b.matchId === id && b.status === 'pending').reduce((t, b) => t + b.amount, 0);

  const todo = [
    { n: db.deposits.filter((d) => d.status === 'pending').length, one: 'deposit to check', text: 'deposits to check', to: '/admin/deposits' },
    { n: db.withdrawals.filter((w) => w.status === 'pending').length, one: 'withdrawal to pay', text: 'withdrawals to pay', to: '/admin/withdrawals' },
    { n: toSettle, one: 'match needs a result', text: 'matches need a result', to: '/admin/matches' },
  ].filter((t) => t.n > 0);

  const today = stats?.days[6];
  const show = (v, sign) => (stats ? `${sign && v > 0 ? '+' : ''}${fmtCoins(v)}` : '…');
  const recentBets = db.bets.slice(0, 6);
  const recentAdj = db.adjustments.slice(0, 5);

  return (
    <div>
      <div className="page-h">
        <h2>Dashboard</h2>
        <div className="flex">
          <Link to="/admin/users" className="btn btn-ghost btn-sm"><Icon name="plus" size={14} /> New player</Link>
          <Link to="/admin/matches" className="btn btn-gold btn-sm"><Icon name="flag" size={14} /> Add match</Link>
        </div>
      </div>

      {failed && (
        <div className="note-box red mb12"><Icon name="alert" size={15} /><span>Could not load today's figures. They will retry by themselves.</span></div>
      )}

      <div className="stats">
        <StatCard icon="trophy" label="Profit today" value={show(today?.profit, true)} tone={today?.profit < 0 ? 'stat-red' : 'stat-green'} />
        <StatCard icon="coin" label="Coins bet today" value={show(today?.staked)} sub={today ? `${today.bets} bet${today.bets === 1 ? '' : 's'}` : ''} />
        <StatCard icon="user" label="Players who bet today" value={show(today?.players)} sub={`of ${players.length}`} tone="stat-blue" />
        <StatCard icon="wallet" label="Coins in player wallets" value={fmtCoins(wallets)} />
      </div>

      <div className="dash-grid">
        {stats ? <WeekChart days={stats.days} /> : <div className="card center-note">{failed ? 'No figures yet' : <span className="spinner" />}</div>}
        <div>
          <div className="card">
            <div className="card-t">Needs your action</div>
            {todo.length === 0 ? (
              <div className="text-muted2">All done. Nothing is waiting.</div>
            ) : (
              todo.map((t) => (
                <Link className="todo" to={t.to} key={t.to}><b>{t.n}</b><span>{t.n === 1 ? t.one : t.text}</span><Icon name="chevronRight" size={15} /></Link>
              ))
            )}
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-t">Next tosses</div>
            {next.length === 0 ? (
              <div className="text-muted2">No matches open. <Link to="/admin/matches">Add one</Link></div>
            ) : (
              next.map((m) => (
                <div className="next-match" key={m.id}>
                  <span className="team-pair"><TeamLogo name={m.teamA} size={30} /><TeamLogo name={m.teamB} size={30} /></span>
                  <div className="row-main">
                    <div className="row-title">{m.teamA} vs {m.teamB}</div>
                    <div className="row-sub">{m.tossTime ? fmtDateTime(m.tossTime) : 'No toss time'}</div>
                  </div>
                  <div className="row-side"><div className="row-amt">{fmtCoins(staked(m.id))}</div><div className="row-sub">coins bet</div></div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {stats && (
        <div className="dash-totals">
          <span>All time:</span>
          <span>Profit <b>{show(stats.totals.profit, true)}</b></span>
          <span>Settled bets <b>{show(stats.totals.bets)}</b></span>
          <span>Deposited <b>{show(stats.totals.deposits)}</b></span>
          <span>Paid out <b>{show(stats.totals.withdrawals)}</b></span>
        </div>
      )}

      <SectionTitle icon="dice" right={<Link to="/admin/bets">View all</Link>}>Latest bets</SectionTitle>
      {recentBets.length === 0 ? (
        <EmptyState icon="dice" title="No bets yet" />
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Player</th><th>Game</th><th>Pick / Result</th><th>Stake</th><th>Payout</th><th>Time</th></tr></thead>
            <tbody>
              {recentBets.map((b) => (
                <tr key={b.id}>
                  <td>@{b.username}</td>
                  <td>{b.gameName}</td>
                  <td>{b.choiceLabel} → {b.resultLabel || '—'} <BetBadge bet={b} /></td>
                  <td className="num">{fmtCoins(b.amount)}</td>
                  <td className={`num ${b.win ? 'text-win' : ''}`}>{b.win ? `+${fmtCoins(b.payout)}` : '—'}</td>
                  <td className="tbl-sub">{fmtDateTime(b.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {recentAdj.length > 0 && (
        <>
          <SectionTitle icon="sliders">Coins you added or removed</SectionTitle>
          <div className="rows">
            {recentAdj.map((a) => (
              <div className="row-card" key={a.id}>
                <div className="row-main">
                  <div className="row-title">@{a.username}</div>
                  <div className="row-sub">{a.note} · {fmtDateTime(a.createdAt)} · balance {fmtCoins(a.balanceAfter)}</div>
                </div>
                <span className={`row-amt ${a.delta > 0 ? 'text-win' : 'text-lose'}`}>{a.delta > 0 ? '+' : ''}{fmtCoins(a.delta)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
