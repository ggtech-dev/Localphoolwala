import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { money } from '@phoolwala/shared/format.js';
import { useT, tr } from '@phoolwala/shared/i18n.jsx';

/** UPI payment link for the city's own account (any UPI app opens it) */
export function upiLink({ upiId, name, amount, note }) {
  const p = new URLSearchParams({ pa: upiId, pn: name || 'LocalPhoolwala', am: Number(amount).toFixed(2), cu: 'INR', tn: note || '' });
  return `upi://pay?${p.toString().replace(/\+/g, '%20')}`;
}

/** QR the customer scans to pay the exact order amount into the city's UPI account */
export default function UpiQr({ upiId, name, qrUrl, amount, note }) {
  const [src, setSrc] = useState(null);
  const [scanner, setScanner] = useState(false);   // the city's own printed scanner (approved by head office), a backup
  const link = upiId ? upiLink({ upiId, name, amount, note }) : null;
  useEffect(() => {
    let live = true;
    if (link) QRCode.toDataURL(link, { width: 220, margin: 1, errorCorrectionLevel: 'M' }).then((d) => live && setSrc(d), () => live && setSrc(null));
    return () => { live = false; };
  }, [link]);

  if (!upiId) {
    return <div className="upi-card"><p className="small" style={{ margin: 0 }}>{tr('The city UPI ID is not set yet. Ask the customer to pay to the city QR at the shop counter, or collect cash.')}</p></div>;
  }
  if (scanner && qrUrl) {
    return (
      <div className="upi-card upi-scanner">
        <img src={qrUrl} alt={`City UPI scanner of ${name || upiId}`} />
        <div className="grow">
          <div className="kicker">{tr('City scanner')}</div>
          <p className="small" style={{ margin: '.2rem 0' }}>{tr('Customer scans and types this amount:')}</p>
          <div className="upi-amount">{money(amount, { exact: true })}</div>
          <div className="small"><b>{name || 'LocalPhoolwala'}</b></div>
          <p className="tiny muted" style={{ margin: '.4rem 0' }}>{tr('Check the amount on the customer’s “paid” screen before you tap delivered.')}</p>
          <button type="button" className="btn sm secondary" onClick={() => setScanner(false)}>{tr('Back to the amount QR')}</button>
        </div>
      </div>
    );
  }
  return (
    <div className="upi-card">
      {src ? <img src={src} width="200" height="200" alt={`UPI QR to pay ${money(amount, { exact: true })} to ${name || upiId}`} /> : <div className="upi-qr-blank"><span className="spinner" /></div>}
      <div className="grow">
        <div className="kicker">{tr('Customer scans & pays')}</div>
        <div className="upi-amount">{money(amount, { exact: true })}</div>
        <div className="small"><b>{name || 'LocalPhoolwala'}</b></div>
        <div className="small muted mono">{upiId}</div>
        <p className="tiny muted" style={{ margin: '.4rem 0 0' }}>{tr('Money goes straight to the city account. See the green “paid” screen on the customer’s phone before you tap delivered.')}</p>
        {qrUrl && <button type="button" className="btn sm secondary" style={{ marginTop: '.5rem' }} onClick={() => setScanner(true)}>{tr('QR not working? Show city scanner')}</button>}
      </div>
    </div>
  );
}
