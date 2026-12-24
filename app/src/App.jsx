import React from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './store/auth';
import Login from './pages/Login';
import Terms from './pages/Terms';
import Welcome from './pages/Welcome';
import { needsSetup } from './store/db';
import UserLayout from './user/UserLayout';
import Play from './user/Play';
import Matches from './user/Matches';
import Deposit from './user/Deposit';
import Withdraw from './user/Withdraw';
import History from './user/History';
import Profile from './user/Profile';
import AdminLayout from './admin/AdminLayout';
import Dashboard from './admin/Dashboard';
import Users from './admin/Users';
import MatchesAdmin from './admin/MatchesAdmin';
import AdminDeposits from './admin/Deposits';
import AdminWithdrawals from './admin/Withdrawals';
import AdminBets from './admin/Bets';
import AdminSettings from './admin/Settings';
import Activity from './admin/Activity';
import Branding from './components/Branding';

function BootGate({ children }) {
  const { ready } = useAuth();
  if (!ready) {
    return (
      <div className="boot-screen">
        <span className="spinner" />
        <div>Connecting…</div>
      </div>
    );
  }
  return children;
}

function HomeRedirect() {
  const { user, isAdmin } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={isAdmin ? '/admin' : '/matches'} replace />;
}

function RequireUser({ children }) {
  const { user, isAdmin } = useAuth();
  const loc = useLocation();
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (isAdmin) return <Navigate to="/admin" replace />;
  // first login / rules changed: finish account setup before anything else
  if (needsSetup(user)) return <Navigate to="/welcome" replace />;
  return children;
}

function RequireAdmin({ children }) {
  const { user, isAdmin } = useAuth();
  const loc = useLocation();
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (!isAdmin) return <Navigate to="/matches" replace />;
  return children;
}

export default function App() {
  return (
    <BootGate>
      <Branding />
      <Routes>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<Login />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/welcome" element={<Welcome />} />

        {/* user panel */}
        <Route path="/play" element={<RequireUser><UserLayout /></RequireUser>}>
          <Route index element={<Play />} />
        </Route>
        <Route path="/matches" element={<RequireUser><UserLayout /></RequireUser>}>
          <Route index element={<Matches />} />
        </Route>
        <Route path="/deposit" element={<RequireUser><UserLayout /></RequireUser>}>
          <Route index element={<Deposit />} />
        </Route>
        <Route path="/withdraw" element={<RequireUser><UserLayout /></RequireUser>}>
          <Route index element={<Withdraw />} />
        </Route>
        <Route path="/history" element={<RequireUser><UserLayout /></RequireUser>}>
          <Route index element={<History />} />
        </Route>
        <Route path="/account" element={<RequireUser><UserLayout /></RequireUser>}>
          <Route index element={<Profile />} />
        </Route>

        {/* owner panel */}
        <Route path="/admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route index element={<Dashboard />} />
        </Route>
        <Route path="/admin/users" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route index element={<Users />} />
        </Route>
        <Route path="/admin/matches" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route index element={<MatchesAdmin />} />
        </Route>
        <Route path="/admin/deposits" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route index element={<AdminDeposits />} />
        </Route>
        <Route path="/admin/withdrawals" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route index element={<AdminWithdrawals />} />
        </Route>
        <Route path="/admin/bets" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route index element={<AdminBets />} />
        </Route>
        <Route path="/admin/activity" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route index element={<Activity />} />
        </Route>
        <Route path="/admin/settings" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
          <Route index element={<AdminSettings />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BootGate>
  );
}
