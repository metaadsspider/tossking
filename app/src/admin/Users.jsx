import React, { useMemo, useState } from 'react';
import { useDB, fmtCoins, fmtDateTime, createUser, resetPassword, adjustBalance, setUserStatus, getUserStats, needsSetup, resetWithdrawPassword, resetPayoutAccount } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, Modal, EmptyState, StatusBadge, CopyBtn, SectionTitle } from '../components/ui';
import { downloadCSV } from '../store/csv';

const CSV = [
  ['ID', (r) => r.id],
  ['Player', (r) => r.username],
  ['Name', (r) => r.name],
  ['Balance', (r) => r.balance],
  ['Status', (r) => r.status],
  ['Break until', (r) => r.limits?.breakUntil || ''],
  ['Created', (r) => r.createdAt],
];

export default function Users() {
  const db = useDB();
  const toast = useToast();

  const [q, setQ] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newCoins, setNewCoins] = useState('');
  const [created, setCreated] = useState(null); // {user, tempPassword}
  const [adjUser, setAdjUser] = useState(null);
  const [adjMode, setAdjMode] = useState('+');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjNote, setAdjNote] = useState('');
  const [resetCreds, setResetCreds] = useState(null); // {username, tempPassword}

  const players = useMemo(
    () =>
      db.users
        .filter((u) => u.role === 'user')
        .filter((u) => !q || u.username.toLowerCase().includes(q.toLowerCase()) || (u.name || '').toLowerCase().includes(q.toLowerCase())),
    [db, q]
  );

  const doCreate = async (e) => {
    e.preventDefault();
    const res = await createUser({ name: newName, username: newUsername, initialCoins: Number(newCoins) || 0 });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setCreated(res);
    setCreateOpen(false);
    setNewName('');
    setNewUsername('');
    setNewCoins('');
  };

  const doReset = async (u) => {
    const res = await resetPassword(u.id);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setResetCreds({ username: u.username, tempPassword: res.tempPassword });
  };

  const doAdjust = async (e) => {
    e.preventDefault();
    if (!adjUser) return;
    const delta = (adjMode === '+' ? 1 : -1) * (Math.floor(Number(adjAmount)) || 0);
    const res = await adjustBalance(adjUser.id, delta, adjNote);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Balance updated for @${adjUser.username}`);
    setAdjUser(null);
    setAdjAmount('');
    setAdjNote('');
  };

  const doSuspend = async (u) => {
    const reason = window.prompt(`Ban @${u.username}? They are signed out at once and cannot log in.\nReason (optional, e.g. fake screenshot):`);
    if (reason === null) return; // cancelled
    const res = await setUserStatus(u.id, 'suspended', reason);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.info(`@${u.username} banned / suspended`);
  };

  const doResetW = async (u) => {
    if (!window.confirm(`Reset the WITHDRAWAL password of @${u.username}? They must set a new one before withdrawing.`)) return;
    const res = await resetWithdrawPassword(u.id);
    if (res.error) return toast.error(res.error);
    toast.success(`@${u.username} must set a new withdrawal password`);
  };

  const doResetPayout = async (u) => {
    if (!window.confirm(`Unlock the payout account (${u.payoutAccount || 'none'}) of @${u.username}? Only do this after verifying the reason.`)) return;
    const res = await resetPayoutAccount(u.id);
    if (res.error) return toast.error(res.error);
    toast.success(`Payout account of @${u.username} unlocked`);
  };

  const doActivate = async (u) => {
    const res = await setUserStatus(u.id, 'active');
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`@${u.username} re-activated`);
  };

  return (
    <div>
      <div className="page-h">
        <div>
          <h2>Users &amp; Balances</h2>
          <div className="sub">All player wallets are visible here. Create accounts and issue temporary passwords.</div>
        </div>
        <div className="flex">
        <button className="btn btn-ghost btn-sm" disabled={!db.users.length} onClick={() => downloadCSV('players', CSV, db.users.filter((u) => u.role === 'user'))}>
          <Icon name="deposit" size={14} /> Export CSV
        </button>
        <button className="btn btn-gold btn-sm" onClick={() => setCreateOpen(true)}>
          <Icon name="plus" size={14} /> Create user
        </button>
        </div>
      </div>

      <div style={{ position: 'relative', marginBottom: 14 }}>
        <input className="input" placeholder="Search by User ID or name…" value={q} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 40 }} />
        <div style={{ position: 'absolute', left: 13, top: 13, color: 'var(--muted)' }}>
          <Icon name="search" size={16} />
        </div>
      </div>

      {players.length === 0 ? (
        <EmptyState icon="users" title="No players yet" sub="Use “Create user” to open a player account with a temporary ID & password after their first deposit." />
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>User</th>
                <th>Balance (coins)</th>
                <th>Bets</th>
                <th>Win rate</th>
                <th>Status</th>
                <th>Created</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {players.map((u) => {
                const st = getUserStats(db, u.id);
                const wr = st.count ? Math.round((st.wins / st.count) * 100) : null;
                return (
                  <tr key={u.id}>
                    <td>
                      <div style={{ fontWeight: 700 }}>@{u.username}</div>
                      <div className="tbl-sub">{u.name}</div>
                      <div>
                        {needsSetup(u) ? (
                          <span className="flag-chip warn">setup pending</span>
                        ) : (
                          <span className="flag-chip ok">setup done</span>
                        )}
                        {u.hasWithdrawPass && <span className="flag-chip ok">W-pass set</span>}
                        {u.payoutAccount && <span className="flag-chip warn" title="Payout account locked">pays to {u.payoutAccount}</span>}
                      </div>
                    </td>
                    <td className="num" style={{ fontWeight: 700, color: 'var(--gold-2)' }}>{fmtCoins(u.balance)}</td>
                    <td className="num">
                      {st.count}
                      <div className="tbl-sub">staked {fmtCoins(st.staked)}</div>
                    </td>
                    <td className="num">{wr === null ? '—' : `${wr}%`}</td>
                    <td><StatusBadge status={u.status} /></td>
                    <td className="tbl-sub">{fmtDateTime(u.createdAt)}</td>
                    <td>
                      <div className="row-actions" style={{ justifyContent: 'flex-end', marginTop: 0 }}>
                        <button className="btn btn-ghost btn-xs" title="Add/deduct coins" onClick={() => { setAdjUser(u); setAdjMode('+'); }}>
                          <Icon name="edit" size={12} /> Balance
                        </button>
                        <button className="btn btn-ghost btn-xs" title="Issue new temporary password" onClick={() => doReset(u)}>
                          <Icon name="key" size={12} /> Reset pass
                        </button>
                        <button className="btn btn-ghost btn-xs" title="Clear the withdrawal password / lock" onClick={() => doResetW(u)}>
                          <Icon name="lock" size={12} /> Reset W-pass
                        </button>
                        {u.payoutAccount && (
                          <button className="btn btn-ghost btn-xs" title="Allow a different payout account" onClick={() => doResetPayout(u)}>
                            <Icon name="bank" size={12} /> Unlock payout
                          </button>
                        )}
                        {u.status === 'active' ? (
                          <button
                            className="btn btn-ghost btn-xs"
                            style={{ color: 'var(--red)' }}
                            onClick={() => doSuspend(u)}
                          >
                            Ban
                          </button>
                        ) : (
                          <button
                            className="btn btn-ghost btn-xs"
                            style={{ color: 'var(--green)' }}
                            onClick={() => doActivate(u)}
                          >
                            Activate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* create user modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create player account">
        <form onSubmit={doCreate}>
          <div className="note-box gold mb12">
            <Icon name="key" size={15} />
            <span>A <b>temporary password</b> is generated automatically — share the User ID + temp password with the player; they must change it on first login.</span>
          </div>
          <div className="field">
            <label className="label">Player name</label>
            <input className="input" placeholder="e.g. Rahul Sharma" value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div className="field">
            <label className="label">User ID (leave blank to auto-generate)</label>
            <input className="input" placeholder="e.g. rahul22" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} />
          </div>
          <div className="field">
            <label className="label">Opening coins (optional)</label>
            <input className="input" type="number" min="0" placeholder="0" value={newCoins} onChange={(e) => setNewCoins(e.target.value)} />
            <div className="field-hint">Usually you leave this 0 and credit coins when approving their first deposit.</div>
          </div>
          <div className="modal-foot" style={{ padding: 0 }}>
            <button type="button" className="btn btn-ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-gold">
              <Icon name="plus" size={14} /> Create account
            </button>
          </div>
        </form>
      </Modal>

      {/* temp credentials modal (after create or reset) */}
      <Modal
        open={!!created || !!resetCreds}
        onClose={() => {
          setCreated(null);
          setResetCreds(null);
        }}
        title="Temporary credentials issued"
      >
        <div className="note-box green mb12">
          <Icon name="check" size={15} />
          <span>
            Share these with the player now — the password is <b>only shown once</b>. They will be asked to
            change it after logging in.
          </span>
        </div>
        {created && (
          <>
            <div className="pay-row">
              <span className="pay-k">User ID</span>
              <span className="pay-v">
                {created.user.username}
                <CopyBtn text={created.user.username} />
              </span>
            </div>
            <div className="pay-row">
              <span className="pay-k">Temporary password</span>
              <span className="pay-v">
                {created.tempPassword}
                <CopyBtn text={created.tempPassword} />
              </span>
            </div>
            {created.user.balance > 0 && (
              <div className="pay-row">
                <span className="pay-k">Opening balance</span>
                <span className="pay-v">{fmtCoins(created.user.balance)} coins</span>
              </div>
            )}
          </>
        )}
        {resetCreds && (
          <>
            <div className="pay-row">
              <span className="pay-k">User ID</span>
              <span className="pay-v">{resetCreds.username}</span>
            </div>
            <div className="pay-row">
              <span className="pay-k">New temporary password</span>
              <span className="pay-v">
                {resetCreds.tempPassword}
                <CopyBtn text={resetCreds.tempPassword} />
              </span>
            </div>
          </>
        )}
        <div className="modal-foot" style={{ padding: '12px 0 4px' }}>
          <button
            className="btn btn-gold"
            onClick={() => {
              setCreated(null);
              setResetCreds(null);
            }}
          >
            Done
          </button>
        </div>
      </Modal>

      {/* adjust balance modal */}
      <Modal open={!!adjUser} onClose={() => setAdjUser(null)} title={`Adjust balance — @${adjUser?.username || ''}`}>
        <form onSubmit={doAdjust}>
          <div className="note-box mb12">
            <Icon name="info" size={15} />
            <span>
              Current balance: <b>{fmtCoins(adjUser?.balance || 0)} coins</b>. Use this to manually credit or
              correct a player's wallet (bonus, dispute, correction…).
            </span>
          </div>
          <div className="field">
            <label className="label">Operation</label>
            <div className="tabs">
              <button type="button" className={`tab ${adjMode === '+' ? 'active' : ''}`} onClick={() => setAdjMode('+')}>
                <Icon name="plus" size={13} /> Add coins
              </button>
              <button type="button" className={`tab ${adjMode === '-' ? 'active' : ''}`} onClick={() => setAdjMode('-')}>
                <Icon name="minus" size={13} /> Deduct coins
              </button>
            </div>
          </div>
          <div className="field">
            <label className="label">Amount (coins)</label>
            <input className="input" type="number" min="1" placeholder="e.g. 500" value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} />
          </div>
          <div className="field">
            <label className="label">Reason / note (optional)</label>
            <input className="input" placeholder="e.g. bonus, correction for UTR …" value={adjNote} onChange={(e) => setAdjNote(e.target.value)} />
          </div>
          <div className="modal-foot" style={{ padding: 0 }}>
            <button type="button" className="btn btn-ghost" onClick={() => setAdjUser(null)}>Cancel</button>
            <button type="submit" className={`btn ${adjMode === '+' ? 'btn-green' : 'btn-red'}`}>
              <Icon name={adjMode === '+' ? 'plus' : 'minus'} size={14} />
              {adjMode === '+' ? 'Add' : 'Deduct'} {adjAmount ? fmtCoins(adjAmount) : ''} coins
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
