// English / తెలుగు for the rider and shop apps.
// The English text is the key: t('Accept order') → 'ఆర్డర్ అంగీకరించండి' when Telugu is on.
// A text with no Telugu yet simply stays English, so nothing ever shows blank.
// Each app registers its dictionary once in main.jsx: registerStrings({ te: {...} }).
// The city admin and head office consoles register nothing, so they stay English.
import { useSyncExternalStore } from 'react';

const KEY = 'phoolwala.staff.lang';
const dict = { te: {} };
const listeners = new Set();
let lang = (() => { try { return localStorage.getItem(KEY) === 'te' ? 'te' : 'en'; } catch { return 'en'; } })();

export const getLang = () => lang;
export function setLang(next) {
  lang = next === 'te' ? 'te' : 'en';
  try { localStorage.setItem(KEY, lang); } catch { /* private mode */ }
  document.documentElement.lang = lang;
  listeners.forEach((fn) => fn());
}
export function registerStrings(more) { Object.assign(dict.te, more.te || {}); }
export const hasTelugu = () => Object.keys(dict.te).length > 0;

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m)) : s);
/** Plain function (outside React components): tr('Hello {name}', { name }) */
export const tr = (text, vars) => fill((lang === 'te' && dict.te[text]) || text, vars);

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function useLang() { return useSyncExternalStore(subscribe, getLang, getLang); }
/** const t = useT(); t('Accept order') — re-renders when the language changes */
export function useT() { useLang(); return tr; }

/** "తెలుగు" / "English" button for the top bar and sign-in screens */
export function LangSwitch({ className = 'btn sm ghost lang-switch' }) {
  const l = useLang();
  if (!hasTelugu()) return null;
  return (
    <button type="button" className={className} onClick={() => setLang(l === 'te' ? 'en' : 'te')} aria-label={l === 'te' ? 'Switch to English' : 'తెలుగులోకి మార్చండి'}>
      {l === 'te' ? 'English' : 'తెలుగు'}
    </button>
  );
}
if (typeof document !== 'undefined') document.documentElement.lang = lang;
