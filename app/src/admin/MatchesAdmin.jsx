import React, { useState } from 'react';
import { useDB, fmtCoins, fmtDateTime, createMatch, setMatchResult, cancelMatch, changeTossTime, isMatchOpen } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, Modal, EmptyState, SectionTitle } from '../components/ui';

export default function MatchesAdmin() {
  const db = useDB();
  const toast = useToast();

  // create form
  const [teamA, setTeamA] = useState('');
  const [teamB, setTeamB] = useState('');
  const [tossTime, setTossTime] = useState('');
  const [note, setNote] = useState('');
  const [busyCreate, setBusyCreate] = useState(false);

  // settle / cancel
  const [settle, setSettle] = useState(null); // {match, result}
  const [busySettle, setBusySettle] = useState(false);
  const [cancel, setCancel] = useState(null);
  const [busyCancel, setBusyCancel] = useState(false);

  const matches = db.matches;
  const open = matches.filter((m) => m.status === 'upcoming');
  const closed = matches.filter((m) => m.status !== 'upcoming');

  const betsOf = (matchId) => db.bets.filter((b) => b.matchId === matchId);

  const doCreate = async (e) => {
    e.preventDefault();
    if (!teamA.trim() || !teamB.trim()) {
      toast.error('Enter both team names');
      return;
    }
    setBusyCreate(true);
    const res = await createMatch({ teamA, teamB, tossTime, note });
    setBusyCreate(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Match listed — players can now bet on ${teamA} vs ${teamB}`);
    setTeamA('');
    setTeamB('');
    setTossTime('');
    setNote('');
  };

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
      `Toss ${settle.result.toUpperCase()} recorded — ${res.settled || 0} bet(s) settled, ${res.winners || 0} winner(s) credited automatically`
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
          <h2>Real Matches — Toss Betting</h2>
          <div className="sub">
            List real matches for players to bet on the actual pre-match coin toss. Record the real result to
            settle every bet automatically at the platform payout rate.
          </div>
        </div>
      </div>

      {/* create match */}
      <div className="card">
        <div className="card-t">
          <Icon name="plus" size={16} /> Add a real match
        </div>
        <form onSubmit={doCreate}>
          <div className="form-row">
            <div className="field">
              <label className="label">Team A</label>
              <input className="input" placeholder="e.g. India" value={teamA} onChange={(e) => setTeamA(e.target.value)} />
            </div>
            <div className="field">
              <label className="label">Team B</label>
              <input className="input" placeholder="e.g. Australia" value={teamB} onChange={(e) => setTeamB(e.target.value)} />
            </div>
          </div>
          <div className="form-row">
            <div className="field">
              <label className="label">Toss time (betting closes automatically)</label>
              <input
                className="input"
                type="datetime-local"
                value={tossTime}
                onChange={(e) => setTossTime(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="label">Note (optional)</label>
              <input className="input" placeholder="e.g. 1st T20 International, Mumbai" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
          <button className="btn btn-gold" disabled={busyCreate}>
            {busyCreate ? <span className="spinner" /> : <Icon name="flag" size={15} />}
            List match for betting
          </button>
        </form>
      </div>

      {/* open matches */}
      <SectionTitle icon="clock">
        Waiting for the toss {open.length > 0 && <span className="badge badge-green" style={{ marginLeft: 8 }}>{open.length}</span>}
      </SectionTitle>
      {open.length === 0 ? (
        <EmptyState icon="flag" title="No open matches" sub="Add a match above. Players bet on Heads/Tails of the real toss." />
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
                  <span className="term-ic">
                    <Icon name="flag" size={18} />
                  </span>
                  <div className="row-main">
                    <div className="row-title">
                      {m.teamA} vs {m.teamB}
                      {m.status === 'finished' ? (
                        <span className="badge badge-blue">Toss: {(m.result || '').toUpperCase()}</span>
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
                Confirm the <b>actual coin toss</b> of <b>{settle.match.teamA} vs {settle.match.teamB}</b> came
                up <b>{settle.result.toUpperCase()}</b>. All pending bets settle instantly: winners get
                stake × {(1 + db.settings.payoutRate / 100).toFixed(2)} ({db.settings.payoutRate}% rate), losers
                lose their stake. This cannot be undone.
              </span>
            </div>
            <div className="modal-foot" style={{ padding: 0 }}>
              <button className="btn btn-ghost" onClick={() => setSettle(null)}>Cancel</button>
              <button className="btn btn-green" onClick={doSettle} disabled={busySettle}>
                {busySettle ? <span className="spinner" /> : <Icon name="check" size={15} />}
                Yes — result is {settle.result.toUpperCase()}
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
  const heads = pending.filter((b) => b.choice === 'heads').length;
  const tails = pending.length - heads;

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="match-head">
        <div className="match-teams">
          <span className="match-team">{match.teamA}</span>
          <span className="match-vs">VS</span>
          <span className="match-team">{match.teamB}</span>
        </div>
        <div className="match-meta">
          <Icon name="clock" size={13} /> {match.tossTime ? fmtDateTime(match.tossTime) : 'toss time TBC'}
          <span className={`badge ${betting ? 'badge-green' : 'badge-warn'}`}>{betting ? 'Betting open' : 'Betting closed, record the result'}</span>
        </div>
        {match.note && <div className="match-note">{match.note}</div>}
      </div>

      <div className="stats" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', margin: '0 16px' }}>
        <div className="stat">
          <div className="stat-v">{pending.length}</div>
          <div className="stat-l">Pending bets</div>
        </div>
        <div className="stat stat-blue">
          <div className="stat-v">{fmtCoins(staked)}</div>
          <div className="stat-l">In play (coins)</div>
        </div>
        <div className="stat stat-green">
          <div className="stat-v">{heads}</div>
          <div className="stat-l">On HEADS</div>
        </div>
        <div className="stat">
          <div className="stat-v">{tails}</div>
          <div className="stat-l">On TAILS</div>
        </div>
      </div>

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
        <button className="btn btn-gold btn-sm" onClick={() => onSettle({ match, result: 'heads' })}>
          <Icon name="coin" size={14} /> Real toss = HEADS
        </button>
        <button className="btn btn-gold btn-sm" onClick={() => onSettle({ match, result: 'tails' })}>
          <Icon name="coin" size={14} /> Real toss = TAILS
        </button>
        <button className="btn btn-ghost btn-sm" style={{ color: 'var(--red)' }} onClick={() => onCancel(match)}>
          <Icon name="x" size={13} /> Cancel &amp; refund
        </button>
      </div>
    </div>
  );
}
