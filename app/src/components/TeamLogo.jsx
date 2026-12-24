import React from 'react';
import { useDB, teamKey } from '../store/db';

// Flags live in public/flags (flag-icons, MIT licence)
const FLAGS = {
  india: 'in', pakistan: 'pk', australia: 'au', england: 'gb-eng', 'new zealand': 'nz', 'south africa': 'za',
  'sri lanka': 'lk', bangladesh: 'bd', afghanistan: 'af', ireland: 'ie', zimbabwe: 'zw', netherlands: 'nl',
  scotland: 'gb-sct', wales: 'gb-wls', nepal: 'np', uae: 'ae', 'united arab emirates': 'ae', oman: 'om',
  usa: 'us', 'united states': 'us', 'united states of america': 'us', canada: 'ca', namibia: 'na', uganda: 'ug',
  kenya: 'ke', thailand: 'th', singapore: 'sg', malaysia: 'my', 'hong kong': 'hk', indonesia: 'id', japan: 'jp',
  'papua new guinea': 'pg', qatar: 'qa', kuwait: 'kw', bahrain: 'bh', 'saudi arabia': 'sa', bhutan: 'bt',
  maldives: 'mv', myanmar: 'mm', china: 'cn', italy: 'it', germany: 'de', guernsey: 'gg', bermuda: 'bm',
  nigeria: 'ng', rwanda: 'rw', tanzania: 'tz', cambodia: 'kh', philippines: 'ph', 'south korea': 'kr',
  france: 'fr', denmark: 'dk',
};
export const FLAG_TEAMS = Object.keys(FLAGS)
  .filter((k) => !['uae', 'usa', 'united states of america'].includes(k))
  .map((k) => k.replace(/\b\w/g, (c) => c.toUpperCase()));
const COLORS = ['#c8472f', '#2f6fc8', '#8a4fc4', '#1f8f6a', '#b8641a', '#b03a75', '#4a63b8', '#5f8a1e'];

// "India Women", "Nepal U19", "India A" use the country's flag
const flagFor = (key) => FLAGS[key.replace(/\s+(women|w|a|(u|under)[- ]?\d\d)$/, '')];

const initials = (name) => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words.slice(0, 3).map((w) => w[0]).join('') : name.trim().slice(0, 2)).toUpperCase();
};

/* Owner's upload, else the country flag, else the team's initials. */
export default function TeamLogo({ name, size = 56 }) {
  const { teamLogos } = useDB();
  const key = teamKey(name);
  const uploaded = teamLogos?.[key];
  const flag = flagFor(key);
  const style = { width: size, height: size };
  if (uploaded) return <img className="team-logo uploaded" src={uploaded} alt="" style={style} />;
  if (flag) return <img className="team-logo" src={`/flags/${flag}.svg`} alt="" style={style} />;
  const hue = [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return (
    <span className="team-logo initials" aria-hidden="true" style={{ ...style, fontSize: size * 0.4, background: COLORS[hue % COLORS.length] }}>
      {initials(name)}
    </span>
  );
}
