// src/Header.js
import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { chartLink } from './fx';
import { countTool } from './usage';

const IconMoon = () => <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>;
const IconSun = () => (
  <>
    <circle cx="12" cy="12" r="4.2"/>
    <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3 7 7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/>
  </>
);

function Header({ base, darkMode, onToggleDark }) {
  const { pathname, state } = useLocation();
  const onChart = pathname.startsWith('/currency/');
  const charts  = onChart ? { to: pathname, state } : chartLink(base);

  const items = [
    { label: 'Convert',     to: '/',            on: pathname === '/' },
    { label: 'Rates',       to: '/rates',       on: pathname === '/rates' },
    { label: 'Fee checker', to: '/fee-checker', on: pathname === '/fee-checker' },
    { label: 'Charts',      ...charts,          on: onChart },
    { label: 'Guides',      to: '/blog',        on: pathname === '/blog', within: pathname.startsWith('/blog/') },
  ];
  const themeLabel = darkMode ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <header className="site-header">
      <Link to="/" className="logo" aria-label="FX Ping home">
        <b>FX</b><span className="logo-dot" /><span>Ping</span>
      </Link>
      <nav className="site-nav" aria-label="Main">
        {items.map(({ label, to, state: linkState, on, within }) => (
          <Link key={label} to={to} state={linkState} aria-current={on ? 'page' : within ? 'true' : undefined}>{label}</Link>
        ))}
      </nav>
      <button type="button" className="btn-theme" onClick={() => { onToggleDark(); countTool('theme', false); }} aria-label={themeLabel} title={themeLabel}>
        <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {darkMode ? <IconSun /> : <IconMoon />}
        </svg>
      </button>
    </header>
  );
}

export default Header;
