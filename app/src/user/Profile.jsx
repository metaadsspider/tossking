import React, { useState } from 'react';
import { useDB, fmtCoins, fmtDateTime, changePassword } from '../store/db';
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

  const submit = async (e) => {
    e.preventDefault();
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
              <input className="input" type="password" placeholder="Min 6 characters" value={np} onChange={(e) => setNp(e.target.value)} autoComplete="new-password" />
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

      <SectionTitle icon="shield">Responsible play</SectionTitle>
      <div className="note-box">
        <Icon name="shield" size={16} />
        <span>
          Betting can be addictive — play within your limits. To set a limit, take a break or self-exclude,
          contact the owner; it takes effect immediately. Gambling is only for adults in jurisdictions where
          it is legal. Read the <Link to="/terms" target="_blank">Terms &amp; Conditions</Link>.
        </span>
      </div>

      <button className="btn btn-ghost btn-block mt16" onClick={logout}>
        <Icon name="logout" size={16} /> Logout
      </button>
    </div>
  );
}
