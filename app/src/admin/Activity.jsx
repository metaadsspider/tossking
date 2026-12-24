import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchAudit, fmtDateTime } from '../store/db';
import { downloadCSV } from '../store/csv';
import { Icon, EmptyState } from '../components/ui';

const human = (a) => a.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const isAlert = (a) => /failed|wrong|bad|banned/.test(a);

export default function Activity() {
  const [rows, setRows] = useState([]);
  const [state, setState] = useState('loading'); // loading | ok | demo | error
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    setState('loading');
    try {
      const entries = await fetchAudit();
      setRows(entries || []);
      setState(entries ? 'ok' : 'demo');
    } catch {
      setState('error');
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? rows.filter((r) => `${r.actor} ${human(r.action)} ${r.detail} ${r.ip}`.toLowerCase().includes(needle)) : rows;
  }, [rows, q]);

  return (
    <div>
      <div className="page-h">
        <div>
          <h2>Activity Log</h2>
          <div className="sub">The last 300 logins, approvals, resets, match results and settings changes.</div>
        </div>
        <div className="flex">
          <button className="btn btn-ghost btn-sm" onClick={load} disabled={state === 'loading'}>
            <Icon name="refresh" size={14} /> Refresh
          </button>
          <button
            className="btn btn-ghost btn-sm"
            disabled={!shown.length}
            onClick={() => downloadCSV('activity', [
              ['Time', (r) => r.at], ['Who', (r) => r.actor], ['Action', (r) => human(r.action)],
              ['Detail', (r) => r.detail], ['Record', (r) => r.target], ['IP', (r) => r.ip],
            ], shown)}
          >
            <Icon name="deposit" size={14} /> Export CSV
          </button>
        </div>
      </div>

      {state === 'demo' && <EmptyState icon="list" title="No log in demo mode" sub="The activity log is recorded by the live server. Connect the site to your Worker to see it." />}
      {state === 'error' && <EmptyState icon="alert" title="Could not load the log" sub="Check your connection and press Refresh." />}
      {state === 'loading' && <div className="center-note"><span className="spinner" /></div>}
      {state === 'ok' && (
        <>
          <input className="input mb12" placeholder="Search by user, action, detail or IP" aria-label="Search activity" value={q} onChange={(e) => setQ(e.target.value)} />
          {shown.length === 0 ? (
            <EmptyState icon="search" title="Nothing matches" />
          ) : (
            <div className="tbl-wrap">
              <table className="tbl">
                <thead><tr><th>Time</th><th>Who</th><th>Action</th><th>Detail</th><th>IP</th></tr></thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id}>
                      <td className="tbl-sub">{fmtDateTime(r.at)}</td>
                      <td>{r.actor ? `@${r.actor}` : '—'}</td>
                      <td className={isAlert(r.action) ? 'text-lose' : ''}>{human(r.action)}</td>
                      <td>{r.detail || '—'}</td>
                      <td className="tbl-sub">{r.ip}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
