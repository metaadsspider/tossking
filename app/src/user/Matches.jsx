import React, { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useDB, fmtCoins, fmtDateTime, placeMatchBet, isMatchOpen, teamName, tossMs } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, EmptyState, SectionTitle, Badge } from '../components/ui';
import TeamLogo from '../components/TeamLogo';

const QUICK = [50, 100, 200, 500];

// "2d 4h" / "3h 12m" / "4:09" until toss time
function countdown(iso, now) {
  const s = Math.floor((tossMs(iso) - now) / 1000);
  if (!(s > 0)) return '';
  const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export default function Matches() {
  const { user } = useOutletContext();
  const db = useDB();
  const toast = useToast();

  const s = db.settings;
  const u = db.users.find((x) => x.id === user.id) || user;
  const myBets = db.bets.filter((b) => b.userId === user.id && b.game === 'match');

  // open matches first, soonest toss at the top
  const upcoming = db.matches
    .filter((m) => m.status === 'upcoming')
    .sort((x, y) => isMatchOpen(y) - isMatchOpen(x) || (tossMs(x.tossTime) || Infinity) - (tossMs(y.tossTime) || Infinity) || 0);
  const finished = db.matches.filter((m) => m.status !== 'upcoming');

  return (
    <div>
      <div className="note-box gold">
        <Icon name="flag" size={16} />
        <span>
          <b>Who wins the toss?</b> Pick the team you think will win the real pre-match toss. Betting closes at
          toss time. The owner then records the winner and every bet settles automatically at the <b>{s.payoutRate}% payout rate</b> — winners get
          stake × {(1 + s.payoutRate / 100).toFixed(2)}.
        </span>
      </div>

      <SectionTitle icon="flag">
        Upcoming tosses {upcoming.length > 0 && <span className="badge badge-green" style={{ marginLeft: 8 }}>{upcoming.length} match{upcoming.length === 1 ? '' : 'es'}</span>}
      </SectionTitle>

      {upcoming.length === 0 ? (
        <EmptyState
          icon="flag"
          title="No matches open right now"
          sub="The owner adds real matches here. You can bet on the toss as soon as one is listed."
        />
      ) : (
        upcoming.map((m) => (
          <MatchBetCard key={m.id} match={m} user={u} settings={s} myBets={myBets} toast={toast} />
        ))
      )}

      {finished.length > 0 && (
        <>
          <SectionTitle icon="history">Settled &amp; past matches</SectionTitle>
          <div className="rows">
            {finished.map((m) => {
              const bets = myBets.filter((b) => b.matchId === m.id);
              return (
                <div className="row-card" key={m.id}>
                  <span className="team-pair"><TeamLogo name={m.teamA} size={34} /><TeamLogo name={m.teamB} size={34} /></span>
                  <div className="row-main">
                    <div className="row-title">
                      {m.teamA} vs {m.teamB}
                      {m.status === 'finished' ? (
                        <span className="badge badge-blue">{m.result === 'a' || m.result === 'b' ? `${teamName(m, m.result)} won the toss` : `Toss: ${teamName(m, m.result)}`}</span>
                      ) : (
                        <span className="badge badge-muted">Cancelled — stakes refunded</span>
                      )}
                    </div>
                    <div className="row-sub">
                      Toss was {fmtDateTime(m.tossTime || m.createdAt)}
                      {bets.length > 0 && <> · your bets: {bets.length}</>}
                    </div>
                    {bets.map((b) => (
                      <div key={b.id} className="row-sub" style={{ marginTop: 4 }}>
                        <b>{b.choiceLabel}</b> stake {fmtCoins(b.amount)} ·{' '}
                        {b.status === 'cancelled' ? (
                          <span className="text-muted2">refunded</span>
                        ) : b.win ? (
                          <span className="text-win">won +{fmtCoins(b.payout)}</span>
                        ) : (
                          <span className="text-lose">lost -{fmtCoins(b.amount)}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function MatchBetCard({ match, user, settings, myBets, toast }) {
  const [pick, setPick] = useState('');
  const [amount, setAmount] = useState('100');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);
  const open = isMatchOpen(match);
  const left = open ? countdown(match.tossTime, now) : '';

  const amt = Math.floor(Number(amount) || 0);
  const mult = 1 + settings.payoutRate / 100;
  const potential = amt > 0 ? Math.round(amt * mult) : 0;
  const bets = myBets.filter((b) => b.matchId === match.id);
  const pending = bets.filter((b) => b.status === 'pending');
  const stakeOn = (side) => pending.filter((b) => b.choice === side).reduce((t, b) => t + b.amount, 0);
  const returnOn = (side) => pending.filter((b) => b.choice === side).reduce((t, b) => t + Math.round(b.amount * mult), 0);
  const legacy = pending.filter((b) => b.choice !== 'a' && b.choice !== 'b');

  const place = async () => {
    if (busy) return;
    if (!pick) {
      toast.error('Pick the team you think will win the toss');
      return;
    }
    setBusy(true);
    const res = await placeMatchBet(user.id, match.id, pick, amt);
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Bet placed — ${fmtCoins(amt)} coins on ${teamName(match, pick)} to win the toss`);
    setAmount('');
    setPick('');
  };

  return (
    <div className="card match-card">
      <div className="match-top">
        <span><Icon name="clock" size={13} /> Toss: {match.tossTime ? fmtDateTime(match.tossTime) : 'time to be confirmed'}</span>
        {left && <span className="countdown">Closes in <b>{left}</b></span>}
        {!open && <span className="badge badge-warn">Betting closed</span>}
      </div>

      <div className="team-row" role="group" aria-label="Pick the toss winner">
        {['a', 'b'].map((side, i) => {
          const mine = stakeOn(side);
          return (
            <React.Fragment key={side}>
              {i === 1 && <span className="match-vs">VS</span>}
              <button
                type="button"
                className={`team-pick ${pick === side ? 'sel' : ''}`}
                aria-pressed={pick === side}
                disabled={!open || busy}
                onClick={() => setPick(side)}
              >
                <TeamLogo name={teamName(match, side)} size={64} />
                <span className="team-name">{teamName(match, side)}</span>
                {mine > 0 ? (
                  <span className="team-stake">Your bet <b>{fmtCoins(mine)}</b> · returns {fmtCoins(returnOn(side))}</span>
                ) : (
                  <span className="team-stake none">{open ? (pick === side ? 'Selected' : 'Tap to pick') : 'No bet'}</span>
                )}
              </button>
            </React.Fragment>
          );
        })}
      </div>
      {match.note && <div className="match-note">{match.note}</div>}

      {legacy.length > 0 && (
        <div className="note-box mb12">
          <Icon name="info" size={15} />
          <span>
            Your earlier {legacy.map((b) => `${b.choiceLabel} (${fmtCoins(b.amount)})`).join(', ')} bet is refunded in full when
            this match settles, because betting is now on the toss winner.
          </span>
        </div>
      )}

      {!open && <div className="match-closed">Waiting for the toss result.</div>}
      {open && <div>
        <div className="bet-amount-row">
          <input
            className="input"
            type="number"
            min="1"
            placeholder={`Bet amount (min ${settings.minBet})`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            disabled={busy}
          />
          <button className="btn btn-ghost" style={{ flexShrink: 0 }} disabled={busy} onClick={() => setAmount(String(Math.min(user.balance, settings.maxBet)))}>
            Max
          </button>
        </div>
        <div className="chip-row mt8">
          {QUICK.map((q) => (
            <button key={q} className={`chip ${amt === q ? 'active' : ''}`} disabled={busy} onClick={() => setAmount(String(q))}>
              {q}
            </button>
          ))}
        </div>

        {amt > 0 && pick ? (
          <div className="payout-preview">
            <span>
              {teamName(match, pick)} wins the toss · pays {mult.toFixed(2)}x ({settings.payoutRate}% rate)
            </span>
            <b>+{fmtCoins(potential)}</b>
          </div>
        ) : (
          <div className="payout-preview" style={{ borderColor: 'var(--line)', background: 'rgba(160,205,184,0.05)', color: 'var(--muted)' }}>
            <span>Pick a team &amp; enter the amount</span>
            <b>{settings.payoutRate}% payout</b>
          </div>
        )}

        {amt > user.balance && (
          <div className="field-err mt8">
            <Icon name="alert" size={13} /> Not enough coins — you have {fmtCoins(user.balance)}. Go to Deposit to add coins.
          </div>
        )}

        <button className="btn btn-gold btn-lg btn-block mt12" onClick={place} disabled={busy || amt <= 0}>
          {busy ? <span className="spinner" /> : <Icon name="coin" size={16} />}
          {busy ? 'Placing…' : `Bet ${amt > 0 ? fmtCoins(amt) + ' coins' : ''} ${pick ? `on ${teamName(match, pick)}` : ''}`}
        </button>
        <div className="field-hint mt8">
          Your stake is held immediately and settles automatically the moment the owner records the real toss
          result.
        </div>
      </div>}
    </div>
  );
}
