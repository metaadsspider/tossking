import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useDB, changePassword, setWithdrawPassword, acceptRules, passwordProblem, withdrawPassProblem, needsSetup } from '../store/db';
import { useAuth } from '../store/auth';
import { useToast } from '../store/toast';
import { Icon, Logo } from '../components/ui';
import { RulesList } from '../components/Rules';

const STEPS = [
  { id: 'password', label: 'Login password' },
  { id: 'withdraw', label: 'Withdrawal password' },
  { id: 'rules', label: 'Rules' },
];

function Checks({ pw, username }) {
  const rows = [
    ['At least 8 characters', pw.length >= 8],
    ['Has a letter and a number', /[A-Za-z]/.test(pw) && /\d/.test(pw)],
    ['Not a common password / not your User ID', pw.length > 0 && !passwordProblem(pw, username).match(/common|User ID/)],
  ];
  return (
    <ul className="pw-checks">
      {rows.map(([t, ok]) => (
        <li key={t} className={ok ? 'ok' : ''}>
          <Icon name={ok ? 'check' : 'x'} size={12} /> {t}
        </li>
      ))}
    </ul>
  );
}

export default function Welcome() {
  const { user, logout } = useAuth();
  const db = useDB();
  const toast = useToast();
  const navigate = useNavigate();

  const [cur, setCur] = useState('');
  const [np, setNp] = useState('');
  const [np2, setNp2] = useState('');
  const [loginPw, setLoginPw] = useState('');
  const [wp, setWp] = useState('');
  const [wp2, setWp2] = useState('');
  const [agree, setAgree] = useState(false);
  const [age, setAge] = useState(false);
  const [country, setCountry] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'owner') return <Navigate to="/admin" replace />;
  if (!needsSetup(user)) return <Navigate to="/matches" replace />;

  // the step is derived from the account, so it always matches what the server expects
  const step = user.mustChangePass ? 'password' : !user.hasWithdrawPass ? 'withdraw' : 'rules';
  const idx = STEPS.findIndex((s) => s.id === step);

  const run = async (fn, okMsg) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return false;
    }
    toast.success(okMsg);
    return true;
  };

  const submitPassword = async (e) => {
    e.preventDefault();
    const problem = passwordProblem(np, user.username);
    if (problem) return toast.error(problem);
    if (np !== np2) return toast.error('New passwords do not match');
    if (await run(() => changePassword(user.id, cur, np), 'Login password updated')) {
      setCur(''); setNp(''); setNp2('');
    }
  };

  const submitWithdraw = async (e) => {
    e.preventDefault();
    const problem = withdrawPassProblem(wp);
    if (problem) return toast.error(problem);
    if (wp !== wp2) return toast.error('Withdrawal passwords do not match');
    if (await run(() => setWithdrawPassword(user.id, { loginPassword: loginPw, next: wp }), 'Withdrawal password set')) {
      setLoginPw(''); setWp(''); setWp2('');
    }
  };

  const submitRules = async (e) => {
    e.preventDefault();
    if (!agree || !age || !country) return toast.error('Please tick all three confirmations');
    if (await run(() => acceptRules(user.id, { accept: agree, confirmAge: age, confirmCountry: country }), 'Welcome aboard!')) {
      navigate('/matches', { replace: true });
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-card" style={{ maxWidth: 480 }}>
        <div className="login-head">
          <Logo size={44} withText={false} />
          <h1 style={{ fontSize: 21, marginTop: 8 }}>Secure your account</h1>
          <div className="login-tag">
            Hi {user.name || user.username} — 3 quick steps before you can play, deposit or withdraw.
          </div>
        </div>

        <div className="setup-steps">
          {STEPS.map((s, i) => (
            <div key={s.id} className={`setup-step ${i < idx ? 'done' : i === idx ? 'active' : ''}`}>
              <div className="dot">{i < idx ? <Icon name="check" size={13} /> : i + 1}</div>
              {s.label}
            </div>
          ))}
        </div>

        {step === 'password' && (
          <form onSubmit={submitPassword}>
            <div className="note-box gold mb12">
              <Icon name="key" size={15} />
              <span>
                You logged in with a <b>temporary password</b>. Type it as the “old password”, then choose your own.
              </span>
            </div>
            <div className="field">
              <label className="label">Old (temporary) password</label>
              <input className="input" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
            </div>
            <div className="field">
              <label className="label">New password</label>
              <input className="input" type="password" value={np} onChange={(e) => setNp(e.target.value)} autoComplete="new-password" />
              <Checks pw={np} username={user.username} />
            </div>
            <div className="field">
              <label className="label">Confirm new password</label>
              <input className="input" type="password" value={np2} onChange={(e) => setNp2(e.target.value)} autoComplete="new-password" />
            </div>
            <button className="btn btn-gold btn-block btn-lg" disabled={busy || !cur || !np}>
              {busy ? <span className="spinner" /> : <Icon name="key" size={16} />} Save new password
            </button>
          </form>
        )}

        {step === 'withdraw' && (
          <form onSubmit={submitWithdraw}>
            <div className="note-box gold mb12">
              <Icon name="lock" size={15} />
              <span>
                Create a separate <b>withdrawal password</b>. It is asked every time you withdraw, so even if
                someone gets into your login they cannot take your money. It must be <b>different</b> from your
                login password.
              </span>
            </div>
            <div className="field">
              <label className="label">Your login password (to confirm it is you)</label>
              <input className="input" type="password" value={loginPw} onChange={(e) => setLoginPw(e.target.value)} autoComplete="current-password" />
            </div>
            <div className="field">
              <label className="label">New withdrawal password (6–32 characters)</label>
              <input className="input" type="password" value={wp} onChange={(e) => setWp(e.target.value)} autoComplete="off" />
            </div>
            <div className="field">
              <label className="label">Confirm withdrawal password</label>
              <input className="input" type="password" value={wp2} onChange={(e) => setWp2(e.target.value)} autoComplete="off" />
              <div className="field-hint">Never share it. 5 wrong tries lock withdrawals for 30 minutes.</div>
            </div>
            <button className="btn btn-gold btn-block btn-lg" disabled={busy || !loginPw || !wp}>
              {busy ? <span className="spinner" /> : <Icon name="lock" size={16} />} Save withdrawal password
            </button>
          </form>
        )}

        {step === 'rules' && (
          <form onSubmit={submitRules}>
            <div className="note-box red mb12">
              <Icon name="alert" size={15} />
              <span>Read every rule. Breaking them means your <b>ID is banned</b> and the balance can be forfeited.</span>
            </div>
            <div className="rules-scroll">
              <RulesList settings={db.settings} />
            </div>
            <label className="chk" style={{ marginBottom: 10 }}>
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>
                I have read and I accept <b>all the rules above</b> and the{' '}
                <Link to="/terms" target="_blank">Terms &amp; Conditions</Link>.
              </span>
            </label>
            <label className="chk" style={{ marginBottom: 10 }}>
              <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} />
              <span>I am <b>18 years or older</b>.</span>
            </label>
            <label className="chk" style={{ marginBottom: 14 }}>
              <input type="checkbox" checked={country} onChange={(e) => setCountry(e.target.checked)} />
              <span>
                I am in a <b>country / region where online betting is legal</b>, not in a restricted country, and
                I am not using a VPN or proxy to hide my location.
              </span>
            </label>
            <button className="btn btn-gold btn-block btn-lg" disabled={busy || !agree || !age || !country}>
              {busy ? <span className="spinner" /> : <Icon name="check" size={16} />} Accept &amp; start playing
            </button>
          </form>
        )}

        <button className="btn btn-ghost btn-block mt12" onClick={logout}>
          <Icon name="logout" size={15} /> Logout
        </button>
      </div>
    </div>
  );
}
