import React, { useEffect, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  useDB,
  fmtCoins,
  fmtDateTime,
  placeBet,
  getMultiplier,
  GAMES,
} from '../store/db';
import { useToast } from '../store/toast';
import { Icon, Modal, SectionTitle, EmptyState, Die } from '../components/ui';

const QUICK = [50, 100, 200, 500];

export default function Play() {
  const { user } = useOutletContext();
  const db = useDB();
  const toast = useToast();

  const [game, setGame] = useState('toss');
  const [choice, setChoice] = useState('');
  const [amount, setAmount] = useState('100');
  const [phase, setPhase] = useState('idle'); // idle | animating | result
  const [lastBet, setLastBet] = useState(null);
  const [dieFace, setDieFace] = useState(1);
  const timerRef = useRef(null);

  const settings = db.settings;
  const u = db.users.find((x) => x.id === user.id) || user;
  const myBets = db.bets.filter((b) => b.userId === user.id).slice(0, 8);
  const G = GAMES[game];
  const mult = getMultiplier(game, settings.payoutRate);
  const amt = Math.floor(Number(amount) || 0);
  const potentialWin = amt > 0 ? Math.round(amt * mult) : 0;

  useEffect(() => {
    if (phase === 'animating' && game === 'dice') {
      const iv = setInterval(() => setDieFace(1 + Math.floor(Math.random() * 6)), 90);
      return () => clearInterval(iv);
    }
  }, [phase, game]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const switchGame = (g) => {
    if (phase === 'animating') return;
    clearTimeout(timerRef.current);
    setGame(g);
    setChoice('');
    setLastBet(null);
    setPhase('idle');
  };

  const play = async () => {
    if (phase !== 'idle' && phase !== 'result') return;
    if (!choice) {
      toast.error(game === 'toss' ? 'Pick Heads or Tails first' : 'Pick a number first');
      return;
    }
    setPhase('animating');
    const res = await placeBet(user.id, game, choice, amt);
    if (res.error) {
      toast.error(res.error);
      setPhase('idle');
      return;
    }
    setLastBet(res.bet);
    timerRef.current = setTimeout(() => setPhase('result'), game === 'toss' ? 1750 : 1350);
  };

  const resultFace = lastBet ? (game === 'toss' ? lastBet.result : Number(lastBet.result)) : null;
  const busy = phase === 'animating';

  return (
    <div>
      {/* balance card */}
      <div className="balance-card">
        <div className="balance-row">
          <div>
            <div className="balance-label">Wallet balance</div>
            <div className="balance-val">
              <Icon name="coin" size={26} />
              {fmtCoins(u.balance)}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="balance-meta">Payout rate</div>
            <div className="flex" style={{ justifyContent: 'flex-end', gap: 6, color: '#7fe8ac', fontWeight: 700 }}>
              <Icon name="trophy" size={14} />
              {settings.payoutRate}% on wins
            </div>
            <div className="balance-meta" style={{ marginTop: 4 }}>
              min {settings.minBet} · max {fmtCoins(settings.maxBet)} coins
            </div>
          </div>
        </div>
      </div>

      <div className="play-grid">
      <div>
      {/* game switcher */}
      <div className="tabs mt16">
        {Object.values(GAMES).map((g) => (
          <button key={g.id} className={`tab ${game === g.id ? 'active' : ''}`} onClick={() => switchGame(g.id)}>
            <Icon name={g.id === 'toss' ? 'coin' : 'dice'} size={15} />
            {g.name}
          </button>
        ))}
      </div>

      {/* stage */}
      <div className="card" style={{ marginTop: 14, overflow: 'hidden' }}>
        <div className="game-stage">
          <div style={{ color: 'var(--muted)', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>
            {G.tagline} · win chance {G.winChance} · pays {mult.toFixed(2)}x
          </div>

          {game === 'toss' ? (
            <TossCoin phase={phase} resultFace={resultFace} lastChoice={lastBet?.choice} lastResult={lastBet?.result} />
          ) : (
            <Die
              value={phase === 'animating' ? dieFace : Number(lastBet?.result) || 1}
              rolling={phase === 'animating'}
              size={phase === 'result' ? 'pop' : ''}
            />
          )}

          {phase === 'result' && lastBet && (
            <div className={`result-banner ${lastBet.win ? 'win' : 'lose'}`}>
              {lastBet.win ? (
                <>
                  <Icon name="trophy" size={18} /> You won {fmtCoins(lastBet.payout)} coins
                </>
              ) : (
                <>
                  <Icon name="alert" size={16} /> {lastBet.resultLabel} — you lost {fmtCoins(lastBet.amount)} coins
                </>
              )}
            </div>
          )}

          {game === 'toss' ? (
            <div className="choice-row">
              {GAMES.toss.options.map((o) => (
                <button
                  key={o.id}
                  className={`choice-btn ${choice === o.id ? `sel-${o.id}` : ''}`}
                  onClick={() => !busy && setChoice(o.id)}
                >
                  <span className={`choice-coin ${o.id === 'heads' ? 'h' : 't'}`}>{o.id === 'heads' ? 'H' : 'T'}</span>
                  {o.label}
                  <span className="choice-note">{o.id === 'heads' ? 'GOLD SIDE' : 'SILVER SIDE'}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="dice-grid">
              {GAMES.dice.options.map((o) => (
                <button
                  key={o.id}
                  className={`die-pick ${choice === o.id ? 'sel-num' : ''}`}
                  onClick={() => !busy && setChoice(o.id)}
                >
                  <span className="choice-coin n">{o.label}</span>
                  {o.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bet-box">
          <label className="label">Bet amount (coins)</label>
          <div className="bet-amount-row">
            <input
              className="input"
              type="number"
              min="1"
              placeholder="Enter amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={busy}
            />
            <button className="btn btn-ghost" style={{ flexShrink: 0 }} disabled={busy} onClick={() => setAmount(String(Math.min(u.balance, settings.maxBet)))}>
              Max
            </button>
          </div>
          <div className="chip-row mt12">
            {QUICK.map((q) => (
              <button key={q} className={`chip ${amt === q ? 'active' : ''}`} disabled={busy} onClick={() => setAmount(String(q))}>
                {q}
              </button>
            ))}
            <button className={`chip ${amt === settings.minBet ? 'active' : ''}`} disabled={busy} onClick={() => setAmount(String(settings.minBet))}>
              Min {settings.minBet}
            </button>
          </div>

          {amt > 0 && choice ? (
            <div className="payout-preview">
              <span>
                Win pays {mult.toFixed(2)}x ({settings.payoutRate}% rate) → {GAMES[game].options.find((o) => o.id === choice)?.label}
              </span>
              <b>+{fmtCoins(potentialWin)}</b>
            </div>
          ) : (
            <div className="payout-preview" style={{ borderColor: 'var(--line)', background: 'rgba(160,205,184,0.05)', color: 'var(--muted)' }}>
              <span>Pick your side &amp; enter the amount</span>
              <b>{settings.payoutRate}% payout</b>
            </div>
          )}

          <button className="btn btn-gold btn-lg btn-block mt16" onClick={play} disabled={busy || amt <= 0}>
            {busy ? (
              <>
                <span className="spinner" /> {game === 'toss' ? 'Flipping…' : 'Rolling…'}
              </>
            ) : (
              <>
                <Icon name={game === 'toss' ? 'coin' : 'dice'} size={17} />
                {game === 'toss' ? 'Toss' : 'Roll'} {amt > 0 ? `${fmtCoins(amt)} coins` : ''} {choice ? `on ${GAMES[game].options.find((o) => o.id === choice)?.label}` : ''}
              </>
            )}
          </button>
          {amt > u.balance && (
            <div className="field-err mt8">
              <Icon name="alert" size={13} /> Not enough coins — you have {fmtCoins(u.balance)}. Go to Deposit to add coins.
            </div>
          )}
        </div>
      </div>

      </div>

      <div className="play-side">
      {/* recent bets */}
      <SectionTitle icon="history">My last bets</SectionTitle>
      {myBets.length === 0 ? (
        <EmptyState icon="dice" title="No bets yet" sub="Pick a side above and place your first toss. Results are calculated automatically." />
      ) : (
        <div className="rows">
          {myBets.map((b) => (
            <div className="row-card" key={b.id}>
              <span
                className={`term-ic ${b.win === null ? '' : b.win ? 'text-win' : 'text-lose'}`}
                style={{ width: 40, height: 40 }}
              >
                <Icon name={b.game === 'toss' ? 'coin' : b.game === 'dice' ? 'dice' : 'flag'} size={18} />
              </span>
              <div className="row-main">
                <div className="row-title">
                  {b.gameName} — {b.choiceLabel}{b.resultLabel ? ` vs ${b.resultLabel}` : ''}
                  <BetBadge bet={b} />
                </div>
                <div className="row-sub">{fmtDateTime(b.createdAt)} · balance after: {fmtCoins(b.balanceAfter)}</div>
              </div>
              <div className="row-side">
                <div className={`row-amt ${b.win === null ? 'text-muted2' : b.win ? 'text-win' : 'text-lose'}`}>
                  {b.win === null ? '—' : b.win ? `+${fmtCoins(b.payout)}` : `-${fmtCoins(b.amount)}`}
                </div>
                <div className="row-sub">stake {fmtCoins(b.amount)}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      </div>
      </div>

      {/* result modal */}
      {lastBet && (
        <Modal
          open={phase === 'result'}
          onClose={() => setPhase('idle')}
          title={lastBet.win ? 'Winner!' : 'Better luck next time'}
        >
          <div style={{ textAlign: 'center', padding: '6px 0 10px' }}>
            {game === 'toss' ? (
              <div className={`coin sm pop ${lastBet.win ? 'glow-win' : 'glow-lose'}`}>
                <div className={`coin-face ${lastBet.result}`}>
                  <span className="big">{lastBet.result === 'heads' ? 'H' : 'T'}</span>
                </div>
              </div>
            ) : (
              <div style={{ width: 132, margin: '0 auto' }} className={`pop ${lastBet.win ? 'glow-win' : 'glow-lose'}`}>
                <Die value={Number(lastBet.result) || 1} />
              </div>
            )}

            <h3 style={{ fontSize: 22, marginTop: 16, color: lastBet.win ? 'var(--green)' : 'var(--red)' }}>
              {lastBet.win ? `+${fmtCoins(lastBet.payout)} coins` : `-${fmtCoins(lastBet.amount)} coins`}
            </h3>
            <div className="text-muted2" style={{ fontSize: 13.5, marginTop: 6 }}>
              {lastBet.gameName} · you picked <b>{lastBet.choiceLabel}</b>, result was <b>{lastBet.resultLabel}</b>
              {lastBet.win && <> · paid at {settings.payoutRate}% rate</>}
            </div>
            <div className="note-box gold mt16" style={{ textAlign: 'left' }}>
              <Icon name="coin" size={15} />
              <span>
                New balance: <b>{fmtCoins(db.users.find((x) => x.id === user.id)?.balance || 0)} coins</b> — credited/debited automatically.
              </span>
            </div>
            <button className="btn btn-gold btn-block mt12" onClick={() => setPhase('idle')}>
              Continue playing
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* badge shared across pages: handles pending / cancelled match bets */
export function BetBadge({ bet }) {
  if (bet.win === null || bet.win === undefined) {
    if (bet.status === 'cancelled') return <span className="badge badge-muted">REFUNDED</span>;
    return <span className="badge badge-warn">PENDING</span>;
  }
  return <span className={`badge ${bet.win ? 'badge-green' : 'badge-red'}`}>{bet.win ? 'WIN' : 'LOST'}</span>;
}

/* animated coin for the toss stage */
function TossCoin({ phase, resultFace, lastChoice, lastResult }) {
  if (phase === 'animating') {
    return (
      <div className="coin-scene">
        <div className="coin spinning">
          <div className="coin-face heads">
            <span className="big">H</span>
            <span className="sub">HEADS</span>
          </div>
          <div className="coin-face tails">
            <span className="big">T</span>
            <span className="sub">TAILS</span>
          </div>
        </div>
      </div>
    );
  }
  const face = phase === 'result' ? resultFace : lastResult || 'heads';
  const glow = phase === 'result' ? (resultFace === lastChoice ? 'glow-win' : 'glow-lose') : '';
  return (
    <div className="coin-scene">
      <div className={`coin ${phase === 'result' ? 'pop' : ''} ${glow}`}>
        <div className={`coin-face ${face}`}>
          <span className="big">{face === 'heads' ? 'H' : 'T'}</span>
          <span className="sub">{face.toUpperCase()}</span>
        </div>
      </div>
    </div>
  );
}
