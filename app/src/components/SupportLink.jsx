import React from 'react';

/* The owner types a link, email, phone number or plain text; make it tappable when we can. */
export default function SupportLink({ value }) {
  const v = String(value || '').trim();
  if (/^https:\/\/\S+$/i.test(v)) return <a href={v} target="_blank" rel="noopener noreferrer">{v.replace(/^https:\/\//i, '')}</a>;
  if (/^[^\s@:?]+@[^\s@:?]+\.[^\s@:?]+$/.test(v)) return <a href={`mailto:${v}`}>{v}</a>;
  if (/^\+?[\d\s-]{8,18}$/.test(v)) return <a href={`tel:${v.replace(/[\s-]/g, '')}`}>{v}</a>;
  return <b>{v}</b>;
}
