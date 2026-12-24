import React from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
import { useDB, fmtCoins, fmtDateTime, getLimits } from '../store/db';
import { useAuth } from '../store/auth';
import { Icon, Logo } from '../components/ui';

const NAV = [
  { to: '/matches', icon: 'flag', label: 'Matches' },
  { to: '/play', icon: 'dice', label: 'Play' },
  { to: '/deposit', icon: 'deposit', label: 'Deposit' },
  { to: '/withdraw', icon: 'withdraw', label: 'Withdraw' },
  { to: '/history', icon: 'history', label: 'History' },
  { to: '/account', icon: 'user', label: 'Account' },
];

export default function UserLayout() {
  const db = useDB();
  const { user, logout } = useAuth();
  const u = db.users.find((x) => x.id === user.id) || user;
  const { breakUntil } = getLimits(u);

  return (
    <div className="user-shell">
      <header className="user-head">
        <Link to="/matches" style={{ textDecoration: 'none' }}>
          <Logo size={28} />
        </Link>
        <div className="spacer" />
        <span className="balance-chip">
          <Icon name="coin" size={14} />
          {fmtCoins(u.balance)}
        </span>
        <Link to="/account" className="avatar" title="Account" style={{ textDecoration: 'none' }}>
          <Icon name="user" size={16} />
        </Link>
      </header>

      {(u.mustChangePass || u.status !== 'active') && (
        <div style={{ padding: '10px 16px 0' }}>
          {u.status !== 'active' ? (
            <div className="note-box red">
              <Icon name="alert" size={15} />
              <span>
                Your account is <b>suspended</b>. You cannot bet, deposit or withdraw. Contact the owner.
              </span>
            </div>
          ) : (
            <div className="note-box gold" style={{ alignItems: 'center' }}>
              <Icon name="key" size={15} />
              <span style={{ flex: 1 }}>
                You are using a <b>temporary password</b>. Change it now to secure your account.
              </span>
              <Link to="/account" className="btn btn-gold btn-xs">Change</Link>
            </div>
          )}
        </div>
      )}

      <main className="user-body">
        {db.settings.announcement && (
          <div className="announce" role="status">
            <Icon name="info" size={16} />
            <span>{db.settings.announcement}</span>
          </div>
        )}
        {breakUntil && (
          <div className="note-box mb12">
            <Icon name="clock" size={15} />
            <span>You are on a break until <b>{fmtDateTime(breakUntil)}</b>. Bets and deposits are paused; withdrawals are open.</span>
          </div>
        )}
        <Outlet context={{ user: u }} />
      </main>

      <nav className="bottom-nav">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => (isActive ? 'active' : '')}>
            <span className="nav-ic">
              <Icon name={n.icon} size={20} />
            </span>
            {n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
