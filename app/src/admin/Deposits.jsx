import React, { useState } from 'react';
import { useDB, fmtCoins, fmtDateTime, approveDeposit, rejectDeposit } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, Modal, EmptyState, StatusBadge, SectionTitle, ProofImage } from '../components/ui';
import { downloadCSV } from '../store/csv';

const CSV = [
  ['ID', (r) => r.id],
  ['Time', (r) => r.createdAt],
  ['Player', (r) => r.username],
  ['Name', (r) => r.name],
  ['Amount', (r) => r.amount],
  ['UTR', (r) => r.txnRef],
  ['Paid from', (r) => r.payerAccount],
  ['Coins added', (r) => r.coinsAdded],
  ['Status', (r) => r.status],
  ['Note', (r) => r.note],
];

export default function Deposits() {
  const db = useDB();
  const toast = useToast();

  const [view, setView] = useState(null); // deposit being reviewed
  const [coins, setCoins] = useState('');
  const [rejecting, setRejecting] = useState(null); // deposit being rejected
  const [reason, setReason] = useState('');

  // other players who paid from the same account (account sharing) / same UTR
  const sharedWith = (d) => {
    const key = String(d.payerAccount || '').trim().toLowerCase();
    if (!key) return [];
    return [...new Set(db.deposits.filter((x) => x.userId !== d.userId && String(x.payerAccount || '').trim().toLowerCase() === key).map((x) => '@' + x.username))];
  };

  const pending = db.deposits.filter((d) => d.status === 'pending');
  const processed = db.deposits.filter((d) => d.status !== 'pending').slice(0, 30);

  const openReview = (d) => {
    setView(d);
    setCoins(String(d.amount));
  };

  const [busy, setBusy] = useState(false);

  const doApprove = async () => {
    if (busy) return;
    setBusy(true);
    const res = await approveDeposit(view.id, Number(coins));
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Credited ${fmtCoins(coins)} coins to @${view.username}`);
    setView(null);
  };

  const doReject = async () => {
    if (busy) return;
    setBusy(true);
    const res = await rejectDeposit(rejecting.id, reason);
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.info(`Deposit rejected — @${rejecting.username} was notified`);
    setRejecting(null);
    setReason('');
    setView(null);
  };

  return (
    <div>
      <div className="page-h">
        <div>
          <h2>Deposit Approvals</h2>
          <div className="sub">Verify the payment screenshot and UTR, then credit coins to the player's wallet.</div>
        </div>
        <div className="flex">
        {pending.length > 0 && <span className="badge badge-warn">{pending.length} pending</span>}
        <button className="btn btn-ghost btn-sm" disabled={!db.deposits.length} onClick={() => downloadCSV('deposits', CSV, db.deposits)}>
          <Icon name="deposit" size={14} /> Export CSV
        </button>
        </div>
      </div>

      {pending.length === 0 ? (
        <EmptyState icon="deposit" title="No pending deposits" sub="When players submit their payment proof, it lands here for your approval." />
      ) : (
        <div className="rows">
          {pending.map((d) => (
            <div className="row-card" key={d.id}>
              <ProofImage deposit={d} className="screenshot-thumb" onClick={() => openReview(d)} alt="proof" />
              <div className="row-main">
                <div className="row-title">
                  @{d.username} <span className="text-muted2">({d.name})</span>
                  <StatusBadge status={d.status} />
                </div>
                <div className="row-sub">
                  Paid ₹{fmtCoins(d.amount)} · UTR <b>{d.txnRef}</b>
                  <br />
                  Paid from: <b>{d.payerAccount || '— not given —'}</b>
                  {sharedWith(d).length > 0 && (
                    <span className="flag-chip bad">⚠ same account used by {sharedWith(d).join(', ')}</span>
                  )}
                  <br />
                  Submitted {fmtDateTime(d.createdAt)}
                </div>
              </div>
              <div className="row-side">
                <div className="row-actions" style={{ marginTop: 0 }}>
                  <button className="btn btn-green btn-sm" onClick={() => openReview(d)}>
                    <Icon name="check" size={13} /> Verify &amp; credit
                  </button>
                  <button
                    className="btn btn-ghost btn-sm"
                    style={{ color: 'var(--red)' }}
                    onClick={() => {
                      setRejecting(d);
                      setReason('');
                    }}
                  >
                    <Icon name="x" size={13} /> Reject
                  </button>
                </div>
              </div>
            </div>
          ))}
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
                  <th>Amount</th>
                  <th>UTR</th>
                  <th>Coins credited</th>
                  <th>Status</th>
                  <th>Processed</th>
                </tr>
              </thead>
              <tbody>
                {processed.map((d) => (
                  <tr key={d.id}>
                    <td>
                      @{d.username}
                      <div className="tbl-sub">{d.name}</div>
                    </td>
                    <td className="num">₹{fmtCoins(d.amount)}</td>
                    <td className="tbl-sub">{d.txnRef}</td>
                    <td className="num">{d.status === 'approved' ? fmtCoins(d.coinsAdded) : '—'}</td>
                    <td><StatusBadge status={d.status} /></td>
                    <td className="tbl-sub">{fmtDateTime(d.processedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* review modal */}
      <Modal open={!!view} onClose={() => setView(null)} title="Verify deposit" width={560}>
        {view && (
          <>
            <div className="flex-between mb12">
              <div>
                <div style={{ fontWeight: 700, fontFamily: 'var(--font-display)' }}>@{view.username}</div>
                <div className="tbl-sub">{view.name}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="row-amt">₹{fmtCoins(view.amount)}</div>
                <div className="tbl-sub">UTR {view.txnRef}</div>
              </div>
            </div>
            <div className="pay-row">
              <span className="pay-k">Paid from (player's own account)</span>
              <span className="pay-v">{view.payerAccount || '—'}</span>
            </div>
            {sharedWith(view).length > 0 && (
              <div className="note-box red mt12">
                <Icon name="alert" size={15} />
                <span>
                  <b>Account sharing?</b> The same paying account was used by {sharedWith(view).join(', ')}. Reject
                  and consider banning if this is not the same person.
                </span>
              </div>
            )}
            <ProofImage deposit={view} alt="Payment proof" style={{ width: '100%', borderRadius: 12, border: '1px solid var(--line)' }} />
            <div className="note-box gold mt12">
              <Icon name="alert" size={15} />
              <span>
                Cross-check the screenshot against your own UPI transaction history before crediting. Check
                amount, UTR and that it is not an edited/recycled image.
              </span>
            </div>
            <div className="field mt12">
              <label className="label">Coins to credit to wallet</label>
              <input className="input" type="number" min="1" value={coins} onChange={(e) => setCoins(e.target.value)} />
              <div className="field-hint">Player claimed ₹{fmtCoins(view.amount)} (1 coin = ₹1). Adjust only if the owner agreement allows bonuses.</div>
            </div>
            <div className="modal-foot" style={{ padding: '8px 0 4px' }}>
              <button className="btn btn-ghost" onClick={() => setView(null)}>Close</button>
              <button className="btn btn-green" onClick={doApprove} disabled={busy}>
                <Icon name="check" size={15} /> Approve &amp; credit {coins ? fmtCoins(coins) : ''} coins
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* reject modal */}
      <Modal open={!!rejecting} onClose={() => setRejecting(null)} title="Reject deposit">
        {rejecting && (
          <>
            <div className="note-box red mb12">
              <Icon name="alert" size={15} />
              <span>
                Rejecting the ₹{fmtCoins(rejecting.amount)} deposit from <b>@{rejecting.username}</b> (UTR {rejecting.txnRef}). No coins will be added.
              </span>
            </div>
            <div className="field">
              <label className="label">Reason (visible to the player)</label>
              <input className="input" placeholder="e.g. payment not received / invalid screenshot" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <div className="modal-foot" style={{ padding: 0 }}>
              <button className="btn btn-ghost" onClick={() => setRejecting(null)}>Cancel</button>
              <button className="btn btn-red" onClick={doReject} disabled={busy}>
                <Icon name="x" size={15} /> Reject deposit
              </button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
