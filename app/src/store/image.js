export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/* Shrink an uploaded logo to fit maxW x maxH (transparency kept) and under maxChars as a data URL. */
export async function prepareLogo(file, maxW, maxH, maxChars) {
  const img = new Image();
  img.src = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
  await img.decode();
  for (const k of [1, 0.7, 0.5, 0.35]) {
    const scale = Math.min(1, maxW / img.width, maxH / img.height) * k;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * scale));
    c.height = Math.max(1, Math.round(img.height * scale));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/png');
    if (out.length <= maxChars) return out;
  }
  throw new Error('too big');
}
