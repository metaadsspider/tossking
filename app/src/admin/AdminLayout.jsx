import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useDB } from '../store/db';
import { useAuth } from '../store/auth';
import { Icon, Logo } from '../components/ui';

const LINKS = [
  { to: '/admin', icon: 'grid', label: 'Dashboard', end: true },
  { to: '/admin/users', icon: 'users', label: 'Users & Balances' },
  { to: '/admin/matches', icon: 'flag', label: 'Real Matches', badge: (db) => db.matches.filter((m) => m.status === 'upcoming').length },
  { to: '/admin/deposits', icon: 'deposit', label: 'Deposits', badge: (db) => db.deposits.filter((d) => d.status === 'pending').length },
  { to: '/admin/withdrawals', icon: 'withdraw', label: 'Withdrawals', badge: (db) => db.withdrawals.filter((w) => w.status === 'pending').length },
  { to: '/admin/bets', icon: 'list', label: 'All Bets' },
  { to: '/admin/activity', icon: 'history', label: 'Activity Log' },
  { to: '/admin/settings', icon: 'sliders', label: 'Logo & Settings' },
];

export default function AdminLayout() {
  const db = useDB();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  return (
    <div className="admin-shell">
      {open && <div className="side-backdrop" onClick={() => setOpen(false)} />}
      <aside className={`admin-side ${open ? 'open' : ''}`}>
        <Logo size={30} />
        {LINKS.map((l) => {
          const count = l.badge ? l.badge(db) : 0;
          return (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`}
              onClick={() => setOpen(false)}
            >
              <Icon name={l.icon} size={17} />
              {l.label}
              {count > 0 && <span className="count">{count}</span>}
            </NavLink>
          );
        })}
        <div className="side-foot">
          <div style={{ fontSize: 12, color: 'var(--muted)', padding: '4px 10px 10px' }}>
            Signed in as <b style={{ color: 'var(--gold-2)' }}>{user.username}</b> (owner)
          </div>
          <button
            className="btn btn-ghost btn-sm btn-block"
            onClick={() => {
              logout();
              navigate('/login');
            }}
          >
            <Icon name="logout" size={14} /> Logout
          </button>
        </div>
      </aside>

      <div className="admin-main">
        <div className="admin-topbar">
          <button className="icon-btn" onClick={() => setOpen(true)} aria-label="Open menu">
            <Icon name="menu" size={18} />
          </button>
          <Logo size={26} />
          <div className="spacer" style={{ flex: 1 }} />
          <button className="btn btn-ghost btn-sm" onClick={() => { logout(); navigate('/login'); }}>
            <Icon name="logout" size={14} /> Logout
          </button>
        </div>
        <Outlet />
      </div>
    </div>
  );
}
