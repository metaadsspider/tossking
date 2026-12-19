import React, { useRef, useState } from 'react';
import { useDB, fmtCoins, fmtDateTime, requestDeposit } from '../store/db';
import { useOutletContext } from 'react-router-dom';
import { useToast } from '../store/toast';
import { Icon, SectionTitle, EmptyState, StatusBadge, CopyBtn, Modal, ProofImage } from '../components/ui';

const QUICK = [100, 200, 500, 1000];

async function compressImage(file) {
  const dataUrl = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = dataUrl;
  });
  const maxW = 1000;
  const scale = Math.min(1, maxW / img.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // JPEG has no alpha: avoid black backgrounds on transparent PNGs
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.72);
}

export default function Deposit() {
  const { user } = useOutletContext();
  const db = useDB();
  const toast = useToast();
  const fileRef = useRef(null);

  const s = db.settings;
  const u = db.users.find((x) => x.id === user.id) || user;
  const myDeposits = db.deposits.filter((d) => d.userId === user.id);

  const [amount, setAmount] = useState('');
  const [txnRef, setTxnRef] = useState('');
  const [payerAccount, setPayerAccount] = useState('');
  const [shot, setShot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [viewShot, setViewShot] = useState(null);

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith('image/')) {
      toast.error('Please upload an image file (screenshot)');
      return;
    }
    if (f.size > 6 * 1024 * 1024) {
      toast.error('Image too large (max 6 MB)');
      return;
    }
    try {
      const compressed = await compressImage(f);
      setShot(compressed);
    } catch {
      toast.error('Could not read that image — try another screenshot');
    }
    e.target.value = '';
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = await requestDeposit(user.id, { amount: Number(amount), txnRef, screenshot: shot, payerAccount });
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Deposit request sent — the owner will verify and credit your coins');
    setAmount('');
    setTxnRef('');
    setPayerAccount('');
    setShot(null);
  };

  const pending = myDeposits.filter((d) => d.status === 'pending').length;

  return (
    <div>
      <div className="note-box gold">
        <Icon name="info" size={16} />
        <span>
          <b>How deposits work:</b> pay to the owner's UPI below, then submit the amount, UTR and payment
          screenshot here. After the owner verifies, coins are added to your wallet. 1 coin = ₹1.
        </span>
      </div>

      <div className="note-box red mt12">
        <Icon name="alert" size={15} />
        <span>
          <b>Strict rules:</b> pay only from <b>your own</b> UPI / bank account (no third-party payments), use the
          same account for withdrawals, never share an account between IDs, and upload only <b>real, unedited</b>{' '}
          screenshots. Fake proof = <b>permanent ban</b>.
        </span>
      </div>

      {/* payment details */}
      <div className="card mt16">
        <div className="card-t">
          <Icon name="wallet" size={16} /> Pay to this official UPI
        </div>
        <div className="pay-row">
          <span className="pay-k">UPI ID</span>
          <span className="pay-v">
            {s.upiId}
            <CopyBtn text={s.upiId} label="UPI ID" />
          </span>
        </div>
        <div className="pay-row">
          <span className="pay-k">UPI holder name</span>
          <span className="pay-v">{s.upiName}</span>
        </div>
        {s.upiNumber && (
          <div className="pay-row">
            <span className="pay-k">UPI number</span>
            <span className="pay-v">
              {s.upiNumber}
              <CopyBtn text={s.upiNumber} label="UPI number" />
            </span>
          </div>
        )}
        <div className="pay-row">
          <span className="pay-k">Minimum deposit</span>
          <span className="pay-v">₹{s.minDeposit}</span>
        </div>
        <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 10, lineHeight: 1.6 }}>
          {s.supportNote}
        </p>
      </div>

      {/* submit form */}
      <div className="card">
        <div className="card-t">
          <Icon name="send" size={16} /> Submit payment proof
        </div>
        <form onSubmit={submit}>
          <div className="field">
            <label className="label">Amount you paid (₹ = coins)</label>
            <input
              className="input"
              type="number"
              min="1"
              placeholder={`e.g. ${s.minDeposit}`}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <div className="chip-row mt8">
              {QUICK.map((q) => (
                <button key={q} type="button" className={`chip ${Number(amount) === q ? 'active' : ''}`} onClick={() => setAmount(String(q))}>
                  ₹{q}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label className="label">UTR / Transaction ID</label>
            <input
              className="input"
              placeholder="e.g. 4153XXXXXX21 (from GPay/PhonePe/Paytm)"
              value={txnRef}
              onChange={(e) => setTxnRef(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="label">Your UPI ID / account you PAID FROM</label>
            <input
              className="input"
              placeholder="yourname@upi — must be your own account"
              value={payerAccount}
              onChange={(e) => setPayerAccount(e.target.value)}
              autoCapitalize="none"
            />
            <div className="field-hint">Withdrawals will be paid back to this same account.</div>
          </div>

          <div className="field">
            <label className="label">Payment screenshot</label>
            <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onFile} />
            <div
              className={`upload-zone ${shot ? 'has-img' : ''}`}
              onClick={() => fileRef.current?.click()}
              role="button"
            >
              {shot ? (
                <>
                  <img src={shot} alt="Payment screenshot" className="upload-preview" />
                  <div className="upload-hint flex" style={{ justifyContent: 'center', gap: 6 }}>
                    <Icon name="image" size={13} /> Attached — tap to replace
                  </div>
                </>
              ) : (
                <>
                  <div className="empty-ic" style={{ width: 46, height: 46 }}>
                    <Icon name="camera" size={22} />
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 13.5, marginTop: 8 }}>Tap to attach screenshot</div>
                  <div className="upload-hint">PNG / JPG from your payment app — required for verification</div>
                </>
              )}
            </div>
          </div>

          <button className="btn btn-gold btn-block btn-lg" disabled={busy}>
            {busy ? <span className="spinner" /> : <Icon name="send" size={16} />}
            Send to owner for approval
          </button>
        </form>
      </div>

      {/* my requests */}
      <SectionTitle icon="history">My deposit requests {pending > 0 && <span className="badge badge-warn" style={{ marginLeft: 8 }}>{pending} pending</span>}</SectionTitle>
      {myDeposits.length === 0 ? (
        <EmptyState icon="deposit" title="No deposits yet" sub="After your first payment is verified, the owner will create your wallet and credit the coins." />
      ) : (
        <div className="rows">
          {myDeposits.map((d) => (
            <div className="row-card" key={d.id}>
              {d.hasScreenshot || d.screenshot ? (
                <ProofImage deposit={d} className="screenshot-thumb" onClick={() => setViewShot(d)} alt="proof" />
              ) : (
                <span className="term-ic"><Icon name="image" size={18} /></span>
              )}
              <div className="row-main">
                <div className="row-title">
                  ₹{fmtCoins(d.amount)} <StatusBadge status={d.status} />
                </div>
                <div className="row-sub">
                  UTR: {d.txnRef}
                  <br />
                  Sent {fmtDateTime(d.createdAt)}
                  {d.note && <> · <span className="text-lose">Owner: {d.note}</span></>}
                </div>
              </div>
              <div className="row-side">
                {d.status === 'approved' ? (
                  <div className="row-amt text-win">+{fmtCoins(d.coinsAdded)} coins</div>
                ) : d.status === 'pending' ? (
                  <div className="row-sub">waiting for owner…</div>
                ) : (
                  <div className="row-amt text-lose">rejected</div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={!!viewShot} onClose={() => setViewShot(null)} title="Payment screenshot">
        {viewShot && (
          <div style={{ textAlign: 'center' }}>
            <ProofImage deposit={viewShot} alt="Payment proof" style={{ maxWidth: '100%', borderRadius: 12 }} />
            <div className="text-muted2 mt12" style={{ fontSize: 13 }}>
              {viewShot.name} (@{viewShot.username}) · ₹{fmtCoins(viewShot.amount)} · UTR {viewShot.txnRef}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
