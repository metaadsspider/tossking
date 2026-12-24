import React, { useMemo, useState } from 'react';
import { useDB, createMatch, fmtDateTime, isMatchOpen, teamKey } from '../store/db';
import { useToast } from '../store/toast';
import { Icon } from '../components/ui';
import TeamLogo, { FLAG_TEAMS } from '../components/TeamLogo';
import TeamLogoEdit from './TeamLogoEdit';

const pad = (n) => String(n).padStart(2, '0');
// Date -> value for <input type="datetime-local"> (the owner's own clock)
const toLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const inMinutes = (m) => toLocal(new Date(Date.now() + m * 60000));
const atHour = (days, h) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(h, 0, 0, 0);
  return d;
};

function quickTimes() {
  const list = [
    ['In 30 min', inMinutes(30)],
    ['In 1 hour', inMinutes(60)],
    ['In 2 hours', inMinutes(120)],
  ];
  if (atHour(0, 19) > new Date()) list.push(['Today 7 pm', toLocal(atHour(0, 19))]);
  list.push(['Tomorrow 2 pm', toLocal(atHour(1, 14))], ['Tomorrow 7 pm', toLocal(atHour(1, 19))]);
  return list;
}

function startsIn(value) {
  const min = Math.round((new Date(value) - Date.now()) / 60000);
  if (min < 60) return `${min} min`;
  if (min < 1440) return `${Math.floor(min / 60)}h ${min % 60}m`;
  return `${Math.floor(min / 1440)}d ${Math.floor((min % 1440) / 60)}h`;
}

export default function AddMatch() {
  const db = useDB();
  const toast = useToast();
  const [teamA, setTeamA] = useState('');
  const [teamB, setTeamB] = useState('');
  const [tossTime, setTossTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  // your own teams first, then every country with a flag
  const suggestions = useMemo(() => {
    const seen = new Map();
    for (const name of [...db.matches.flatMap((m) => [m.teamA, m.teamB]), ...FLAG_TEAMS]) {
      if (!seen.has(teamKey(name))) seen.set(teamKey(name), name);
    }
    return [...seen.values()];
  }, [db.matches]);
  const notes = useMemo(() => [...new Set(db.matches.map((m) => m.note).filter(Boolean))].slice(0, 20), [db.matches]);

  // use the known spelling, so "australia" becomes "Australia"
  const tidy = (name) => suggestions.find((n) => teamKey(n) === teamKey(name)) || name.trim();
  const a = tidy(teamA);
  const b = tidy(teamB);
  const same = a && teamKey(a) === teamKey(b);
  const past = tossTime && new Date(tossTime) <= new Date();
  const duplicate =
    a && b && !same &&
    db.matches.find((m) => {
      const keys = [teamKey(m.teamA), teamKey(m.teamB)];
      return isMatchOpen(m) && keys.includes(teamKey(a)) && keys.includes(teamKey(b));
    });
  const ready = a && b && !same && tossTime && !past;

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const res = await createMatch({ teamA: a, teamB: b, tossTime, note });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(`${a} vs ${b} is open for betting`);
    setTeamA(''); setTeamB(''); setTossTime(''); setNote('');
  };

  const team = (label, id, value, set, placeholder) => (
    <div className="field">
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} className="input" list="team-names" maxLength={40} autoComplete="off" placeholder={placeholder} value={value} onChange={(e) => set(e.target.value)} onBlur={() => set(tidy(value))} />
    </div>
  );

  return (
    <div className="card">
      <div className="card-t"><Icon name="plus" size={16} /> Add a match</div>
      <div className="add-match">
        <form onSubmit={submit}>
          <datalist id="team-names">{suggestions.map((n) => <option key={n} value={n} />)}</datalist>
          <datalist id="match-notes">{notes.map((n) => <option key={n} value={n} />)}</datalist>
          <div className="add-teams">
            {team('Team A', 'team-a', teamA, setTeamA, 'e.g. India')}
            <button
              type="button"
              className="icon-btn"
              title="Swap teams"
              aria-label="Swap teams"
              disabled={!a && !b}
              onClick={() => { setTeamA(teamB); setTeamB(teamA); }}
            >
              <Icon name="swap" size={17} />
            </button>
            {team('Team B', 'team-b', teamB, setTeamB, 'e.g. Australia')}
          </div>
          {same && <div className="field-err mb12"><Icon name="alert" size={13} /> The two teams must be different.</div>}

          <div className="field">
            <label className="label" htmlFor="toss-time">Toss time (betting closes then)</label>
            <input id="toss-time" className="input" type="datetime-local" min={inMinutes(1)} value={tossTime} onChange={(e) => setTossTime(e.target.value)} />
            <div className="chip-row mt8">
              {quickTimes().map(([label, value]) => (
                <button key={label} type="button" className={`chip ${tossTime === value ? 'active' : ''}`} onClick={() => setTossTime(value)}>{label}</button>
              ))}
            </div>
            {past && <div className="field-err"><Icon name="alert" size={13} /> This time has already passed.</div>}
          </div>

          <div className="field">
            <label className="label" htmlFor="match-note">Match details (optional)</label>
            <input id="match-note" className="input" list="match-notes" maxLength={200} autoComplete="off" placeholder="e.g. 1st T20 International, Mumbai" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>

          {duplicate && (
            <div className="note-box gold mb12">
              <Icon name="alert" size={15} />
              <span>{duplicate.teamA} vs {duplicate.teamB} is already open, toss {fmtDateTime(duplicate.tossTime)}. Add it again only if this is a different match.</span>
            </div>
          )}
          <button className="btn btn-gold btn-lg" disabled={!ready || busy}>
            {busy ? <span className="spinner" /> : <Icon name="flag" size={15} />} Open for betting
          </button>
          {!ready && !same && !past && (
            <div className="field-hint">Add {[!a && 'Team A', !b && 'Team B', !tossTime && 'the toss time'].filter(Boolean).join(', ')} to continue.</div>
          )}
        </form>

        <div className="add-preview">
          <div className="label">What players will see</div>
          <div className="match-top">
            <span><Icon name="clock" size={13} /> {tossTime ? `Toss: ${fmtDateTime(tossTime)}` : 'Toss time not set'}</span>
            {tossTime && !past && <span className="countdown">Closes in <b>{startsIn(tossTime)}</b></span>}
          </div>
          <div className="team-row">
            {[['Team A', a], ['Team B', b]].map(([label, name], i) => (
              <React.Fragment key={label}>
                {i === 1 && <span className="match-vs">VS</span>}
                <div className="team-pick">
                  {name ? <TeamLogo name={name} size={64} /> : <span className="team-logo initials blank" style={{ width: 64, height: 64 }}>?</span>}
                  <span className="team-name">{name || label}</span>
                  {name && <TeamLogoEdit name={name} />}
                </div>
              </React.Fragment>
            ))}
          </div>
          {note.trim() && <div className="match-note">{note}</div>}
        </div>
      </div>
    </div>
  );
}
