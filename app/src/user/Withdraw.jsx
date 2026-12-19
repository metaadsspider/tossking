import React, { useState } from 'react';
import { useDB, fmtCoins, fmtDateTime, requestWithdrawal } from '../store/db';
import { useOutletContext } from 'react-router-dom';
import { useToast } from '../store/toast';
import { Icon, SectionTitle, EmptyState, StatusBadge } from '../components/ui';

export default function Withdraw() {
  const { user } = useOutletContext();
  const db = useDB();
  const toast = useToast();

  const s = db.settings;
  const u = db.users.find((x) => x.id === user.id) || user;
  const myWds = db.withdrawals.filter((w) => w.userId === user.id);

  // pre-fill from the previous request: the payout account is locked to one account anyway
  const last = myWds[0];
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState(last?.method || 'upi');
  const [accountName, setAccountName] = useState(last?.accountName || '');
  const [upiId, setUpiId] = useState(last?.upiId || '');
  const [accountNumber, setAccountNumber] = useState(last?.accountNumber || '');
  const [ifsc, setIfsc] = useState(last?.ifsc || '');
  const [bankName, setBankName] = useState(last?.bankName || '');
  const [wdPass, setWdPass] = useState('');
  const [busy, setBusy] = useState(false);
  const hasPending = myWds.some((w) => w.status === 'pending');

  const amt = Math.floor(Number(amount) || 0);
  const heldTotal = myWds.filter((w) => w.status === 'pending').reduce((t, w) => t + w.amount, 0);

  // live balance check — the exact requirement: verify they really have that much
  let amountError = '';
  if (amt > 0) {
    if (amt > u.balance) {
      amountError = `You don't have enough coins. Your balance is ${fmtCoins(u.balance)} — please enter an appropriate amount.`;
    } else if (amt < s.minWithdraw) {
      amountError = `Minimum withdrawal is ${s.minWithdraw} coins.`;
    } else if (amt > s.maxWithdraw) {
      amountError = `Maximum withdrawal is ${fmtCoins(s.maxWithdraw)} coins.`;
    }
  }

  const submit = async (e) => {
    e.preventDefault();
    if (hasPending) {
      toast.error('You already have a withdrawal waiting for the owner. Wait until it is approved or rejected.');
      return;
    }
    if (amountError) {
      toast.error(amountError);
      return;
    }
    if (!wdPass) {
      toast.error('Enter your withdrawal password');
      return;
    }
    setBusy(true);
    const res = await requestWithdrawal(user.id, {
      amount: amt,
      method,
      accountName,
      upiId,
      accountNumber,
      ifsc,
      bankName,
      withdrawPassword: wdPass,
    });
    setBusy(false);
    setWdPass('');
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Withdrawal request submitted — ${fmtCoins(amt)} coins held until the owner pays out`);
    setAmount('');
  };

  return (
    <div>
      <div className="note-box">
        <Icon name="info" size={16} />
        <span>
          Withdrawals are paid manually by the owner at 1 coin = ₹1 — <b>only to the same account you deposited
          from</b>, in your own name. No third-party accounts, no shared accounts.
        </span>
      </div>

      {u.payoutAccount && (
        <div className="note-box gold mt12">
          <Icon name="lock" size={15} />
          <span>
            Your payout account is locked to <b>{u.payoutAccount}</b>. To change it, contact the owner.
          </span>
        </div>
      )}
      {hasPending && (
        <div className="note-box red mt12">
          <Icon name="clock" size={15} />
          <span>
            <b>You have a withdrawal waiting for the owner.</b> You can request another one only after it is
            approved or rejected.
          </span>
        </div>
      )}

      <div className="card mt16">
        <div className="card-t">
          <Icon name="withdraw" size={16} /> Withdrawal request
        </div>
        <form onSubmit={submit}>
          <div className="field">
            <label className="label">Coins to withdraw (available: {fmtCoins(u.balance)})</label>
            <div className="bet-amount-row">
              <input
                className={`input ${amt > 0 && amountError && amt > u.balance ? 'err' : ''}`}
                type="number"
                min="1"
                placeholder={`e.g. ${s.minWithdraw}`}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <button type="button" className="btn btn-ghost" style={{ flexShrink: 0 }} onClick={() => setAmount(String(Math.min(u.balance, s.maxWithdraw)))}>
                Max
              </button>
            </div>
            {amountError && (
              <div className="field-err">
                <Icon name="alert" size={13} />
                {amountError}
              </div>
            )}
            <div className="chip-row mt8">
              <button type="button" className="chip" onClick={() => setAmount(String(s.minWithdraw))}>Min {s.minWithdraw}</button>
              <button type="button" className="chip" onClick={() => setAmount(String(Math.min(u.balance, s.maxWithdraw)))}>Full balance</button>
            </div>
          </div>

          <div className="field">
            <label className="label">Pay out to</label>
            <div className="tabs">
              <button type="button" className={`tab ${method === 'upi' ? 'active' : ''}`} onClick={() => setMethod('upi')}>
                <Icon name="withdraw" size={14} /> UPI
              </button>
              <button type="button" className={`tab ${method === 'bank' ? 'active' : ''}`} onClick={() => setMethod('bank')}>
                <Icon name="bank" size={14} /> Bank transfer
              </button>
            </div>
          </div>

          <div className="field">
            <label className="label">Account holder name</label>
            <input className="input" placeholder="As registered on the UPI/bank account" value={accountName} onChange={(e) => setAccountName(e.target.value)} />
          </div>

          {method === 'upi' ? (
            <div className="field">
              <label className="label">Your UPI ID</label>
              <input className="input" placeholder="yourname@upi" value={upiId} onChange={(e) => setUpiId(e.target.value)} />
            </div>
          ) : (
            <>
              <div className="field">
                <label className="label">Bank account number</label>
                <input className="input" placeholder="Enter account number" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
              </div>
              <div className="form-row">
                <div className="field">
                  <label className="label">IFSC code</label>
                  <input className="input" placeholder="e.g. HDFC0001234" value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase())} />
                </div>
                <div className="field">
                  <label className="label">Bank name</label>
                  <input className="input" placeholder="e.g. State Bank of India" value={bankName} onChange={(e) => setBankName(e.target.value)} />
                </div>
              </div>
            </>
          )}

          <div className="field">
            <label className="label">Withdrawal password</label>
            <input
              className="input"
              type="password"
              placeholder="The withdrawal password you created (not your login password)"
              value={wdPass}
              onChange={(e) => setWdPass(e.target.value)}
              autoComplete="off"
            />
            <div className="field-hint">Forgot it? Ask the owner to reset it. 5 wrong tries lock withdrawals for 30 minutes.</div>
          </div>

          {amt > 0 && !amountError && (
            <div className="note-box green">
              <Icon name="check" size={15} />
              <span>
                {fmtCoins(amt)} coins will be <b>held from your wallet</b> immediately and paid after the owner approves. Balance after: <b>{fmtCoins(u.balance - amt)}</b>.
              </span>
            </div>
          )}

          <button className="btn btn-gold btn-block btn-lg mt12" disabled={busy || !amt || !!amountError || hasPending}>
            {busy ? <span className="spinner" /> : <Icon name="send" size={16} />}
            Request withdrawal
          </button>
          <div className="field-hint mt8">
            Limits: min {s.minWithdraw} coins · max {fmtCoins(s.maxWithdraw)} coins per request.
          </div>
        </form>
      </div>

      <SectionTitle icon="history">My withdrawals</SectionTitle>
      {myWds.length === 0 ? (
        <EmptyState icon="withdraw" title="No withdrawals yet" sub="Submit a request above with your correct payment details." />
      ) : (
        <div className="rows">
          {myWds.map((w) => (
            <div className="row-card" key={w.id}>
              <span className="term-ic">
                <Icon name={w.method === 'upi' ? 'withdraw' : 'bank'} size={18} />
              </span>
              <div className="row-main">
                <div className="row-title">
                  {fmtCoins(w.amount)} coins <StatusBadge status={w.status} />
                </div>
                <div className="row-sub">
                  {w.method === 'upi' ? `UPI: ${w.upiId}` : `${w.bankName || 'Bank'} · A/C xxx${String(w.accountNumber).slice(-4)} · ${w.ifsc}`}
                  <br />
                  {w.accountName} · Requested {fmtDateTime(w.createdAt)}
                  {w.note && <> · <span className={w.status === 'rejected' ? 'text-lose' : 'text-win'}>Owner: {w.note}</span></>}
                </div>
              </div>
              <div className="row-side">
                {w.status === 'pending' && <span className="badge badge-warn">held</span>}
                {w.status === 'approved' && <span className="row-amt text-win">paid ₹{fmtCoins(w.amount)}</span>}
                {w.status === 'rejected' && <span className="row-amt text-lose">refunded</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {heldTotal > 0 && (
        <div className="note-box mt16">
          <Icon name="clock" size={15} />
          <span>{fmtCoins(heldTotal)} coins are currently held for pending withdrawal requests.</span>
        </div>
      )}
    </div>
  );
}
