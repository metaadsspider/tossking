import React, { useState } from 'react';
import { useDB, fmtCoins, fmtDateTime, changePassword, setWithdrawPassword, passwordProblem, withdrawPassProblem } from '../store/db';
import { useOutletContext, Link } from 'react-router-dom';
import { useAuth } from '../store/auth';
import { useToast } from '../store/toast';
import { Icon, SectionTitle } from '../components/ui';

export default function Profile() {
  const { user } = useOutletContext();
  const db = useDB();
  const { logout } = useAuth();
  const toast = useToast();

  const u = db.users.find((x) => x.id === user.id) || user;
  const myBets = db.bets.filter((b) => b.userId === user.id);

  const [cur, setCur] = useState('');
  const [np, setNp] = useState('');
  const [np2, setNp2] = useState('');
  const [busy, setBusy] = useState(false);

  // withdrawal password
  const [wLogin, setWLogin] = useState('');
  const [wCur, setWCur] = useState('');
  const [wNew, setWNew] = useState('');
  const [wNew2, setWNew2] = useState('');
  const [wBusy, setWBusy] = useState(false);

  const submitW = async (e) => {
    e.preventDefault();
    const problem = withdrawPassProblem(wNew);
    if (problem) return toast.error(problem);
    if (wNew !== wNew2) return toast.error('Withdrawal passwords do not match');
    setWBusy(true);
    const res = await setWithdrawPassword(user.id, { loginPassword: wLogin, current: wCur, next: wNew });
    setWBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success('Withdrawal password changed');
    setWLogin(''); setWCur(''); setWNew(''); setWNew2('');
  };

  const submit = async (e) => {
    e.preventDefault();
    const problem = passwordProblem(np, user.username);
    if (problem) {
      toast.error(problem);
      return;
    }
    if (np !== np2) {
      toast.error('New passwords do not match');
      return;
    }
    setBusy(true);
    const res = await changePassword(user.id, cur, np);
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Password changed — use the new one from next login');
    setCur('');
    setNp('');
    setNp2('');
  };

  const wins = myBets.filter((b) => b.win).length;

  return (
    <div>
      <div className="card">
        <div className="flex" style={{ gap: 14 }}>
          <span className="avatar" style={{ width: 54, height: 54 }}>
            <Icon name="user" size={26} />
          </span>
          <div style={{ flex: 1 }}>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 18 }}>{u.name}</div>
            <div className="text-muted2" style={{ fontSize: 13 }}>@{u.username}</div>
            <div className="flex mt8" style={{ gap: 10, flexWrap: 'wrap' }}>
              <span className="badge badge-blue">
                <Icon name="coin" size={11} /> {fmtCoins(u.balance)} coins
              </span>
              <span className="badge badge-muted">{myBets.length} bets</span>
              <span className="badge badge-green">{wins} wins</span>
            </div>
          </div>
        </div>
        <div className="mt12 text-muted2" style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center' }}>
          <Icon name="clock" size={13} /> Member since {fmtDateTime(u.createdAt)}
        </div>
        {u.mustChangePass && (
          <div className="note-box gold mt12">
            <Icon name="alert" size={15} />
            <span>You are still using the temporary password issued by the owner. Change it now.</span>
          </div>
        )}
      </div>

      <SectionTitle icon="lock">Change password</SectionTitle>
      <div className="card">
        <form onSubmit={submit}>
          <div className="field">
            <label className="label">Current password</label>
            <input className="input" type="password" placeholder="Enter current password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="form-row">
            <div className="field">
              <label className="label">New password</label>
              <input className="input" type="password" placeholder="Min 8 chars, letter + number" value={np} onChange={(e) => setNp(e.target.value)} autoComplete="new-password" />
            </div>
            <div className="field">
              <label className="label">Confirm new password</label>
              <input className="input" type="password" placeholder="Repeat new password" value={np2} onChange={(e) => setNp2(e.target.value)} autoComplete="new-password" />
            </div>
          </div>
          <button className="btn btn-gold btn-block" disabled={busy}>
            {busy ? <span className="spinner" /> : <Icon name="key" size={15} />}
            Update password
          </button>
        </form>
      </div>

      <SectionTitle icon="lock">Withdrawal password</SectionTitle>
      <div className="card">
        <div className="note-box mb12">
          <Icon name="info" size={15} />
          <span>
            Asked on every withdrawal. Must differ from your login password.
            {u.payoutAccount ? <> Payout account locked to <b>{u.payoutAccount}</b>.</> : <> Your payout account locks to the first one you withdraw to.</>}
          </span>
        </div>
        <form onSubmit={submitW}>
          <div className="field">
            <label className="label">Login password (to confirm it is you)</label>
            <input className="input" type="password" value={wLogin} onChange={(e) => setWLogin(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="field">
            <label className="label">Current withdrawal password</label>
            <input className="input" type="password" value={wCur} onChange={(e) => setWCur(e.target.value)} autoComplete="off" />
          </div>
          <div className="form-row">
            <div className="field">
              <label className="label">New withdrawal password</label>
              <input className="input" type="password" placeholder="6–32 characters" value={wNew} onChange={(e) => setWNew(e.target.value)} autoComplete="off" />
            </div>
            <div className="field">
              <label className="label">Confirm</label>
              <input className="input" type="password" value={wNew2} onChange={(e) => setWNew2(e.target.value)} autoComplete="off" />
            </div>
          </div>
          <button className="btn btn-gold btn-block" disabled={wBusy || !wLogin || !wCur || !wNew}>
            {wBusy ? <span className="spinner" /> : <Icon name="lock" size={15} />}
            Change withdrawal password
          </button>
        </form>
      </div>

      <SectionTitle icon="shield">Responsible play</SectionTitle>
      <div className="note-box">
        <Icon name="shield" size={16} />
        <span>
          Betting can be addictive — play within your limits. To set a limit, take a break or self-exclude,
          contact the owner; it takes effect immediately. Gambling is only for adults in jurisdictions where
          it is legal. Read the <Link to="/terms" target="_blank">Rules, Terms &amp; Conditions</Link>.
        </span>
      </div>

      <button className="btn btn-ghost btn-block mt16" onClick={logout}>
        <Icon name="logout" size={16} /> Logout
      </button>
    </div>
  );
}
