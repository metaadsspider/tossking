import React, { useRef, useState } from 'react';
import { useDB, teamKey, saveTeamLogo } from '../store/db';
import { useToast } from '../store/toast';
import { Icon } from '../components/ui';
import { LOGO_TYPES, prepareLogo } from '../store/image';

/* One logo per team name: it is reused for every match that team plays. */
export default function TeamLogoEdit({ name }) {
  const { teamLogos } = useDB();
  const toast = useToast();
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const has = !!teamLogos?.[teamKey(name)];

  const save = async (logo) => {
    setBusy(true);
    const res = await saveTeamLogo(name, logo);
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(logo ? `Logo saved for ${name.trim()}` : `Logo removed for ${name.trim()}`);
  };
  const pick = async (file) => {
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type) || file.size > 8 * 1024 * 1024) return toast.error('Use a PNG, JPG or WebP image up to 8 MB');
    let logo;
    try {
      logo = await prepareLogo(file, 160, 160, 88_000); // the server accepts 90,000
    } catch {
      return toast.error('Could not read that image. Try another file.');
    }
    save(logo);
  };

  return (
    <span className="team-logo-edit">
      <input ref={ref} type="file" hidden accept={LOGO_TYPES.join(',')} aria-label={`Logo for ${name}`} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      <button type="button" className="btn btn-ghost btn-xs" disabled={busy} onClick={() => ref.current?.click()}>
        <Icon name="image" size={12} /> {has ? 'Change logo' : 'Upload logo'}
      </button>
      {has && <button type="button" className="btn btn-ghost btn-xs" disabled={busy} onClick={() => save('')}>Remove</button>}
    </span>
  );
}
