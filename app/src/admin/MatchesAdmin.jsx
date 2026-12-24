import React, { useState } from 'react';
import { useDB, fmtCoins, fmtDateTime, setMatchResult, cancelMatch, changeTossTime, isMatchOpen, teamName, tossMs } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, Modal, EmptyState, SectionTitle, StatCard } from '../components/ui';
import TeamLogo from '../components/TeamLogo';
import TeamLogoEdit from './TeamLogoEdit';
import AddMatch from './AddMatch';

export default function MatchesAdmin() {
  const db = useDB();
  const toast = useToast();

  // settle / cancel
  const [settle, setSettle] = useState(null); // {match, result}
  const [busySettle, setBusySettle] = useState(false);
  const [cancel, setCancel] = useState(null);
  const [busyCancel, setBusyCancel] = useState(false);

  const matches = db.matches;
  // matches needing a result first, then the next toss
  const open = matches
    .filter((m) => m.status === 'upcoming')
    .sort((x, y) => isMatchOpen(x) - isMatchOpen(y) || (tossMs(x.tossTime) || Infinity) - (tossMs(y.tossTime) || Infinity) || 0);
  const waiting = open.filter((m) => !isMatchOpen(m));
  const inPlay = db.bets.filter((b) => b.game === 'match' && b.status === 'pending').reduce((t, b) => t + b.amount, 0);
  const closed = matches.filter((m) => m.status !== 'upcoming');

  const betsOf = (matchId) => db.bets.filter((b) => b.matchId === matchId);

  const doSettle = async () => {
    if (!settle) return;
    setBusySettle(true);
    const res = await setMatchResult(settle.match.id, settle.result);
    setBusySettle(false);
    if (res.error) {
      toast.error(res.error);
      setSettle(null);
      return;
    }
    toast.success(
      `${teamName(settle.match, settle.result)} won the toss — ${res.settled || 0} bet(s) settled, ${res.winners || 0} winner(s) paid${res.refunded ? `, ${res.refunded} old heads/tails bet(s) refunded` : ''}`
    );
    setSettle(null);
  };

  const doCancel = async () => {
    if (!cancel) return;
    setBusyCancel(true);
    const res = await cancelMatch(cancel.id);
    setBusyCancel(false);
    if (res.error) {
      toast.error(res.error);
      setCancel(null);
      return;
    }
    toast.info(`Match cancelled — ${res.refunded || 0} stake(s) refunded to wallets`);
    setCancel(null);
  };

  return (
    <div>
      <div className="page-h">
        <div>
          <h2>Matches</h2>
          <div className="sub">
            Players bet on which team wins the real toss. Record the winner to settle every bet automatically.
          </div>
        </div>
      </div>

      <div className="stats mb12">
        <StatCard icon="flag" label="Open for betting" value={open.length - waiting.length} tone="stat-green" />
        <StatCard icon="clock" label="Waiting for the result" value={waiting.length} tone={waiting.length ? 'stat-red' : ''} />
        <StatCard icon="coin" label="Coins in play" value={fmtCoins(inPlay)} />
      </div>

      <AddMatch />

      {/* open matches */}
      <SectionTitle icon="clock">
        Upcoming matches {open.length > 0 && <span className="badge badge-green" style={{ marginLeft: 8 }}>{open.length}</span>}
      </SectionTitle>
      {open.length === 0 ? (
        <EmptyState icon="flag" title="No open matches" sub="Add a match above. Players bet on which team wins the toss." />
      ) : (
        open.map((m) => <OpenMatch key={m.id} match={m} bets={betsOf(m.id)} payoutRate={db.settings.payoutRate} onSettle={setSettle} onCancel={setCancel} />)
      )}

      {/* settled / cancelled */}
      {closed.length > 0 && (
        <>
          <SectionTitle icon="history">Settled &amp; cancelled</SectionTitle>
          <div className="rows">
            {closed.map((m) => {
              const bets = betsOf(m.id);
              const winners = bets.filter((b) => b.win);
              const paid = winners.reduce((t, b) => t + b.payout, 0);
              const staked = bets.reduce((t, b) => t + b.amount, 0);
              return (
                <div className="row-card" key={m.id}>
                  <span className="team-pair"><TeamLogo name={m.teamA} size={34} /><TeamLogo name={m.teamB} size={34} /></span>
                  <div className="row-main">
                    <div className="row-title">
                      {m.teamA} vs {m.teamB}
                      {m.status === 'finished' ? (
                        <span className="badge badge-blue">Toss: {teamName(m, m.result)}</span>
                      ) : (
                        <span className="badge badge-muted">Cancelled</span>
                      )}
                    </div>
                    <div className="row-sub">
                      {bets.length} bet(s) · staked {fmtCoins(staked)}
                      {m.status === 'finished' ? <> · paid out {fmtCoins(paid)} · house margin {fmtCoins(staked - paid)}</> : <> · refunded {fmtCoins(staked)}</>}
                      {' · '}settled {fmtDateTime(m.settledAt)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* confirm settle */}
      <Modal open={!!settle} onClose={() => setSettle(null)} title="Record the real toss result">
        {settle && (
          <>
            <div className="note-box gold mb12">
              <Icon name="alert" size={15} />
              <span>
                Confirm that <b>{teamName(settle.match, settle.result)}</b> won the real toss
                in <b>{settle.match.teamA} vs {settle.match.teamB}</b>. All pending bets settle instantly: winners get
                stake × {(1 + db.settings.payoutRate / 100).toFixed(2)} ({db.settings.payoutRate}% rate), losers
                lose their stake. This cannot be undone.
              </span>
            </div>
            <div className="modal-foot" style={{ padding: 0 }}>
              <button className="btn btn-ghost" onClick={() => setSettle(null)}>Cancel</button>
              <button className="btn btn-green" onClick={doSettle} disabled={busySettle}>
                {busySettle ? <span className="spinner" /> : <Icon name="check" size={15} />}
                Yes, {teamName(settle.match, settle.result)} won the toss
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* confirm cancel */}
      <Modal open={!!cancel} onClose={() => setCancel(null)} title="Cancel match & refund">
        {cancel && (
          <>
            <div className="note-box red mb12">
              <Icon name="alert" size={15} />
              <span>
                Cancel <b>{cancel.teamA} vs {cancel.teamB}</b>? Every pending stake is refunded to players'
                wallets automatically and the match closes for betting.
              </span>
            </div>
            <div className="modal-foot" style={{ padding: 0 }}>
              <button className="btn btn-ghost" onClick={() => setCancel(null)}>Keep match</button>
              <button className="btn btn-red" onClick={doCancel} disabled={busyCancel}>
                {busyCancel ? <span className="spinner" /> : <Icon name="refresh" size={14} />}
                Cancel match &amp; refund
              </button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

function OpenMatch({ match, bets, payoutRate, onSettle, onCancel }) {
  const toast = useToast();
  const [newTime, setNewTime] = useState('');
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const betting = isMatchOpen(match);

  const change = async (opts, msg) => {
    setBusy(true);
    const res = await changeTossTime(match.id, opts);
    setBusy(false);
    setClosing(false);
    if (res.error) return toast.error(res.error);
    setNewTime('');
    toast.success(msg);
  };

  const pending = bets.filter((b) => b.status === 'pending');
  const staked = pending.reduce((t, b) => t + b.amount, 0);
  const legacy = pending.filter((b) => b.choice !== 'a' && b.choice !== 'b');
  const mult = 1 + payoutRate / 100;
  const side = (s) => {
    const list = pending.filter((b) => b.choice === s);
    return {
      count: list.length,
      staked: list.reduce((t, b) => t + b.amount, 0),
      payout: list.reduce((t, b) => t + Math.round(b.amount * mult), 0),
    };
  };
  const teamStaked = staked - legacy.reduce((t, b) => t + b.amount, 0);

  return (
    <div className="card match-card">
      <div className="match-top">
        <span><Icon name="clock" size={13} /> Toss: {match.tossTime ? fmtDateTime(match.tossTime) : 'time to be confirmed'}</span>
        <span className={`badge ${betting ? 'badge-green' : 'badge-warn'}`}>{betting ? 'Betting open' : 'Betting closed, record the winner'}</span>
      </div>

      <div className="team-row">
        {['a', 'b'].map((s, i) => {
          const t = side(s);
          return (
            <React.Fragment key={s}>
              {i === 1 && <span className="match-vs">VS</span>}
              <div className="team-pick">
                <TeamLogo name={teamName(match, s)} size={64} />
                <span className="team-name">{teamName(match, s)}</span>
                <span className="team-total">{fmtCoins(t.staked)}</span>
                <span className="team-stake none">{t.count} bet{t.count === 1 ? '' : 's'} · pays {fmtCoins(t.payout)} if they win</span>
                <TeamLogoEdit name={teamName(match, s)} />
              </div>
            </React.Fragment>
          );
        })}
      </div>
      {teamStaked > 0 && (
        <div className="split-bar" role="img" aria-label={`${match.teamA} ${Math.round((side('a').staked / teamStaked) * 100)}% of coins`}>
          <span style={{ width: `${(side('a').staked / teamStaked) * 100}%` }} />
        </div>
      )}
      {match.note && <div className="match-note">{match.note}</div>}
      {legacy.length > 0 && (
        <div className="note-box gold">
          <Icon name="info" size={15} />
          <span>{legacy.length} older heads/tails bet(s) worth {fmtCoins(staked - teamStaked)} coins will be refunded when you record the winner.</span>
        </div>
      )}

      {betting && (
        <div className="toss-time-row">
          <input className="input" type="datetime-local" aria-label="New toss time" value={newTime} onChange={(e) => setNewTime(e.target.value)} />
          <button className="btn btn-ghost btn-sm" disabled={busy || !newTime} onClick={() => change({ tossTime: newTime }, 'Toss time updated')}>
            Move toss time
          </button>
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setClosing(true)}>
            <Icon name="lock" size={13} /> Close betting now
          </button>
        </div>
      )}
      <Modal open={closing} onClose={() => setClosing(false)} title="Close betting now?">
        <p className="logo-help">
          No one can bet on {match.teamA} vs {match.teamB} after this, and it cannot be reopened. Bets already placed stay in play.
        </p>
        <div className="modal-foot" style={{ padding: '0 0 14px' }}>
          <button className="btn btn-ghost" onClick={() => setClosing(false)}>Keep open</button>
          <button className="btn btn-gold" disabled={busy} onClick={() => change({ close: true }, 'Betting closed')}>Close betting</button>
        </div>
      </Modal>

      <div className="row-actions" style={{ padding: '14px 16px 16px' }}>
        <button className="btn btn-gold btn-sm" onClick={() => onSettle({ match, result: 'a' })}>
          <Icon name="check" size={14} /> {teamName(match, 'a')} won the toss
        </button>
        <button className="btn btn-gold btn-sm" onClick={() => onSettle({ match, result: 'b' })}>
          <Icon name="check" size={14} /> {teamName(match, 'b')} won the toss
        </button>
        <button className="btn btn-ghost btn-sm" style={{ color: 'var(--red)' }} onClick={() => onCancel(match)}>
          <Icon name="x" size={13} /> Cancel &amp; refund
        </button>
      </div>
    </div>
  );
}
