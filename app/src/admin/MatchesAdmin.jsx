import React, { useRef, useState } from 'react';
import { useDB, fmtCoins, fmtDateTime, createMatch, setMatchResult, cancelMatch, changeTossTime, isMatchOpen, teamName, teamKey, saveTeamLogo } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, Modal, EmptyState, SectionTitle } from '../components/ui';
import TeamLogo from '../components/TeamLogo';
import { LOGO_TYPES, prepareLogo } from '../store/image';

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
          <h2>Real Matches — Toss Betting</h2>
          <div className="sub">
            Players bet on which team wins the real toss. Record the winner to settle every bet automatically.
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
              <input className="input" placeholder="e.g. India" value={teamA} onChange={(e) => setTeamA(e.target.value)} maxLength={40} />
              {teamA.trim() && <TeamLogoEdit name={teamA} />}
            </div>
            <div className="field">
              <label className="label">Team B</label>
              <input className="input" placeholder="e.g. Australia" value={teamB} onChange={(e) => setTeamB(e.target.value)} maxLength={40} />
              {teamB.trim() && <TeamLogoEdit name={teamB} />}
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
                <TeamLogoEdit name={teamName(match, s)} preview={false} />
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

/* One logo per team name: it is reused for every match that team plays. */
function TeamLogoEdit({ name, preview = true }) {
  const { teamLogos } = useDB();
  const toast = useToast();
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const has = !!teamLogos?.[teamKey(name)];

  const save = async (logo) => {
    setBusy(true);
    const res = await saveTeamLogo(name, logo);
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(logo ? `Logo saved for ${name.trim()}` : `Logo removed for ${name.trim()}`);
  };
  const pick = async (file) => {
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type) || file.size > 8 * 1024 * 1024) return toast.error('Use a PNG, JPG or WebP image up to 8 MB');
    let logo;
    try {
      logo = await prepareLogo(file, 160, 160, 88_000); // the server accepts 90,000
    } catch {
      return toast.error('Could not read that image. Try another file.');
    }
    save(logo);
  };

  return (
    <span className="team-logo-edit">
      {preview && <TeamLogo name={name} size={36} />}
      <input ref={ref} type="file" hidden accept={LOGO_TYPES.join(',')} aria-label={`Logo for ${name}`} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      <button type="button" className="btn btn-ghost btn-xs" disabled={busy} onClick={() => ref.current?.click()}>
        <Icon name="image" size={12} /> {has ? 'Change logo' : 'Upload logo'}
      </button>
      {has && <button type="button" className="btn btn-ghost btn-xs" disabled={busy} onClick={() => save('')}>Remove</button>}
    </span>
  );
}
