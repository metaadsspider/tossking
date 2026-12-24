import React, { useRef, useState } from 'react';
import { useDB, saveLogo } from '../store/db';
import { useToast } from '../store/toast';
import { Icon, Logo } from '../components/ui';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_CHARS = 390_000; // the server accepts 400,000

function readFile(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

// Shrink to at most 640x256 and keep transparency.
async function prepareLogo(file) {
  const img = new Image();
  img.src = await readFile(file);
  await img.decode();
  for (const k of [1, 0.7, 0.5, 0.35]) {
    const scale = Math.min(1, 640 / img.width, 256 / img.height) * k;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * scale));
    c.height = Math.max(1, Math.round(img.height * scale));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/png');
    if (out.length <= MAX_CHARS) return out;
  }
  throw new Error('too big');
}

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
      setDraft(await prepareLogo(file));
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
