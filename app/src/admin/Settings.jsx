import React, { useState } from 'react';
import { useDB, saveSettings, resetAllData, fmtCoins, MODE } from '../store/db';
import { useToast } from '../store/toast';
import { useAuth } from '../store/auth';
import { useNavigate } from 'react-router-dom';
import { Icon, Modal } from '../components/ui';
import LogoCard from './LogoCard';

export default function Settings() {
  const db = useDB();
  const toast = useToast();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const s = db.settings;

  const [form, setForm] = useState({ ...s });
  const [confirmReset, setConfirmReset] = useState(false);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    const patch = {
      siteName: String(form.siteName || '').trim() || 'TossKing',
      tagline: String(form.tagline || '').trim(),
      announcement: String(form.announcement || '').trim(),
      supportContact: String(form.supportContact || '').trim(),
      showSiteName: String(form.showSiteName) === '0' ? '0' : '1',
      upiId: String(form.upiId || '').trim(),
      upiName: String(form.upiName || '').trim(),
      upiNumber: String(form.upiNumber || '').trim(),
      supportNote: String(form.supportNote || '').trim(),
      minDeposit: Math.max(1, Math.floor(Number(form.minDeposit) || 1)),
      minWithdraw: Math.max(1, Math.floor(Number(form.minWithdraw) || 1)),
      maxWithdraw: Math.max(1, Math.floor(Number(form.maxWithdraw) || 1)),
      minBet: Math.max(1, Math.floor(Number(form.minBet) || 1)),
      maxBet: Math.max(1, Math.floor(Number(form.maxBet) || 1)),
      payoutRate: Math.min(100, Math.max(50, Math.floor(Number(form.payoutRate) || 95))),
      blockedCountries: String(form.blockedCountries || '').trim(),
      allowedCountries: String(form.allowedCountries || '').trim(),
    };
    if (patch.minBet > patch.maxBet) {
      toast.error('Minimum bet cannot be higher than the maximum bet');
      return;
    }
    if (patch.minWithdraw > patch.maxWithdraw) {
      toast.error('Minimum withdrawal cannot be higher than the maximum withdrawal');
      return;
    }
    const res = await saveSettings(patch);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Settings saved — players see the new values immediately');
  };

  const num = (k) => String(form[k] ?? '');

  return (
    <div>
      <div className="page-h">
        <div>
          <h2>Logo &amp; Settings</h2>
          <div className="sub">Your logo and site name, messages to players, payment details and limits.</div>
        </div>
      </div>

      <LogoCard />

      <form onSubmit={save} style={{ marginTop: 14 }}>
        <div className="card">
          <div className="card-t">
            <Icon name="edit" size={16} /> Site name &amp; messages
          </div>
          <div className="form-row">
            <div className="field">
              <label className="label" htmlFor="set-name">Site name</label>
              <input id="set-name" className="input" maxLength={80} value={form.siteName} onChange={set('siteName')} />
              <label className="chk mt8">
                <input
                  type="checkbox"
                  checked={String(form.showSiteName) !== '0'}
                  onChange={(e) => setForm((f) => ({ ...f, showSiteName: e.target.checked ? '1' : '0' }))}
                />
                <span>Show the name next to an uploaded logo</span>
              </label>
            </div>
            <div className="field">
              <label className="label" htmlFor="set-tag">Login page tagline</label>
              <input id="set-tag" className="input" maxLength={80} placeholder="Call the toss." value={form.tagline || ''} onChange={set('tagline')} />
            </div>
          </div>
          <div className="field">
            <label className="label" htmlFor="set-ann">Announcement to players</label>
            <input id="set-ann" className="input" maxLength={240} placeholder="Leave empty to hide the banner" value={form.announcement || ''} onChange={set('announcement')} />
          </div>
          <div className="field">
            <label className="label" htmlFor="set-sup">Support contact</label>
            <input id="set-sup" className="input" maxLength={120} placeholder="https:// link, email or phone number" value={form.supportContact || ''} onChange={set('supportContact')} />
            <div className="field-hint">Shown on the login and account pages.</div>
          </div>
        </div>

        <div className="card">
          <div className="card-t">
            <Icon name="wallet" size={16} /> Deposit payment details (visible to players)
          </div>
          <div className="field">
            <label className="label">UPI ID</label>
            <input className="input" placeholder="yourname@ybl" value={form.upiId} onChange={set('upiId')} />
          </div>
          <div className="form-row">
            <div className="field">
              <label className="label">UPI holder name</label>
              <input className="input" value={form.upiName} onChange={set('upiName')} />
            </div>
            <div className="field">
              <label className="label">UPI number (optional)</label>
              <input className="input" value={form.upiNumber} onChange={set('upiNumber')} />
            </div>
          </div>
          <div className="field">
            <label className="label">Deposit instructions (shown on Deposit page)</label>
            <textarea className="input" rows="3" value={form.supportNote} onChange={set('supportNote')} />
          </div>
        </div>

        <div className="card">
          <div className="card-t">
            <Icon name="sliders" size={16} /> Limits &amp; payout
          </div>
          <div className="grid2">
            <div className="field">
              <label className="label">Minimum deposit (₹)</label>
              <input className="input" type="number" min="1" value={num('minDeposit')} onChange={set('minDeposit')} />
            </div>
            <div className="field">
              <label className="label">Minimum bet (coins)</label>
              <input className="input" type="number" min="1" value={num('minBet')} onChange={set('minBet')} />
            </div>
            <div className="field">
              <label className="label">Maximum bet (coins)</label>
              <input className="input" type="number" min="1" value={num('maxBet')} onChange={set('maxBet')} />
            </div>
            <div className="field">
              <label className="label">Minimum withdrawal (coins)</label>
              <input className="input" type="number" min="1" value={num('minWithdraw')} onChange={set('minWithdraw')} />
            </div>
            <div className="field">
              <label className="label">Maximum withdrawal (coins)</label>
              <input className="input" type="number" min="1" value={num('maxWithdraw')} onChange={set('maxWithdraw')} />
            </div>
            <div className="field">
              <label className="label">Payout rate (%) — win multiplier</label>
              <input className="input" type="number" min="50" max="100" value={num('payoutRate')} onChange={set('payoutRate')} />
              <div className="field-hint">
                95% → Coin Toss pays 1.95× stake, Lucky Dice pays 5.70×. The house keeps {100 - (Math.floor(Number(form.payoutRate) || 95))}%.
              </div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-t">
            <Icon name="shield" size={16} /> Country rule
          </div>
          <div className="note-box mb12">
            <Icon name="info" size={15} />
            <span>
              Players are checked on login, bets, deposits and withdrawals using Cloudflare's country lookup
              (cloud mode). The owner is never blocked. Use 2-letter codes separated by commas (e.g. <b>US, GB, PK</b>).
            </span>
          </div>
          <div className="grid2">
            <div className="field">
              <label className="label">Blocked countries</label>
              <input className="input" placeholder="e.g. US, GB" value={form.blockedCountries || ''} onChange={set('blockedCountries')} />
              <div className="field-hint">Players from these countries cannot log in or play.</div>
            </div>
            <div className="field">
              <label className="label">Allowed countries only (optional)</label>
              <input className="input" placeholder="leave empty = all except blocked" value={form.allowedCountries || ''} onChange={set('allowedCountries')} />
              <div className="field-hint">If filled, ONLY these countries can use the platform.</div>
            </div>
          </div>
        </div>

        <button className="btn btn-gold btn-lg">
          <Icon name="check" size={16} /> Save settings
        </button>
      </form>

      {MODE === 'local' ? (
        <div className="card" style={{ borderColor: 'rgba(255,95,95,0.35)', marginTop: 18 }}>
          <div className="card-t" style={{ color: 'var(--red)' }}>
            <Icon name="alert" size={16} /> Danger zone (demo only)
          </div>
          <p className="text-muted2" style={{ fontSize: 13, lineHeight: 1.6, marginBottom: 12 }}>
            Reset wipes every account, wallet, deposit, withdrawal and bet in this browser and restores the
            default demo data (owner + demo player). Use only while testing. In cloud mode your data lives in
            Cloudflare D1 and is never wiped from here.
          </p>
          <button className="btn btn-red btn-sm" onClick={() => setConfirmReset(true)}>
            <Icon name="refresh" size={13} /> Reset all demo data
          </button>
        </div>
      ) : (
        <div className="note-box mt18" style={{ marginTop: 18 }}>
          <Icon name="shield" size={16} />
          <span>
            You are in <b>cloud mode</b> — all data is stored in your Cloudflare D1 database. These settings
            update the live platform for every player within seconds.
          </span>
        </div>
      )}

      <Modal open={confirmReset} onClose={() => setConfirmReset(false)} title="Reset all data?">
        <div className="note-box red mb12">
          <Icon name="alert" size={15} />
          <span>
            This permanently deletes all {db.users.filter((u) => u.role === 'user').length} player accounts,{' '}
            {fmtCoins(db.users.filter((u) => u.role === 'user').reduce((t, u) => t + u.balance, 0))} coins in
            wallets, all bets and all deposit/withdrawal records in this browser. This cannot be undone.
          </span>
        </div>
        <div className="modal-foot" style={{ padding: 0 }}>
          <button className="btn btn-ghost" onClick={() => setConfirmReset(false)}>Cancel</button>
          <button
            className="btn btn-red"
            onClick={() => {
              resetAllData();
              setConfirmReset(false);
              logout(); // the old session no longer matches the reset data
              navigate('/login', { replace: true });
              toast.info('All data reset to defaults — please log in again');
            }}
          >
            <Icon name="refresh" size={14} /> Yes, reset everything
          </button>
        </div>
      </Modal>
    </div>
  );
}
