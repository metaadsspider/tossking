import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useDB, fmtCoins, fmtDateTime, createUser, fetchPlayerTotals, needsSetup } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, Modal, EmptyState, StatCard, CopyBtn } from '../components/ui';
import { downloadCSV } from '../store/csv';
import PlayerPanel, { Avatar, PlayerStatus } from './PlayerPanel';
import AdjustCoins from './AdjustCoins';

const FILTERS = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'active', label: 'Active', test: (u) => u.status === 'active' && !needsSetup(u) },
  { id: 'setup', label: 'Not set up yet', test: (u) => u.status === 'active' && needsSetup(u) },
  { id: 'banned', label: 'Banned', test: (u) => u.status !== 'active' },
];

const SORTS = {
  newest: { label: 'Newest first', by: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) },
  balance: { label: 'Highest balance', by: (a, b) => b.balance - a.balance },
  bets: { label: 'Most bets', by: (a, b, t) => (t[b.id]?.bets || 0) - (t[a.id]?.bets || 0) },
  name: { label: 'Name A to Z', by: (a, b) => (a.name || a.username).localeCompare(b.name || b.username) },
};

const signed = (n) => (n > 0 ? '+' : '') + fmtCoins(n);

export default function Users() {
  const db = useDB();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('newest');
  const [totals, setTotals] = useState({});
  const [openId, setOpenId] = useState(null);
  const [adjust, setAdjust] = useState(null); // {user, mode}
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ name: '', username: '', coins: '' });
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState(null); // {username, password, isNew}

  const loadTotals = useCallback(() => {
    fetchPlayerTotals().then(setTotals).catch(() => {}); // the list still works without them
  }, []);
  // a new bet or payment changes these; `db` itself is replaced on every poll
  const mark = `${db.bets[0]?.id}|${db.bets.filter((b) => b.status === 'pending').length}|${db.users.length}`;
  useEffect(loadTotals, [loadTotals, mark]);

  const all = db.users.filter((u) => u.role === 'user');
  const players = useMemo(() => {
    const find = q.trim().toLowerCase().replace(/^@/, '');
    return all
      .filter(FILTERS.find((f) => f.id === filter).test)
      .filter((u) => !find || u.username.toLowerCase().includes(find) || (u.name || '').toLowerCase().includes(find))
      .sort((a, b) => SORTS[sort].by(a, b, totals));
  }, [db, q, filter, sort, totals]);

  const open = all.find((u) => u.id === openId);
  const wallets = all.reduce((t, u) => t + u.balance, 0);

  const exportCSV = () =>
    downloadCSV('players', [
      ['ID', (r) => r.id],
      ['Player', (r) => r.username],
      ['Name', (r) => r.name],
      ['Balance', (r) => r.balance],
      ['Bets', (r) => totals[r.id]?.bets || 0],
      ['Player profit', (r) => totals[r.id]?.net || 0],
      ['Status', (r) => r.status],
      ['Break until', (r) => r.limits?.breakUntil || ''],
      ['Created', (r) => r.createdAt],
    ], players);

  const doCreate = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const res = await createUser({ name: form.name, username: form.username, initialCoins: Number(form.coins) || 0 });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    setCreateOpen(false);
    setForm({ name: '', username: '', coins: '' });
    setLogin({ username: res.user.username, password: res.tempPassword, isNew: true });
  };

  const field = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const badId = form.username.trim() && !/^[a-z0-9_]{3,15}$/i.test(form.username.trim());

  return (
    <div>
      <div className="page-h">
        <h2>Users &amp; Balances</h2>
        <div className="flex">
          <button className="btn btn-ghost btn-sm" disabled={!players.length} onClick={exportCSV}>
            <Icon name="deposit" size={14} /> Export
          </button>
          <button className="btn btn-gold btn-sm" onClick={() => setCreateOpen(true)}>
            <Icon name="plus" size={14} /> New player
          </button>
        </div>
      </div>

      <div className="stats stats-4">
        <StatCard icon="users" label="Players" value={all.length} tone="stat-blue" />
        <StatCard icon="wallet" label="Coins in wallets" value={fmtCoins(wallets)} />
        <StatCard icon="clock" label="Not set up yet" value={all.filter(FILTERS[2].test).length} />
        <StatCard icon="lock" label="Banned" value={all.filter(FILTERS[3].test).length} tone="stat-red" />
      </div>

      <div className="list-tools">
        <label className="search">
          <Icon name="search" size={16} />
          <input className="input" type="search" placeholder="Search name or User ID" aria-label="Search players" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="chip-row" role="group" aria-label="Filter players">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" className={`chip ${filter === f.id ? 'active' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label} <span className="chip-n">{all.filter(f.test).length}</span>
            </button>
          ))}
        </div>
        <select className="input sort" aria-label="Sort players" value={sort} onChange={(e) => setSort(e.target.value)}>
          {Object.entries(SORTS).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
        </select>
      </div>

      {all.length === 0 ? (
        <div className="card">
          <EmptyState icon="users" title="Add your first player" sub="You get a User ID and a temporary password to send them." />
          <div className="center-note" style={{ paddingTop: 0 }}>
            <button className="btn btn-gold" onClick={() => setCreateOpen(true)}><Icon name="plus" size={14} /> New player</button>
          </div>
        </div>
      ) : players.length === 0 ? (
        <EmptyState icon="search" title="No players match" sub="Try another name or filter." />
      ) : (
        <div className="tbl-wrap">
          <table className="tbl players">
            <thead>
              <tr>
                <th>Player</th>
                <th className="r">Balance</th>
                <th className="r hide-m">Bets</th>
                <th className="r hide-m">Player profit</th>
                <th className="hide-m">Status</th>
                <th className="hide-l">Joined</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {players.map((u) => {
                const t = totals[u.id];
                return (
                  <tr key={u.id} onClick={() => setOpenId(u.id)}>
                    <td>
                      <button type="button" className="player-cell" aria-label={`Open ${u.name || u.username}`}>
                        <Avatar user={u} />
                        <span>
                          <b>{u.name || u.username}</b>
                          <small>@{u.username}</small>
                        </span>
                      </button>
                    </td>
                    <td className="r"><span className="money">{fmtCoins(u.balance)}</span></td>
                    <td className="r num hide-m">{t?.bets || 0}</td>
                    <td className={`r num hide-m ${t?.net > 0 ? 'text-win' : t?.net < 0 ? 'text-lose' : 'text-muted2'}`}>{t?.net ? signed(t.net) : '0'}</td>
                    <td className="hide-m"><PlayerStatus user={u} /></td>
                    <td className="tbl-sub hide-l">{fmtDateTime(u.createdAt)}</td>
                    <td className="r">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); setAdjust({ user: u, mode: '+' }); }}>
                        <Icon name="coin" size={14} /> Coins
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {open && (
        <PlayerPanel
          key={open.id}
          user={open}
          totals={totals[open.id]}
          covered={!!adjust || !!login}
          onClose={() => setOpenId(null)}
          onAdjust={(mode) => setAdjust({ user: open, mode })}
          onLogin={setLogin}
        />
      )}

      {adjust && <AdjustCoins user={all.find((u) => u.id === adjust.user.id) || adjust.user} startMode={adjust.mode} onClose={() => setAdjust(null)} />}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New player">
        <form onSubmit={doCreate}>
          <div className="field">
            <label className="label" htmlFor="np-name">Player name</label>
            <input id="np-name" className="input" autoFocus maxLength={60} autoComplete="off" placeholder="e.g. Rahul Sharma" {...field('name')} />
          </div>
          <div className="field">
            <label className="label" htmlFor="np-id">User ID</label>
            <input id="np-id" className={`input ${badId ? 'err' : ''}`} maxLength={15} autoComplete="off" autoCapitalize="none" placeholder="Leave empty to create one" {...field('username')} />
            {badId && <div className="field-err"><Icon name="alert" size={13} /> Use 3 to 15 letters, numbers or _</div>}
          </div>
          <div className="field">
            <label className="label" htmlFor="np-coins">Starting coins (optional)</label>
            <input id="np-coins" className="input" type="number" min="0" placeholder="0" {...field('coins')} />
          </div>
          <div className="modal-foot" style={{ padding: '4px 0 12px' }}>
            <button type="button" className="btn btn-ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button className="btn btn-gold" disabled={busy || !!badId}>{busy && <span className="spinner" />} Create player</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!login} onClose={() => setLogin(null)} title={login?.isNew ? 'Player created' : 'New password created'}>
        {login && (
          <>
            <p className="modal-lead">Send these to the player now. The password is <b>shown only once</b>, and they choose their own at first login.</p>
            <div className="login-slip">
              <div className="pay-row"><span className="pay-k">User ID</span><span className="pay-v">{login.username}<CopyBtn text={login.username} label="User ID" /></span></div>
              <div className="pay-row"><span className="pay-k">Temporary password</span><span className="pay-v mono">{login.password}<CopyBtn text={login.password} label="Password" /></span></div>
            </div>
            <div className="modal-foot" style={{ padding: '14px 0 12px' }}>
              <button className="btn btn-ghost" onClick={() => setLogin(null)}>Done</button>
              <CopyBtn big label="Login details" text={`${db.settings.siteName || 'TossKing'} login\n${window.location.origin}/login\nUser ID: ${login.username}\nTemporary password: ${login.password}`} />
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
