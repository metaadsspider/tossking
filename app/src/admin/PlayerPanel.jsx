import React, { useEffect, useRef, useState } from 'react';
import { fmtCoins, fmtDateTime, fetchPlayerHistory, getLimits, needsSetup, resetPassword, resetPayoutAccount, resetWithdrawPassword, setUserStatus } from '../store/db';
import { useToast } from '../store/toast';
import { Badge, EmptyState, Icon, Modal } from '../components/ui';

const HUES = ['#2f6f58', '#7a5a17', '#355f91', '#7d3f4b', '#5a4a86', '#2d6c74'];

export function Avatar({ user, size = 38 }) {
  const name = (user.name || user.username).trim();
  const words = name.split(/\s+/);
  const letters = (words.length > 1 ? words[0][0] + words[words.length - 1][0] : name.slice(0, 2)).toUpperCase();
  const hue = HUES[[...user.username].reduce((t, c) => t + c.charCodeAt(0), 0) % HUES.length];
  return <span className="p-avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.42, background: hue }}>{letters}</span>;
}

export function PlayerStatus({ user }) {
  if (user.status !== 'active') return <Badge tone="red" dot>Banned</Badge>;
  if (getLimits(user).breakUntil) return <Badge tone="blue" dot>On a break</Badge>;
  if (needsSetup(user)) return <Badge tone="warn" dot>Not set up yet</Badge>;
  return <Badge tone="green" dot>Active</Badge>;
}

// one line per event: what happened and what it did to the wallet
function timeline(h) {
  const bet = (b) => {
    const state = b.status === 'cancelled' ? 'Refunded' : b.win === null || b.win === undefined ? 'Waiting' : b.win ? 'Won' : 'Lost';
    const change = state === 'Refunded' ? 0 : state === 'Won' ? b.payout - b.amount : -b.amount;
    return { kind: 'bets', icon: 'dice', at: b.createdAt, title: b.gameName, sub: `${state} · picked ${b.choiceLabel} · stake ${fmtCoins(b.amount)}`, change, open: state === 'Waiting' };
  };
  const pay = (sign, icon, title) => (p) => ({
    kind: 'payments', icon, at: p.createdAt, title, open: p.status === 'pending',
    sub: { pending: 'Waiting for you', approved: 'Approved', rejected: 'Rejected' }[p.status] + (p.note ? ` · ${p.note}` : ''),
    // coins leave the wallet when a withdrawal is requested and return if it is rejected
    change: p.status === 'rejected' ? 0 : sign > 0 ? (p.status === 'approved' ? p.coinsAdded : p.amount) : -p.amount,
  });
  return [
    ...h.bets.map(bet),
    ...h.deposits.map(pay(1, 'deposit', 'Deposit')),
    ...h.withdrawals.map(pay(-1, 'withdraw', 'Withdrawal')),
    ...h.adjustments.map((a) => ({ kind: 'coins', icon: 'coin', at: a.createdAt, title: a.delta > 0 ? 'You added coins' : 'You removed coins', sub: a.note, change: a.delta })),
  ]
    .map((e, i) => ({ ...e, key: i }))
    .sort((a, b) => time(b.at) - time(a.at));
}
// server times carry no zone and are UTC
const time = (s) => Date.parse(/Z|[+-]\d\d:\d\d$/.test(s) ? s : `${String(s).replace(' ', 'T')}Z`) || 0;

const TABS = [['all', 'All'], ['bets', 'Bets'], ['payments', 'Payments'], ['coins', 'Coins']];

export default function PlayerPanel({ user, totals, covered, onClose, onAdjust, onLogin }) {
  const toast = useToast();
  const closeRef = useRef(null);
  const [history, setHistory] = useState(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState('all');
  const [ask, setAsk] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchPlayerHistory(user.id)
      .then((h) => { if (alive) { setHistory(timeline(h)); setFailed(false); } })
      .catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [user.id, user.balance]);

  useEffect(() => {
    const before = document.activeElement;
    closeRef.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    if (covered || ask) return undefined; // Escape belongs to the dialog on top
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covered, ask, onClose]);

  const banned = user.status !== 'active';
  const name = user.name || user.username;
  const ACTIONS = {
    password: {
      title: 'Create a new password?', button: 'Create password',
      text: `${name} is signed out everywhere and logs in again with a temporary password you send.`,
      run: () => resetPassword(user.id), done: (r) => onLogin({ username: user.username, password: r.tempPassword }),
    },
    withdraw: {
      title: 'Clear the withdrawal password?', button: 'Clear it',
      text: `${name} must set a new withdrawal password before they can withdraw.`,
      run: () => resetWithdrawPassword(user.id), done: () => toast.success('Withdrawal password cleared'),
    },
    payout: {
      title: 'Unlock the payout account?', button: 'Unlock',
      text: `${name} is paid to ${user.payoutAccount}. After unlocking, they can use a different account. Check with the player first.`,
      run: () => resetPayoutAccount(user.id), done: () => toast.success('Payout account unlocked'),
    },
    ban: {
      title: `Ban ${name}?`, button: 'Ban player', danger: true, reason: true,
      text: `They are signed out at once and cannot log in. Their ${fmtCoins(user.balance)} coins stay in the wallet.`,
      run: () => setUserStatus(user.id, 'suspended', reason), done: () => toast.info(`@${user.username} is banned`),
    },
    unban: {
      title: `Unban ${name}?`, button: 'Unban player', text: 'They can log in and bet again.',
      run: () => setUserStatus(user.id, 'active'), done: () => toast.success(`@${user.username} can log in again`),
    },
  };
  const action = ask && ACTIONS[ask];
  const confirm = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const res = await action.run();
    setBusy(false);
    if (res.error) return toast.error(res.error);
    setAsk(null);
    setReason('');
    action.done(res);
  };

  const t = totals || {};
  const settled = t.settled || 0;
  const rows = (history || []).filter((e) => tab === 'all' || e.kind === tab);

  return (
    <>
      <div className="panel-back" onClick={onClose} />
      <aside className="panel" role="dialog" aria-label={`${name}, player details`}>
        <header className="panel-head">
          <Avatar user={user} size={52} />
          <div className="panel-id">
            <h3>{name}</h3>
            <div>@{user.username}</div>
          </div>
          <button ref={closeRef} type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" size={17} /></button>
        </header>

        <div className="panel-body">
          <div className="wallet-card">
            <div className="wallet-top"><span>Balance</span><PlayerStatus user={user} /></div>
            <div className="wallet-v">{fmtCoins(user.balance)} <small>coins</small></div>
            <div className="wallet-btns">
              <button type="button" className="btn btn-gold" onClick={() => onAdjust('+')}><Icon name="plus" size={14} /> Add coins</button>
              <button type="button" className="btn btn-ghost" disabled={!user.balance} onClick={() => onAdjust('-')}><Icon name="minus" size={14} /> Remove</button>
            </div>
          </div>

          <dl className="facts">
            <div><dt>Bets</dt><dd>{fmtCoins(t.bets || 0)}</dd></div>
            <div><dt>Won</dt><dd>{settled ? `${Math.round((t.won / settled) * 100)}%` : '—'}</dd></div>
            <div><dt>Player profit</dt><dd className={t.net > 0 ? 'text-win' : t.net < 0 ? 'text-lose' : ''}>{t.net > 0 ? '+' : ''}{fmtCoins(t.net || 0)}</dd></div>
            <div><dt>Deposited</dt><dd>{fmtCoins(t.deposited || 0)}</dd></div>
            <div><dt>Withdrawn</dt><dd>{fmtCoins(t.withdrawn || 0)}</dd></div>
            <div><dt>Joined</dt><dd className="fact-date">{fmtDateTime(user.createdAt).split(',')[0]}</dd></div>
          </dl>

          <h4 className="panel-t">History</h4>
          <div className="tabs" role="group" aria-label="Filter history">
            {TABS.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{label}</button>)}
          </div>
          {!history ? (
            <div className="center-note">{failed ? 'Could not load the history. Close this and try again.' : <span className="spinner" />}</div>
          ) : rows.length === 0 ? (
            <EmptyState icon="history" title="Nothing here yet" />
          ) : (
            <ul className="events">
              {rows.slice(0, 100).map((e) => (
                <li key={e.key}>
                  <span className="event-ic"><Icon name={e.icon} size={15} /></span>
                  <div><b>{e.title}</b><small>{e.sub}</small><small>{fmtDateTime(e.at)}</small></div>
                  <span className={`event-v ${e.open || !e.change ? 'text-muted2' : e.change > 0 ? 'text-win' : 'text-lose'}`}>{e.change > 0 ? '+' : ''}{fmtCoins(e.change)}</span>
                </li>
              ))}
            </ul>
          )}

          <h4 className="panel-t">Account</h4>
          <div className="acts">
            <button type="button" onClick={() => setAsk('password')}><Icon name="key" size={16} /><span>New login password</span><Icon name="chevronRight" size={14} /></button>
            {user.hasWithdrawPass && <button type="button" onClick={() => setAsk('withdraw')}><Icon name="lock" size={16} /><span>Clear withdrawal password</span><Icon name="chevronRight" size={14} /></button>}
            {user.payoutAccount && <button type="button" onClick={() => setAsk('payout')}><Icon name="bank" size={16} /><span>Unlock payout account<small>{user.payoutAccount}</small></span><Icon name="chevronRight" size={14} /></button>}
            {banned
              ? <button type="button" onClick={() => setAsk('unban')}><Icon name="check" size={16} /><span>Unban player</span><Icon name="chevronRight" size={14} /></button>
              : <button type="button" className="danger" onClick={() => setAsk('ban')}><Icon name="shield" size={16} /><span>Ban player</span><Icon name="chevronRight" size={14} /></button>}
          </div>
        </div>
      </aside>

      <Modal open={!!ask} onClose={() => setAsk(null)} title={action?.title} width={440}>
        {action && (
          <form onSubmit={confirm}>
            <p className="modal-lead">{action.text}</p>
            {action.reason && (
              <div className="field">
                <label className="label" htmlFor="ban-reason">Reason (optional)</label>
                <input id="ban-reason" className="input" maxLength={200} placeholder="e.g. Fake payment screenshot" value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
            )}
            <div className="modal-foot" style={{ padding: '4px 0 12px' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setAsk(null)}>Cancel</button>
              <button className={`btn ${action.danger ? 'btn-red' : 'btn-gold'}`} disabled={busy}>{busy && <span className="spinner" />} {action.button}</button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
