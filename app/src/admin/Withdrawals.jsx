import React, { useState } from 'react';
import { useDB, fmtCoins, fmtDateTime, approveWithdrawal, rejectWithdrawal } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, Modal, EmptyState, StatusBadge, CopyBtn, SectionTitle } from '../components/ui';
import { downloadCSV } from '../store/csv';

const CSV = [
  ['ID', (r) => r.id],
  ['Time', (r) => r.createdAt],
  ['Player', (r) => r.username],
  ['Account name', (r) => r.accountName],
  ['Amount', (r) => r.amount],
  ['Method', (r) => r.method],
  ['Status', (r) => r.status],
  ['Note', (r) => r.note],
];

export default function Withdrawals() {
  const db = useDB();
  const toast = useToast();

  const [pay, setPay] = useState(null); // withdrawal being approved
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState('');

  const pending = db.withdrawals.filter((w) => w.status === 'pending');
  const processed = db.withdrawals.filter((w) => w.status !== 'pending').slice(0, 30);

  const userOf = (w) => db.users.find((u) => u.id === w.userId);

  // Rule: withdrawal account must be the same account the player deposited from
  const accountCheck = (w) => {
    const paid = db.deposits.filter((d) => d.userId === w.userId && d.status === 'approved');
    if (paid.length === 0) return { tone: 'warn', text: 'No approved deposit yet' };
    const payers = [...new Set(paid.map((d) => String(d.payerAccount || '').trim().toLowerCase()).filter(Boolean))];
    if (w.method === 'bank') return { tone: 'warn', text: `Bank payout — verify holder name matches. Deposited from: ${payers.join(', ') || '—'}` };
    if (payers.includes(String(w.upiId).trim().toLowerCase())) return { tone: 'ok', text: 'Same account as deposit ✓' };
    return { tone: 'bad', text: `⚠ Different from deposit account (${payers.join(', ') || '—'})` };
  };
  const sharedPayout = (w) =>
    db.withdrawals.filter((x) => x.userId !== w.userId && w.method === 'upi' && x.method === 'upi' && x.upiId.toLowerCase() === w.upiId.toLowerCase());

  const [busy, setBusy] = useState(false);

  const doApprove = async () => {
    if (busy) return;
    setBusy(true);
    const res = await approveWithdrawal(pay.id);
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Marked ₹${fmtCoins(pay.amount)} paid to @${pay.username}`);
    setPay(null);
  };

  const doReject = async () => {
    if (busy) return;
    setBusy(true);
    const res = await rejectWithdrawal(rejecting.id, reason);
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.info(`Withdrawal rejected — ${fmtCoins(rejecting.amount)} coins refunded to @${rejecting.username}`);
    setRejecting(null);
    setReason('');
  };

  return (
    <div>
      <div className="page-h">
        <div>
          <h2>Withdrawal Payouts</h2>
          <div className="sub">Coins were already held from wallets. Pay out and mark as paid, or reject to refund.</div>
        </div>
        <div className="flex">
        {pending.length > 0 && <span className="badge badge-warn">{pending.length} pending</span>}
        <button className="btn btn-ghost btn-sm" disabled={!db.withdrawals.length} onClick={() => downloadCSV('withdrawals', CSV, db.withdrawals)}>
          <Icon name="deposit" size={14} /> Export CSV
        </button>
        </div>
      </div>

      {pending.length === 0 ? (
        <EmptyState icon="withdraw" title="No pending withdrawals" sub="Player withdrawal requests with their payment details will appear here." />
      ) : (
        <div className="rows">
          {pending.map((w) => {
            const u = userOf(w);
            return (
              <div className="row-card" key={w.id}>
                <span className="term-ic">
                  <Icon name={w.method === 'upi' ? 'withdraw' : 'bank'} size={19} />
                </span>
                <div className="row-main">
                  <div className="row-title">
                    @{w.username} <span className="text-muted2">({w.name})</span>
                    <StatusBadge status={w.status} />
                    <span className="row-amt" style={{ color: 'var(--gold-2)' }}>{fmtCoins(w.amount)} coins</span>
                  </div>
                  <div className="row-sub">
                    {w.method === 'upi' ? (
                      <>
                        UPI: <b>{w.upiId}</b>
                      </>
                    ) : (
                      <>
                        {w.bankName || 'Bank'} · A/C <b>{w.accountNumber}</b> · IFSC <b>{w.ifsc}</b>
                      </>
                    )}
                    <br />
                    Holder: {w.accountName} · Wallet now: {fmtCoins(u?.balance ?? 0)} · Requested {fmtDateTime(w.createdAt)}
                    <br />
                    <span className={`flag-chip ${accountCheck(w).tone}`}>{accountCheck(w).text}</span>
                    {sharedPayout(w).length > 0 && (
                      <span className="flag-chip bad">⚠ also used by @{sharedPayout(w)[0].username}</span>
                    )}
                  </div>
                </div>
                <div className="row-side">
                  <div className="row-actions" style={{ marginTop: 0 }}>
                    <button className="btn btn-green btn-sm" onClick={() => setPay(w)}>
                      <Icon name="check" size={13} /> Mark paid
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--red)' }}
                      onClick={() => {
                        setRejecting(w);
                        setReason('');
                      }}
                    >
                      <Icon name="x" size={13} /> Reject &amp; refund
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {processed.length > 0 && (
        <>
          <SectionTitle icon="history">Processed history</SectionTitle>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Coins</th>
                  <th>Destination</th>
                  <th>Status</th>
                  <th>Requested</th>
                  <th>Processed</th>
                </tr>
              </thead>
              <tbody>
                {processed.map((w) => (
                  <tr key={w.id}>
                    <td>
                      @{w.username}
                      <div className="tbl-sub">{w.name}</div>
                    </td>
                    <td className="num">{fmtCoins(w.amount)}</td>
                    <td className="tbl-sub">{w.method === 'upi' ? w.upiId : `${w.bankName} · xxx${String(w.accountNumber).slice(-4)}`}</td>
                    <td><StatusBadge status={w.status} /></td>
                    <td className="tbl-sub">{fmtDateTime(w.createdAt)}</td>
                    <td className="tbl-sub">{fmtDateTime(w.processedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* confirm payout */}
      <Modal open={!!pay} onClose={() => setPay(null)} title="Confirm payout">
        {pay && (
          <>
            <div className="pay-row">
              <span className="pay-k">Player</span>
              <span className="pay-v">@{pay.username}</span>
            </div>
            <div className="pay-row">
              <span className="pay-k">Amount to pay</span>
              <span className="pay-v">₹{fmtCoins(pay.amount)} ({fmtCoins(pay.amount)} coins)</span>
            </div>
            <div className="pay-row">
              <span className="pay-k">{pay.method === 'upi' ? 'UPI ID' : 'Bank account'}</span>
              <span className="pay-v">
                {pay.method === 'upi' ? pay.upiId : `${pay.accountNumber} · ${pay.ifsc}`}
                <CopyBtn text={pay.method === 'upi' ? pay.upiId : `${pay.accountNumber} ${pay.ifsc} ${pay.bankName}`} />
              </span>
            </div>
            <div className="pay-row">
              <span className="pay-k">Holder</span>
              <span className="pay-v">{pay.accountName}</span>
            </div>
            <div className="note-box gold mt12">
              <Icon name="alert" size={15} />
              <span>
                Send the payment from your own UPI/bank, then mark as paid. Rejecting instead will refund the
                held coins back to the player's wallet.
              </span>
            </div>
            <div className="modal-foot" style={{ padding: '12px 0 4px' }}>
              <button className="btn btn-ghost" onClick={() => setPay(null)}>Cancel</button>
              <button className="btn btn-green" onClick={doApprove} disabled={busy}>
                <Icon name="check" size={15} /> I have paid ₹{fmtCoins(pay.amount)}
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* reject */}
      <Modal open={!!rejecting} onClose={() => setRejecting(null)} title="Reject withdrawal">
        {rejecting && (
          <>
            <div className="note-box red mb12">
              <Icon name="alert" size={15} />
              <span>
                Rejecting the {fmtCoins(rejecting.amount)}-coin withdrawal of <b>@{rejecting.username}</b>. The
                held coins will be <b>refunded to their wallet</b> automatically.
              </span>
            </div>
            <div className="field">
              <label className="label">Reason (visible to the player)</label>
              <input className="input" placeholder="e.g. account details mismatch" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <div className="modal-foot" style={{ padding: 0 }}>
              <button className="btn btn-ghost" onClick={() => setRejecting(null)}>Cancel</button>
              <button className="btn btn-red" onClick={doReject} disabled={busy}>
                <Icon name="x" size={15} /> Reject &amp; refund
              </button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
