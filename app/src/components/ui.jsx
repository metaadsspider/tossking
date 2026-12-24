import React, { useEffect, useId, useState } from 'react';
import { useToast } from '../store/toast';
import { fetchScreenshot, useDB } from '../store/db';

/* ---------------- Icons (inline SVG, stroke style) ---------------- */

const ICONS = {
  coin: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5.2" />
    </>
  ),
  dice: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
      <circle cx="8.2" cy="8.2" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15.8" cy="15.8" r="1.15" fill="currentColor" stroke="none" />
    </>
  ),
  grid: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.4" />
      <path d="M3.6 19c.6-3.4 2.7-5.3 5.4-5.3s4.8 1.9 5.4 5.3" />
      <circle cx="16.8" cy="9.2" r="2.7" />
      <path d="M16.6 13.7c2.2.4 3.5 1.9 3.8 4.6" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.8" />
      <path d="M4.8 20c.8-3.7 3.4-5.7 7.2-5.7s6.4 2 7.2 5.7" />
    </>
  ),
  wallet: (
    <>
      <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17a2 2 0 0 1 2 2" />
      <rect x="4" y="7" width="16.5" height="12" rx="2.5" />
      <circle cx="15.8" cy="13" r="1.1" fill="currentColor" stroke="none" />
    </>
  ),
  deposit: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v8M8.5 12l3.5 3.5L15.5 12" />
    </>
  ),
  withdraw: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 15.5v-8M8.5 11l3.5-3.5L15.5 11" />
    </>
  ),
  history: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 2" />
    </>
  ),
  list: (
    <>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <circle cx="4.7" cy="6" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="4.7" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="4.7" cy="18" r="1.1" fill="currentColor" stroke="none" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h9M19.5 7H20M4 17h4M11.5 17H20" />
      <circle cx="16" cy="7" r="2.4" />
      <circle cx="9" cy="17" r="2.4" />
    </>
  ),
  logout: (
    <>
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
      <path d="M9.5 8L5.5 12l4 4" />
      <path d="M5.5 12H14" />
    </>
  ),
  check: <path d="M4.5 12.5l5 5 10-11" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.2-3.2" />
    </>
  ),
  shield: <path d="M12 3l7 2.8v6.1c0 4.6-3 7.6-7 9.1-4-1.5-7-4.5-7-9.1V5.8z" />,
  alert: (
    <>
      <path d="M12 4L2.8 19.5h18.4z" />
      <path d="M12 10.2v4.2" />
      <circle cx="12" cy="17" r="0.6" fill="currentColor" stroke="none" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.2" />
      <circle cx="12" cy="8" r="0.6" fill="currentColor" stroke="none" />
    </>
  ),
  chevronRight: <path d="M9.5 6l6 6-6 6" />,
  chevronDown: <path d="M6 9.5l6 6 6-6" />,
  refresh: (
    <>
      <path d="M20 12a8 8 0 1 1-2.4-5.7" />
      <path d="M20 3.5V8h-4.5" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="M4.5 17.5l4.3-4.3 3 3 3.4-3.4 4.3 4.3" />
    </>
  ),
  camera: (
    <>
      <path d="M2.5 9.5A1.5 1.5 0 0 1 4 8h3l2-2.5h6L17 8h3a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18z" />
      <circle cx="12" cy="13" r="3.4" />
    </>
  ),
  send: (
    <>
      <path d="M21 3L10.5 13.5" />
      <path d="M21 3l-7 18-3.5-7.5L3 10z" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2.5" />
      <path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5" />
    </>
  ),
  rupee: <path d="M7 4.5h10M7 8.7h10M14.6 4.5c0 3.9-3.3 4.2-7.6 4.2l7.6 10.8" />,
  bank: (
    <>
      <path d="M4 9.5h16L12 4z" />
      <rect x="4.5" y="9.5" width="15" height="10" rx="1.5" />
      <path d="M8.5 13v3.5M12 13v3.5M15.5 13v3.5" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15.5" r="4" />
      <path d="M11 12.5l9-9M16.5 7l3 3" />
    </>
  ),
  trophy: (
    <>
      <path d="M8 4.5h8V10a4 4 0 0 1-8 0z" />
      <path d="M8 5.5H5a3 3 0 0 0 3.2 4M16 5.5h3a3 3 0 0 1-3.2 4" />
      <path d="M12 14v3.5M8.5 20.5h7" />
    </>
  ),
  swap: <path d="M4 8.5h15M15.5 5l3.5 3.5-3.5 3.5M20 15.5H5M8.5 12L5 15.5 8.5 19" />,
  menu: <path d="M4 6.5h16M4 12h16M4 17.5h16" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 2" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20l4.6-.9L20 7.7a2 2 0 0 0-2.9-2.9L5.7 16.4z" />
      <path d="M14.5 7.5l2.9 2.9" />
    </>
  ),
  flag: (
    <>
      <path d="M6 21V4.5" />
      <path d="M6 5h11.5l-2.5 3.5 2.5 3.5H6z" />
    </>
  ),
};

export function Icon({ name, size = 18, className = '', strokeWidth = 2 }) {
  const glyph = ICONS[name] || ICONS.info;
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {glyph}
    </svg>
  );
}

/* ---------------- small building blocks ---------------- */

export function Coins({ value, className = '', iconSize = 14, showIcon = true }) {
  return (
    <span className={`coins-val ${className}`}>
      {showIcon && <Icon name="coin" size={iconSize} className="coins-ic" />}
      {typeof value === 'number' ? value.toLocaleString('en-IN') : value}
    </span>
  );
}

export function Badge({ tone = 'muted', children, dot = false }) {
  return (
    <span className={`badge badge-${tone}`}>
      {dot && <span className="badge-dot" />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }) {
  const map = {
    pending: { tone: 'warn', label: 'Pending' },
    approved: { tone: 'green', label: 'Approved' },
    rejected: { tone: 'red', label: 'Rejected' },
    active: { tone: 'green', label: 'Active' },
    suspended: { tone: 'red', label: 'Suspended' },
  };
  const m = map[status] || { tone: 'muted', label: status };
  return (
    <Badge tone={m.tone} dot>
      {m.label}
    </Badge>
  );
}

export function EmptyState({ icon = 'info', title, sub }) {
  return (
    <div className="empty">
      <div className="empty-ic">
        <Icon name={icon} size={26} />
      </div>
      <div className="empty-t">{title}</div>
      {sub && <div className="empty-s">{sub}</div>}
    </div>
  );
}

export function StatCard({ icon, label, value, tone = '', sub }) {
  return (
    <div className={`stat ${tone}`}>
      <div className="stat-top">
        <span className="stat-ic">
          <Icon name={icon} size={16} />
        </span>
        {sub && <span className="stat-sub">{sub}</span>}
      </div>
      <div className="stat-v">{value}</div>
      <div className="stat-l">{label}</div>
    </div>
  );
}

export function CopyBtn({ text, label, big = false }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setDone(true);
    toast.success(label ? `${label} copied` : 'Copied');
    setTimeout(() => setDone(false), 1200);
  };
  if (big) {
    return (
      <button type="button" className="btn btn-gold" onClick={copy}>
        <Icon name={done ? 'check' : 'copy'} size={14} /> Copy {String(label || '').toLowerCase()}
      </button>
    );
  }
  return (
    <button type="button" className="copy-btn" onClick={copy} title="Copy" aria-label={`Copy ${label || ''}`}>
      <Icon name={done ? 'check' : 'copy'} size={14} />
    </button>
  );
}

export function Modal({ open, onClose, title, children, footer, width = 520 }) {
  useEffect(() => {
    if (open) {
      const onKey = (e) => e.key === 'Escape' && onClose?.();
      window.addEventListener('keydown', onKey);
      document.body.style.overflow = 'hidden';
      return () => {
        window.removeEventListener('keydown', onKey);
        document.body.style.overflow = '';
      };
    }
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" style={{ maxWidth: width }}>
        <div className="modal-head">
          <div className="modal-title">{title}</div>
          <button className="modal-x" onClick={onClose} aria-label="Close">
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function SectionTitle({ icon, children, right }) {
  return (
    <div className="section-title">
      <span className="section-title-ic">
        <Icon name={icon} size={15} />
      </span>
      <span className="section-title-t">{children}</span>
      {right && <span className="section-title-right">{right}</span>}
    </div>
  );
}

/* The owner's uploaded logo, or a built-in coin with the site's first letter.
   `src` overrides the saved logo (used by the owner's preview). */
export function Logo({ size = 34, withText = true, src }) {
  const { siteName, siteLogo, showSiteName } = useDB().settings;
  // unique per instance: several logos can be on screen at once
  const gid = 'lg' + useId().replace(/:/g, '');
  const image = src ?? siteLogo;
  const name = siteName || 'TossKing';
  const text = withText && (!image || String(showSiteName) !== '0');
  return (
    <span className="logo">
      {image ? (
        <img className="logo-img" src={image} alt={text ? '' : name} style={{ height: size, maxWidth: size * 4.5 }} />
      ) : (
        <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="18" fill={`url(#${gid})`} />
          <circle cx="20" cy="20" r="13.5" fill="none" stroke="rgba(122,82,0,.55)" strokeWidth="2" />
          <text x="20" y="26.5" fontSize="18" fontWeight="800" textAnchor="middle" fill="#6b4700" fontFamily="Barlow Condensed, Arial">
            {name.charAt(0).toUpperCase()}
          </text>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ffe08a" />
              <stop offset="55%" stopColor="#f5b40a" />
              <stop offset="100%" stopColor="#c07f04" />
            </linearGradient>
          </defs>
        </svg>
      )}
      {text && <span className="logo-t">{name}</span>}
    </span>
  );
}

/* dice pip layouts for the Lucky Dice game */
export const DIE_PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

export function Die({ value, rolling = false, size = '' }) {
  const on = DIE_PIPS[value] || DIE_PIPS[1];
  return (
    <div className={`die ${rolling ? 'rolling' : ''} ${size}`}>
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={`pip ${on.includes(i) ? 'on' : ''}`} />
      ))}
    </div>
  );
}

/* Deposit screenshot: uses the inline image when present, otherwise loads it on demand */
export function ProofImage({ deposit, className = '', style, onClick, alt = 'Payment proof' }) {
  const [src, setSrc] = useState(deposit.screenshot || '');
  const [state, setState] = useState(deposit.screenshot ? 'ok' : 'loading');

  useEffect(() => {
    let alive = true;
    if (deposit.screenshot) {
      setSrc(deposit.screenshot);
      setState('ok');
      return undefined;
    }
    setState('loading');
    fetchScreenshot(deposit)
      .then((v) => {
        if (!alive) return;
        setSrc(v);
        setState(v ? 'ok' : 'none');
      })
      .catch(() => alive && setState('none'));
    return () => {
      alive = false;
    };
  }, [deposit.id, deposit.screenshot]);

  if (state !== 'ok') {
    return (
      <span className={`term-ic ${className}`} style={style} title={state === 'loading' ? 'Loading…' : 'No screenshot'}>
        {state === 'loading' ? <span className="spinner" /> : <Icon name="image" size={18} />}
      </span>
    );
  }
  return <img src={src} className={className} style={style} onClick={onClick} alt={alt} />;
}
