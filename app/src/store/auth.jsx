import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useDB, getSession, setSession, MODE, onBootComplete, serverLogout } from './db';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [sessionId, setSessionId] = useState(() => getSession()?.userId || null);
  const [ready, setReady] = useState(MODE === 'local');
  const db = useDB();

  // in cloud mode, wait for the first /api/state fetch before routing
  useEffect(() => {
    if (MODE === 'cloud') {
      const off = onBootComplete(() => setReady(true));
      return off;
    }
  }, []);

  const user = useMemo(() => {
    // cloud: the server tells us who we are (`me`); never guess from the users list
    if (MODE === 'cloud') return db.me || null;
    return db.users.find((u) => u.id === sessionId) || null;
  }, [db, sessionId]);

  const loginAs = (userId) => {
    setSession({ userId, at: Date.now() });
    setSessionId(userId);
  };

  const logout = () => {
    if (MODE === 'cloud') serverLogout();
    setSession(null);
    setSessionId(null);
  };

  const value = {
    user,
    ready,
    mode: MODE,
    isAdmin: user?.role === 'owner',
    loginAs,
    logout,
  };

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
