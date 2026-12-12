import React, { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useDB, fmtCoins, fmtDateTime, placeMatchBet } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, EmptyState, SectionTitle, Badge } from '../components/ui';

const QUICK = [50, 100, 200, 500];

export default function Matches() {
  const { user } = useOutletContext();
  const db = useDB();
  const toast = useToast();

  const s = db.settings;
  const u = db.users.find((x) => x.id === user.id) || user;
  const myBets = db.bets.filter((b) => b.userId === user.id && b.game === 'match');

  const upcoming = db.matches.filter((m) => m.status === 'upcoming');
  const finished = db.matches.filter((m) => m.status !== 'upcoming');

  return (
    <div>
      <div className="note-box gold">
        <Icon name="flag" size={16} />
        <span>
          <b>Real match toss betting:</b> the owner lists real matches here. Pick <b>Heads</b> or
          <b> Tails</b> for the actual pre-match coin toss. When the real toss lands, the owner records the
          result and every bet settles automatically at the <b>{s.payoutRate}% payout rate</b> — winners get
          stake × {(1 + s.payoutRate / 100).toFixed(2)}.
        </span>
      </div>

      <SectionTitle icon="flag">
        Open for bets {upcoming.length > 0 && <span className="badge badge-green" style={{ marginLeft: 8 }}>{upcoming.length} match{upcoming.length === 1 ? '' : 'es'}</span>}
      </SectionTitle>

      {upcoming.length === 0 ? (
        <EmptyState
          icon="flag"
          title="No matches open right now"
          sub="The owner adds real matches here. You will be able to bet on the coin toss as soon as one is listed."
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
                  <span className="term-ic">
                    <Icon name="flag" size={18} />
                  </span>
                  <div className="row-main">
                    <div className="row-title">
                      {m.teamA} vs {m.teamB}
                      {m.status === 'finished' ? (
                        <span className="badge badge-blue">Toss: {(m.result || '').toUpperCase()}</span>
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

  const amt = Math.floor(Number(amount) || 0);
  const mult = 1 + settings.payoutRate / 100;
  const potential = amt > 0 ? Math.round(amt * mult) : 0;
  const bets = myBets.filter((b) => b.matchId === match.id);
  const inPlay = bets.filter((b) => b.status === 'pending').reduce((t, b) => t + b.amount, 0);

  const place = async () => {
    if (busy) return;
    if (!pick) {
      toast.error('Pick Heads or Tails for this match');
      return;
    }
    setBusy(true);
    const res = await placeMatchBet(user.id, match.id, pick, amt);
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Bet placed — ${fmtCoins(amt)} coins on ${pick.toUpperCase()} for ${match.teamA} vs ${match.teamB}`);
    setAmount('');
  };

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="match-head">
        <div className="match-teams">
          <span className="match-team">{match.teamA}</span>
          <span className="match-vs">VS</span>
          <span className="match-team">{match.teamB}</span>
        </div>
        <div className="match-meta">
          <Icon name="clock" size={13} /> Toss: {match.tossTime ? fmtDateTime(match.tossTime) : 'time to be confirmed'}
        </div>
        {match.note && <div className="match-note">{match.note}</div>}
      </div>

      {bets.length > 0 && (
        <div className="match-mybets">
          {bets.map((b) => (
            <div key={b.id} className="flex" style={{ gap: 8, alignItems: 'center', fontSize: 13 }}>
              <span className={`badge ${b.status === 'pending' ? 'badge-warn' : b.win ? 'badge-green' : 'badge-red'}`}>
                {b.status === 'pending' ? 'IN PLAY' : b.win ? 'WON' : 'LOST'}
              </span>
              <b>{b.choiceLabel}</b>
              <span className="text-muted2">stake {fmtCoins(b.amount)}</span>
              {b.status === 'pending' && inPlay > 0 && <span className="text-muted2">· waiting for the real toss</span>}
            </div>
          ))}
        </div>
      )}

      <div style={{ padding: '0 16px 16px' }}>
        <div className="choice-row" style={{ marginBottom: 12 }}>
          <button className={`choice-btn ${pick === 'heads' ? 'sel-heads' : ''}`} onClick={() => setPick('heads')}>
            <span className="choice-coin h">H</span>
            HEADS
            <span className="choice-note">{match.teamA} calls</span>
          </button>
          <button className={`choice-btn ${pick === 'tails' ? 'sel-tails' : ''}`} onClick={() => setPick('tails')}>
            <span className="choice-coin t">T</span>
            TAILS
            <span className="choice-note">{match.teamB} calls</span>
          </button>
        </div>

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
              {match.teamA} vs {match.teamB} · {pick.toUpperCase()} · pays {mult.toFixed(2)}x ({settings.payoutRate}% rate)
            </span>
            <b>+{fmtCoins(potential)}</b>
          </div>
        ) : (
          <div className="payout-preview" style={{ borderColor: 'var(--line)', background: 'rgba(148,170,210,0.05)', color: 'var(--muted)' }}>
            <span>Pick the toss side &amp; enter the amount</span>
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
          {busy ? 'Placing…' : `Bet ${amt > 0 ? fmtCoins(amt) + ' coins' : ''} ${pick ? `on ${pick.toUpperCase()}` : ''}`}
        </button>
        <div className="field-hint mt8">
          Your stake is held immediately and settles automatically the moment the owner records the real toss
          result.
        </div>
      </div>
    </div>
  );
}
