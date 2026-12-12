import React, { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useDB, login, MODE } from '../store/db';
import { useAuth } from '../store/auth';
import { useToast } from '../store/toast';
import { Icon, Logo } from '../components/ui';

const API_BASE = MODE === 'cloud' ? String(import.meta.env.VITE_API_URL || '').replace(/\/+$/, '') : '';

export default function Login() {
  const db = useDB();
  const { loginAs, user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // first-time owner setup (cloud mode only)
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupSecret, setSetupSecret] = useState('');
  const [setupUser, setSetupUser] = useState('');
  const [setupPass, setSetupPass] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupDone, setSetupDone] = useState('');

  const siteName = db.settings.siteName;
  const activeUsers = useMemo(() => db.users.filter((u) => u.role === 'user').length, [db]);

  // already logged in -> straight to the right panel
  if (user) {
    return <Navigate to={user.role === 'owner' ? '/admin' : '/play'} replace />;
  }

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!userId.trim() || !password) {
      setError('Enter your User ID and password.');
      return;
    }
    if (!agreed) {
      setError('Please confirm the eligibility declaration before logging in.');
      return;
    }
    setBusy(true);
    const res = await login(userId.trim(), password);
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    loginAs(res.user.id);
    toast.success(`Welcome back, ${res.user.name}`);
    navigate(res.user.role === 'owner' ? '/admin' : '/play', { replace: true });
  };

  const doSetup = async (e) => {
    e.preventDefault();
    setSetupBusy(true);
    try {
      const res = await fetch(API_BASE + '/api/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: setupSecret.trim(), username: setupUser.trim().toLowerCase(), password: setupPass }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Setup failed');
      } else {
        setSetupDone(data.username);
        setSetupOpen(false);
        toast.success(`Owner account @${data.username} created — login now`);
      }
    } catch {
      toast.error('Could not reach the API — check VITE_API_URL');
    }
    setSetupBusy(false);
  };

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-head">
          <Logo size={52} withText={false} />
          <h1 style={{ fontSize: 24, marginTop: 10 }}>{siteName}</h1>
          <div className="login-tag">Toss. Win. Withdraw — 95% payout on every win.</div>
          <div style={{ marginTop: 10 }}>
            <span className="age-pill">
              <Icon name="shield" size={12} /> 18+ ONLY · PLAY RESPONSIBLY
            </span>
          </div>
        </div>

        <form onSubmit={submit}>
          <div className="field">
            <label className="label">User ID</label>
            <input
              className="input"
              placeholder="e.g. player123"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              autoCapitalize="none"
              autoComplete="username"
            />
          </div>
          <div className="field">
            <label className="label">Password</label>
            <div style={{ position: 'relative' }}>
              <input
                className="input"
                type={showPass ? 'text' : 'password'}
                placeholder="Your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                style={{ paddingRight: 44 }}
              />
              <button
                type="button"
                className="copy-btn"
                style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', width: 30, height: 30 }}
                onClick={() => setShowPass((s) => !s)}
                aria-label="Toggle password visibility"
              >
                <Icon name={showPass ? 'eye' : 'lock'} size={14} />
              </button>
            </div>
          </div>

          <label className="chk" style={{ margin: '4px 0 14px' }}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>
              I confirm I am <b>18 years or older</b>, that <b>online betting with real money is legal in my
              jurisdiction</b>, and I accept the <Link to="/terms" target="_blank">Terms &amp; Conditions</Link>.
            </span>
          </label>

          {error && (
            <div className="field-err mb12">
              <Icon name="alert" size={14} />
              {error}
            </div>
          )}

          <button className="btn btn-gold btn-lg btn-block" disabled={busy}>
            {busy ? <span className="spinner" /> : <Icon name="logout" size={16} />}
            {busy ? 'Checking…' : 'Login'}
          </button>
        </form>

        {MODE === 'local' ? (
          <details className="demo-creds">
            <summary>Demo accounts (for testing)</summary>
            <div className="cred-row">
              <span>Owner panel</span>
              <span className="flex">
                <code>owner</code>
                <code>Owner@123</code>
              </span>
            </div>
            <div className="cred-row">
              <span>Player (1,000 coins)</span>
              <span className="flex">
                <code>demo</code>
                <code>demo123</code>
              </span>
            </div>
            <div style={{ marginTop: 8, fontSize: 11, color: 'var(--faint)' }}>
              Real players get a temporary ID &amp; password from the owner after their first deposit is
              verified, and must change the password on first login.
            </div>
          </details>
        ) : (
          <>
            {setupDone && (
              <div className="note-box green mt12">
                <Icon name="check" size={15} />
                <span>
                  Owner account <b>@{setupDone}</b> created. Login with it above — you can then create player
                  accounts from the owner panel.
                </span>
              </div>
            )}
            <details className="demo-creds" open={setupOpen}>
              <summary onClick={(e) => { e.preventDefault(); setSetupOpen((s) => !s); }}>
                First-time owner setup (create the owner account)
              </summary>
              <form onSubmit={doSetup}>
                <div className="field">
                  <label className="label">Setup secret (BOOTSTRAP_SECRET)</label>
                  <input
                    className="input"
                    type="password"
                    placeholder="The secret you set with: wrangler secret put BOOTSTRAP_SECRET"
                    value={setupSecret}
                    onChange={(e) => setSetupSecret(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label">Owner User ID</label>
                  <input
                    className="input"
                    placeholder="e.g. admin"
                    value={setupUser}
                    onChange={(e) => setSetupUser(e.target.value)}
                    autoCapitalize="none"
                  />
                </div>
                <div className="field">
                  <label className="label">Owner password (min 8 characters)</label>
                  <input
                    className="input"
                    type="password"
                    placeholder="Choose a strong password"
                    value={setupPass}
                    onChange={(e) => setSetupPass(e.target.value)}
                    autoComplete="new-password"
                  />
                </div>
                <button className="btn btn-gold btn-block" disabled={setupBusy}>
                  {setupBusy ? <span className="spinner" /> : <Icon name="key" size={14} />}
                  Create owner account
                </button>
                <div style={{ marginTop: 8, fontSize: 11, color: 'var(--faint)' }}>
                  This works only once, only while no owner exists, and only with the secret configured on the
                  Cloudflare Worker. Players are created by the owner from the panel afterwards.
                </div>
              </form>
            </details>
          </>
        )}

        <div className="login-foot mt16">
          New player? Deposits are opened by the owner — <Link to="/terms">read how it works</Link>
          <div className="mt8">
            {MODE === 'local' ? (
              <>
                {activeUsers} player{activeUsers === 1 ? '' : 's'} on the platform ·
                <Link to="/terms" style={{ marginLeft: 6 }}>Terms &amp; Conditions</Link>
              </>
            ) : (
              <>
                Data stored securely in Cloudflare D1 ·
                <Link to="/terms" style={{ marginLeft: 6 }}>Terms &amp; Conditions</Link>
              </>
            )}
          </div>
        </div>
      </div>

      <div style={{ fontSize: 11.5, color: 'var(--faint)', textAlign: 'center', maxWidth: 400, lineHeight: 1.6 }}>
        Betting involves financial risk and can be addictive. This service is strictly for users in
        jurisdictions where online gambling is legal. If betting is prohibited where you live, you must not
        use this platform.
      </div>
    </div>
  );
}
