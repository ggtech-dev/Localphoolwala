import { useCallback, useEffect, useState } from 'react';
import { Icon } from './icons.jsx';

/**
 * Photo / document viewer on the same page (no new window): large picture, ✕ to close, ‹ › between documents.
 * Private files (/api/files/…, KYC documents) are fetched with the signed-in token; PDFs show inside the viewer.
 *
 *   const [viewer, view] = usePhotoViewer(api);
 *   view([{ url, label }, …], startIndex)   …   {viewer}
 */
export function usePhotoViewer(api) {
  const [state, setState] = useState(null);   // { items, i }
  const view = useCallback((items, i = 0) => {
    const list = (Array.isArray(items) ? items : [items]).filter((x) => x?.url);
    if (list.length) setState({ items: list, i: Math.min(Math.max(i, 0), list.length - 1) });
  }, []);
  const viewer = state ? <PhotoViewer api={api} items={state.items} index={state.i} onIndex={(i) => setState((s) => ({ ...s, i }))} onClose={() => setState(null)} /> : null;
  return [viewer, view];
}

function PhotoViewer({ api, items, index, onIndex, onClose }) {
  const item = items[index];
  const [src, setSrc] = useState(null);       // { url, type }
  const [err, setErr] = useState(null);
  const [zoom, setZoom] = useState(false);
  const many = items.length > 1;
  const go = useCallback((d) => onIndex((index + d + items.length) % items.length), [index, items.length, onIndex]);

  // load: open files directly, private ones through the API with the token
  useEffect(() => {
    let live = true, made = null;
    setSrc(null); setErr(null); setZoom(false);
    const isPrivate = item.url.startsWith('/api/');
    if (!isPrivate) {
      setSrc({ url: item.url, type: /\.pdf($|\?)/i.test(item.url) ? 'pdf' : 'image' });
      return undefined;
    }
    api.fetchFile(item.url)
      .then((blob) => { if (!live) return; made = URL.createObjectURL(blob); setSrc({ url: made, type: blob.type === 'application/pdf' ? 'pdf' : 'image' }); })
      .catch((e) => live && setErr(e.message || 'Could not open the file'));
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [api, item.url]);

  // keys: Esc closes only the viewer (not the window behind it), arrows step through
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      else if (many && e.key === 'ArrowRight') go(1);
      else if (many && e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey, true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey, true); document.body.style.overflow = prev; };
  }, [go, many, onClose]);

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={item.label || 'Photo'} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="viewer-bar">
        <b className="viewer-title">{item.label || 'Photo'}{many ? <span className="viewer-count"> · {index + 1} / {items.length}</span> : null}</b>
        {src?.type === 'image' && <button type="button" className="viewer-btn" onClick={() => setZoom((z) => !z)} aria-label={zoom ? 'Fit to screen' : 'Zoom in'}>{zoom ? 'Fit' : 'Zoom'}</button>}
        <button type="button" className="viewer-btn close" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
      </div>
      <div className={`viewer-stage ${zoom ? 'zoom' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        {err ? <div className="viewer-msg">{err}</div>
          : !src ? <span className="spinner" />
          : src.type === 'pdf' ? <iframe className="viewer-pdf" src={src.url} title={item.label || 'Document'} />
          : <img src={src.url} alt={item.label || ''} onClick={() => setZoom((z) => !z)} />}
      </div>
      {many && <>
        <button type="button" className="viewer-nav prev" onClick={() => go(-1)} aria-label="Previous"><Icon name="back" /></button>
        <button type="button" className="viewer-nav next" onClick={() => go(1)} aria-label="Next"><Icon name="back" /></button>
      </>}
    </div>
  );
}
