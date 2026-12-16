// Inline SVG icons (stroke style). Emoji look different on Android, Samsung, iPhone and Windows;
// these render identically everywhere and follow the text colour (currentColor).
const PATHS = {
  home: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" /></>,
  flower: <><circle cx="12" cy="9" r="2.4" /><path d="M12 6.6c0-2.2 1.2-3.6 2.6-3.6S17 4.6 15.9 6.6 12 9 12 9" /><path d="M12 6.6C12 4.4 10.8 3 9.4 3S7 4.6 8.1 6.6 12 9 12 9" /><path d="M14.4 9c2.2 0 3.6 1.2 3.6 2.6s-1.6 2.4-3.6 1.3S12 9 12 9" /><path d="M9.6 9C7.4 9 6 10.2 6 11.6s1.6 2.4 3.6 1.3S12 9 12 9" /><path d="M12 11.4V21" /><path d="M12 17c-2.5 0-4-1.3-4.5-3 2.3 0 3.8.9 4.5 3Zm0-1c2.3-.2 3.8-1.4 4.4-3.2-2.3.1-3.8 1.1-4.4 3.2Z" /></>,
  // temple (gopuram): the Pooja Samagri tab
  temple: <><path d="M12 1.8v1.6" /><path d="M10.4 4.2h3.2l.5 2.4H9.9Z" /><path d="M9.1 6.6h5.8l.7 3H8.4Z" /><path d="M7.8 9.6h8.4l.9 3.4H6.9Z" /><path d="M4 13h16v8H4Z" /><path d="M2.5 21h19" /><path d="M10 21v-3.2a2 2 0 0 1 4 0V21" /><path d="M6.6 16v2.5M17.4 16v2.5" /></>,
  // kalasam (pooja pot with coconut and mango leaves): the Pooja Samagri tab
  kalasam: <><circle cx="12" cy="5.9" r="3.3" /><path d="M9.4 9.5C6.5 9.9 3.6 8.8 2.1 6.3c2.9-.5 5.8.5 7.4 3Z" /><path d="M14.6 9.5c2.9.4 5.8-.7 7.3-3.2-2.9-.5-5.8.5-7.4 3Z" /><path d="M6.8 10.3h10.4" /><path d="M8 10.3 7 12.9C4.7 14.2 3.5 15.9 3.5 17.7c0 2.5 3.8 3.8 8.5 3.8s8.5-1.3 8.5-3.8c0-1.8-1.2-3.5-3.5-4.8l-1-2.6" /><path d="M4.3 16.2h15.4" /></>,
  // diya (pooja lamp): flame over a clay bowl
  lamp: <><path d="M12 3c1.8 2.2 2.6 3.8 2.6 5.2a2.6 2.6 0 0 1-5.2 0C9.4 6.8 10.2 5.2 12 3Z" /><path d="M3 13h18c-.6 3.6-4.4 6-9 6s-8.4-2.4-9-6Z" /><path d="M9.5 21h5" /></>,
  fruit: <><path d="M12 7.5c-1.6-1-4.3-1.3-6 .4-2.3 2.3-1.6 7 .6 9.9 1.4 1.8 3 2.7 4.3 2.2.7-.3.9-.3 1.1-.3s.4 0 1.1.3c1.3.5 2.9-.4 4.3-2.2 2.2-2.9 2.9-7.6.6-9.9-1.7-1.7-4.4-1.4-6-.4Z" /><path d="M12 7.5c0-2 .8-3.5 2.5-4.5" /><path d="M12.5 5.5c1.5-.3 3-.1 3.8.8-1.5.6-2.8.5-3.8-.8Z" /></>,
  package: <><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" /><path d="m3 8 9 5 9-5" /><path d="M12 13v8" /><path d="m7.5 5.5 9 5" /></>,
  cart: <><circle cx="9" cy="20" r="1.4" /><circle cx="18" cy="20" r="1.4" /><path d="M2.5 3h2.6l2.3 11.2a1.5 1.5 0 0 0 1.5 1.3h8.9a1.5 1.5 0 0 0 1.5-1.2L21 7H6" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  bell: <><path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" /></>,
  calendar: <><rect x="3" y="4.5" width="18" height="17" rx="2.5" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4" /></>,
  download: <><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17" /></>,
  close: <><path d="M6 6l12 12M18 6 6 18" /></>,
  chevron: <><path d="m9 5 7 7-7 7" /></>,
  arrow: <><path d="M4 12h16" /><path d="m14 6 6 6-6 6" /></>,
  phone: <><path d="M5 3h3.5l1.8 4.5-2.3 1.4a11 11 0 0 0 7.1 7.1l1.4-2.3L21 15.5V19a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2Z" /></>,
  chat: <><path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20.5l1.6-5.1A8.5 8.5 0 1 1 21 11.5Z" /></>,
  leaf: <><path d="M5 19C5 10 10 4.5 20 4c.4 9.5-5 15-13.5 15" /><path d="M5 19c3-4.5 6-7 10-9" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  shield: <><path d="M12 3 4.5 6v5.5c0 4.8 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.7 7.5-9.5V6L12 3Z" /><path d="m8.8 12 2.2 2.2 4.3-4.4" /></>,
  wallet: <><rect x="3" y="6" width="18" height="14" rx="2.5" /><path d="M3 10h18" /><path d="M16 15h2" /><path d="M6 6V5a2 2 0 0 1 2.4-2l9.6 2" /></>,
  gift: <><rect x="3" y="8" width="18" height="4.5" rx="1" /><path d="M5 12.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7.5" /><path d="M12 8v13" /><path d="M12 8c-1-3-4.5-4.5-5.5-2.5S9 8 12 8Zm0 0c1-3 4.5-4.5 5.5-2.5S15 8 12 8Z" /></>,
  share: <><path d="M12 15V3" /><path d="m7.5 7.5 4.5-4.5 4.5 4.5" /><path d="M7 10H5.5A1.5 1.5 0 0 0 4 11.5v8A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H17" /></>,
  plusSquare: <><rect x="3.5" y="3.5" width="17" height="17" rx="3.5" /><path d="M12 8v8M8 12h8" /></>,
  menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  pin: <><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  sparkle: <><path d="M12 3c.6 4.2 2.8 6.4 7 7-4.2.6-6.4 2.8-7 7-.6-4.2-2.8-6.4-7-7 4.2-.6 6.4-2.8 7-7Z" /><path d="M19 15.5c.2 1.4.9 2.1 2.3 2.3-1.4.2-2.1.9-2.3 2.3-.2-1.4-.9-2.1-2.3-2.3 1.4-.2 2.1-.9 2.3-2.3Z" /></>,
  store: <><path d="M4 9.5 5.5 4h13L20 9.5" /><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" /><path d="M5.5 12v8h13v-8" /><path d="M10 20v-4.5h4V20" /></>,
  bike: <><circle cx="6" cy="16.5" r="3" /><circle cx="18" cy="16.5" r="3" /><path d="M6 16.5h5l3-6h3.5" /><path d="M9 9.5h4" /><path d="m14 10.5 4 6" /></>,
  truck: <><path d="M2.5 6.5A1.5 1.5 0 0 1 4 5h9.5v11H2.5V6.5Z" /><path d="M13.5 9h4l3.5 3.8V16h-7.5" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></>,
  repeat: <><path d="M17 2.5 20.5 6 17 9.5" /><path d="M3.5 11V9.5A3.5 3.5 0 0 1 7 6h13.5" /><path d="M7 21.5 3.5 18 7 14.5" /><path d="M20.5 13v1.5A3.5 3.5 0 0 1 17 18H3.5" /></>,
  check: <><path d="m5 12.5 4.5 4.5L19 7.5" /></>,
};

export function Icon({ name, size = 22, stroke = 1.8, className = '', title }) {
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : 'true'}
      role={title ? 'img' : undefined}
      focusable="false"
    >
      {title && <title>{title}</title>}
      {PATHS[name]}
    </svg>
  );
}

/** Brand mark: a marigold (banthi) on a saffron tile — same artwork as the app icon */
export function Logo({ size = 34 }) {
  const outer = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" className="logo-mark">
      <defs>
        <linearGradient id="lg-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c2410c" />
          <stop offset="1" stopColor="#7c2d12" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#lg-bg)" />
      <g transform="translate(32 32)">
        {outer.map((a) => <ellipse key={a} cx="0" cy="-14" rx="6" ry="9" transform={`rotate(${a})`} fill="#fbbf24" />)}
        {outer.map((a) => <ellipse key={a} cx="0" cy="-9" rx="4.5" ry="7" transform={`rotate(${a + 15})`} fill="#f59e0b" />)}
        <circle r="7" fill="#ea580c" />
        <circle r="3.2" fill="#9a3412" />
      </g>
    </svg>
  );
}
