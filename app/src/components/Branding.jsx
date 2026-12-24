import { useEffect } from 'react';
import { useDB } from '../store/db';

let defaultIcon = null;

/* Keeps the browser tab (title + icon) in step with the owner's site name and logo. */
export default function Branding() {
  const { siteName, siteLogo } = useDB().settings;
  useEffect(() => {
    document.title = siteName || 'TossKing';
  }, [siteName]);
  useEffect(() => {
    const link = document.querySelector('link[rel="icon"]');
    if (!link) return;
    if (!defaultIcon) defaultIcon = { href: link.href, type: link.type };
    link.type = siteLogo ? siteLogo.slice(5, siteLogo.indexOf(';')) : defaultIcon.type;
    link.href = siteLogo || defaultIcon.href;
  }, [siteLogo]);
  return null;
}
