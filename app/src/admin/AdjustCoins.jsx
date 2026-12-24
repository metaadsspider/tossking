import React, { useState } from 'react';
import { fmtCoins, adjustBalance } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, Modal } from '../components/ui';

export default function AdjustCoins({ user, startMode = '+', onClose }) {
  const toast = useToast();
  const [mode, setMode] = useState(startMode);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const n = Math.max(0, Math.floor(Number(amount)) || 0);
  const after = user.balance + (mode === '+' ? n : -n);
  const short = after < 0;

  const submit = async (e) => {
    e.preventDefault();
    if (!n || short || busy) return;
    setBusy(true);
    const res = await adjustBalance(user.id, mode === '+' ? n : -n, note);
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(`${fmtCoins(n)} coins ${mode === '+' ? 'added to' : 'removed from'} @${user.username}`);
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={`Coins for ${user.name || user.username}`} width={460}>
      <form onSubmit={submit}>
        <div className="tabs mb12" role="group" aria-label="Add or remove">
          <button type="button" aria-pressed={mode === '+'} className={`tab ${mode === '+' ? 'active' : ''}`} onClick={() => setMode('+')}><Icon name="plus" size={13} /> Add</button>
          <button type="button" aria-pressed={mode === '-'} className={`tab ${mode === '-' ? 'active' : ''}`} onClick={() => setMode('-')}><Icon name="minus" size={13} /> Remove</button>
        </div>
        <div className="field">
          <label className="label" htmlFor="adj-amount">Coins</label>
          <input id="adj-amount" className="input input-big" type="number" min="1" inputMode="numeric" autoFocus placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <div className="chip-row mt8">
            {[100, 500, 1000, 5000].map((v) => (
              <button key={v} type="button" className="chip" onClick={() => setAmount(String(n + v))}>+{fmtCoins(v)}</button>
            ))}
            {mode === '-' && user.balance > 0 && <button type="button" className="chip" onClick={() => setAmount(String(user.balance))}>All</button>}
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="adj-note">Reason (optional, only you see it)</label>
          <input id="adj-note" className="input" maxLength={200} placeholder="e.g. Welcome bonus" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="before-after">
          <span><small>Now</small>{fmtCoins(user.balance)}</span>
          <Icon name="chevronRight" size={18} />
          <span className={short ? 'text-lose' : ''}><small>After</small>{fmtCoins(after)}</span>
        </div>
        {short && <div className="field-err"><Icon name="alert" size={13} /> The player only has {fmtCoins(user.balance)} coins.</div>}
        <div className="modal-foot" style={{ padding: '14px 0 12px' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className={`btn ${mode === '+' ? 'btn-gold' : 'btn-red'}`} disabled={!n || short || busy}>
            {busy && <span className="spinner" />} {mode === '+' ? 'Add' : 'Remove'} {n ? fmtCoins(n) : ''} coins
          </button>
        </div>
      </form>
    </Modal>
  );
}
