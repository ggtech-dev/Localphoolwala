import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Icon } from './icons.jsx';
import { Avatar, Loading } from './ui.jsx';
import { InstallStrip } from './pwa.jsx';
import { LangSwitch, useLang, tr } from './i18n.jsx';

// ---------------------------------------------------------------------------
// Session: who is signed in to this app
// ---------------------------------------------------------------------------
const SessionCtx = createContext(null);

/** <SessionProvider api={api} loadMe={() => api.get('/shop/me')}> — user is null when signed out */
export function SessionProvider({ api, loadMe, onSignOut, children }) {
  const [state, setState] = useState({ user: undefined });
  const refresh = useCallback(async () => {
    if (!api.getToken()) { setState({ user: null }); return null; }
    try { const u = await loadMe(); setState({ user: u }); return u; } catch (e) {
      if (e.status === 401 || e.status === 403 || e.status === 404) { api.setToken(null); setState({ user: null }); return null; }
      setState({ user: null, error: e }); return null;
    }
  }, [api, loadMe]);
  useEffect(() => { refresh(); return api.onToken((t) => { if (!t) setState({ user: null }); }); }, [api, refresh]);
  const signIn = async (token) => { api.setToken(token); return refresh(); };
  const signOut = () => { onSignOut?.(); api.setToken(null); setState({ user: null }); };
  return <SessionCtx.Provider value={{ ...state, refresh, signIn, signOut, setUser: (user) => setState({ user }) }}>{children}</SessionCtx.Provider>;
}
export const useSession = () => useContext(SessionCtx);

/** Shows children only when signed in; otherwise the given sign-in screen */
export function Gate({ signIn, children }) {
  const s = useSession();
  if (s.user === undefined) return <Loading text="Loading…" />;
  if (!s.user) return signIn;
  return children;
}

export function Brand({ sub, to = '/' }) {
  return (
    <NavLink to={to} className="brand" aria-label="LocalPhoolwala home">
      <img src="/logo.svg" alt="" />
      <span>LocalPhoolwala{sub && <small>{tr(sub)}</small>}</span>
    </NavLink>
  );
}

// ---------------------------------------------------------------------------
// Mobile shell: top bar + bottom tab bar
// tabs: [{ to, label, icon, badge }]
// ---------------------------------------------------------------------------
export function MobileShell({ sub, right, tabs, children, header, top }) {
  const { pathname } = useLocation();
  const lang = useLang(); // switching English / తెలుగు redraws every screen
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <Brand sub={sub} />
          <div className="grow">{header}</div>
          <LangSwitch />
          {right}
        </div>
      </header>
      <main className="page" key={lang}><InstallStrip />{top}{children}</main>
      {tabs && (
        <nav className="bottom-nav" aria-label="Main">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              <Icon name={t.icon} />
              <span>{tr(t.label)}</span>
              {t.badge ? <span className="bubble">{t.badge}</span> : null}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Console shell (city admin / head office): sidebar + header
// nav: [{ section } | { to, label, icon, count }]
// ---------------------------------------------------------------------------
export function ConsoleShell({ sub, nav, user, onSignOut, title, actions, children }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [pathname]);
  return (
    <div className="console">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <Brand sub={sub} />
        <nav>
          {nav.map((n, i) => n.section ? <div key={i} className="nav-label">{n.section}</div> : (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              <Icon name={n.icon} /> {n.label} {n.count ? <span className="count">{n.count}</span> : null}
            </NavLink>
          ))}
        </nav>
        <div className="me">
          <Avatar name={user?.name} />
          <div className="grow">
            <div className="strong ellipsis" style={{ color: '#fff' }}>{user?.name}</div>
            <div className="tiny ellipsis" style={{ color: '#a8937c' }}>{user?.email}</div>
          </div>
          <button className="btn icon sm ghost" style={{ color: '#d8c7b2' }} onClick={onSignOut} title="Sign out" aria-label="Sign out"><Icon name="logout" size={18} /></button>
        </div>
      </aside>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <div className="main">
        <header className="main-head">
          <button className="btn icon secondary menu-toggle" onClick={() => setOpen(true)} aria-label="Menu"><Icon name="menu" /></button>
          <h1 className="grow ellipsis">{title}</h1>
          {actions}
        </header>
        <div className="main-body"><InstallStrip />{children}</div>
      </div>
    </div>
  );
}

/** Sets the console header title from inside a page */
const TitleCtx = createContext(() => {});
export const TitleProvider = TitleCtx.Provider;
export function useTitle(title) {
  const set = useContext(TitleCtx);
  useEffect(() => { set(title); document.title = `${title} · LocalPhoolwala`; }, [title, set]);
}
