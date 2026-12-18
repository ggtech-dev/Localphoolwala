import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** UPI payment link (any UPI app opens it). Without an amount the payer types it. */
export function upiLink({ upiId, name, amount, note }) {
  const p = new URLSearchParams({ pa: upiId, pn: name || 'LocalPhoolwala', cu: 'INR', ...(amount ? { am: Number(amount).toFixed(2) } : {}), ...(note ? { tn: note } : {}) });
  return `upi://pay?${p.toString().replace(/\+/g, '%20')}`;
}

/** A QR picture of a UPI link: used to test a city UPI ID before (and after) head office approves it */
export function UpiTestQr({ upiId, name, amount = 1, size = 160 }) {
  const [src, setSrc] = useState(null);
  const ok = /^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$/.test(upiId || '');
  const link = ok ? upiLink({ upiId, name, amount, note: 'LocalPhoolwala UPI test' }) : null;
  useEffect(() => {
    let live = true;
    if (link) QRCode.toDataURL(link, { width: size + 20, margin: 1, errorCorrectionLevel: 'M' }).then((d) => live && setSrc(d), () => live && setSrc(null));
    else setSrc(null);
    return () => { live = false; };
  }, [link, size]);
  if (!ok) return null;
  return src ? <img src={src} width={size} height={size} alt={`Test QR: pay ₹${amount} to ${upiId}`} style={{ borderRadius: 10, background: '#fff', padding: 4, border: '1px solid var(--line, #eee)' }} /> : null;
}
