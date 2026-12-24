import React, { useRef, useState } from 'react';
import { useDB, saveLogo } from '../store/db';
import { LOGO_TYPES as TYPES, prepareLogo } from '../store/image';
import { useToast } from '../store/toast';
import { Icon, Logo } from '../components/ui';

const MAX_CHARS = 390_000; // the server accepts 400,000

export default function LogoCard() {
  const { settings } = useDB();
  const toast = useToast();
  const fileRef = useRef(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const pick = async (file) => {
    if (!file) return;
    if (!TYPES.includes(file.type)) return toast.error('Use a PNG, JPG or WebP image');
    if (file.size > 8 * 1024 * 1024) return toast.error('Image too large (max 8 MB)');
    try {
      setDraft(await prepareLogo(file, 640, 256, MAX_CHARS));
    } catch {
      toast.error('Could not read that image. Try another file.');
    }
  };

  const save = async (logo) => {
    setBusy(true);
    const res = await saveLogo(logo);
    setBusy(false);
    if (res.error) return toast.error(res.error);
    setDraft('');
    toast.success(logo ? 'Logo saved. It is now live across the site' : 'Back to the built-in logo');
  };

  const src = draft || settings.siteLogo;

  return (
    <div className="card">
      <div className="card-t">
        <Icon name="image" size={16} /> Site logo
      </div>
      <div className="logo-edit">
        <div
          className="logo-preview"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]); }}
        >
          <Logo size={56} src={src} />
          <span className="logo-preview-cap">{draft ? 'Preview, not saved yet' : 'Current logo'}</span>
        </div>
        <div>
          <p className="logo-help">
            Shown on the login page, player header, owner menu and browser tab. A transparent PNG looks best.
            PNG, JPG or WebP, up to 8 MB; it is resized for you.
          </p>
          <input
            ref={fileRef}
            type="file"
            accept={TYPES.join(',')}
            hidden
            aria-label="Logo image"
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }}
          />
          <div className="flex" style={{ flexWrap: 'wrap' }}>
            {draft ? (
              <>
                <button type="button" className="btn btn-gold btn-sm" disabled={busy} onClick={() => save(draft)}>
                  {busy ? <span className="spinner" /> : <Icon name="check" size={14} />} Save logo
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setDraft('')}>Discard</button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-gold btn-sm" disabled={busy} onClick={() => fileRef.current?.click()}>
                  <Icon name="image" size={14} /> {settings.siteLogo ? 'Change logo' : 'Upload logo'}
                </button>
                {settings.siteLogo && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => save('')}>
                    Use built-in logo
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
