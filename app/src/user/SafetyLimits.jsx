import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useDB, fmtCoins, fmtDateTime, getLimits, lostToday, setLossLimit, startBreak } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, Modal, SectionTitle } from '../components/ui';
import SupportLink from '../components/SupportLink';

const BREAKS = [
  { days: 1, label: '24 hours' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 180, label: '6 months' },
];

export default function SafetyLimits({ user }) {
  const db = useDB();
  const toast = useToast();
  const { lossLimit, nextLimit, nextLimitAt, breakUntil } = getLimits(user);
  const lost = lostToday(db, user.id);
  const [value, setValue] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  const save = async (n) => {
    setBusy(true);
    const res = await setLossLimit(user.id, n);
    setBusy(false);
    if (res.error) return toast.error(res.error);
    setValue('');
    toast.success(res.delayed ? 'Saved. This change starts in 24 hours' : 'Daily loss limit is now active');
  };

  const takeBreak = async () => {
    setBusy(true);
    const res = await startBreak(user.id, confirm.days);
    setBusy(false);
    setConfirm(null);
    if (res.error) return toast.error(res.error);
    toast.info('Your break has started');
  };

  return (
    <>
      <SectionTitle icon="shield">Stay in control</SectionTitle>
      <div className="card">
        <div className="card-t">Daily loss limit</div>
        {lossLimit > 0 ? (
          <div className="mb12">
            <div className="flex-between limit-line">
              <span>Lost in the last 24 hours</span>
              <b>{fmtCoins(lost)} of {fmtCoins(lossLimit)}</b>
            </div>
            <progress className="limit-bar" max={lossLimit} value={Math.min(lost, lossLimit)} />
          </div>
        ) : (
          <p className="logo-help">No limit set. Bets stop once your losses over 24 hours reach the amount you choose.</p>
        )}
        {nextLimitAt && (
          <div className="note-box gold mb12">
            <Icon name="clock" size={15} />
            <span>Changes to <b>{nextLimit ? `${fmtCoins(nextLimit)} coins` : 'no limit'}</b> on {fmtDateTime(nextLimitAt)}.</span>
          </div>
        )}
        <form
          className="bet-amount-row"
          onSubmit={(e) => { e.preventDefault(); const n = Number(value); if (n > 0) save(n); else toast.error('Enter an amount above 0'); }}
        >
          <input className="input" type="number" min="1" step="1" placeholder="Coins per 24 hours" aria-label="Daily loss limit in coins" value={value} onChange={(e) => setValue(e.target.value)} />
          <button className="btn btn-gold" disabled={busy || !value}>Set limit</button>
        </form>
        <div className="flex-between mt8">
          <span className="field-hint" style={{ margin: 0 }}>Lowering is instant. Raising or removing takes 24 hours.</span>
          {lossLimit > 0 && nextLimit !== 0 && (
            <button type="button" className="btn btn-ghost btn-xs" disabled={busy} onClick={() => save(0)}>Remove limit</button>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-t">Take a break</div>
        <p className="logo-help">
          {breakUntil
            ? <>You are on a break until <b>{fmtDateTime(breakUntil)}</b>. You can make it longer, not shorter.</>
            : 'Pause bets and deposits for a set time. It cannot be undone early. Withdrawals stay open.'}
        </p>
        <div className="chip-row">
          {BREAKS.map((b) => (
            <button key={b.days} type="button" className="chip" onClick={() => setConfirm(b)}>{b.label}</button>
          ))}
        </div>
        <div className="field-hint mt12">
          Betting should never be a way to earn money.{' '}
          {db.settings.supportContact && <>Need help? Contact <SupportLink value={db.settings.supportContact} />. </>}
          <Link to="/terms" target="_blank">Rules &amp; Terms</Link>
        </div>
      </div>

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={`Take a ${confirm?.label} break?`}>
        <p className="logo-help">You will not be able to bet or deposit until it ends, and it cannot be cancelled early. You can still withdraw.</p>
        <div className="modal-foot" style={{ padding: '0 0 14px' }}>
          <button className="btn btn-ghost" onClick={() => setConfirm(null)}>Keep playing</button>
          <button className="btn btn-gold" disabled={busy} onClick={takeBreak}>Start break</button>
        </div>
      </Modal>
    </>
  );
}
