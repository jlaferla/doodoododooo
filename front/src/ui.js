// src/ui.js — small pieces shared by the pages
import React, { useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { track } from './analytics';
import { cleanPastedAmount, inputWidth, isAmount, withCommas } from './fx';

// The coloured block under the header: plain-words title, big line, then the page's controls
export function Band({ title, big, children }) {
  return (
    <section className="band">
      {(title || big) && (
        <div className="band-head">
          {title && <h1 className="band-title" tabIndex={-1}>{title}</h1>}
          {big}
        </div>
      )}
      {children}
    </section>
  );
}

// Big result line. Each part stays on one line; the type shrinks when the longest part needs it.
export function BigLine({ parts, live = false, loading = false, as: Tag = 'p' }) {
  const longest = Math.max(...parts.map(p => p.length));
  return (
    <Tag className={`big${loading ? ' is-loading' : ''}`} style={{ '--len': longest }} aria-live={live ? 'polite' : undefined}>
      {parts.map((part, i) => <React.Fragment key={i}>{i > 0 && ' '}<span>{part}</span></React.Fragment>)}
    </Tag>
  );
}

export const Field = ({ id, label, className = '', children }) => (
  <div className={`field ${className}`}>
    <label id={`${id}-label`} htmlFor={id}>{label}</label>
    {children}
  </div>
);

// Text field whose type shrinks when a long number would not fit. `code` is a currency to show at its end.
export const NumberInput = ({ ref, value, code, ...props }) => (
  <span className={`number${code ? ' has-code' : ''}`} style={{ '--em': inputWidth(value) || 1 }}>
    <input ref={ref} className="input" type="text" inputMode="decimal" autoComplete="off" placeholder="0" value={value} {...props} />
    {code && <span className="number-code" aria-hidden="true">{code}</span>}
  </span>
);

// Amount field with thousands separators, digit limit and paste clean-up. `value` has no commas.
export function AmountInput({ id, value, onChange, dp = 2, ...props }) {
  const ref = useRef(null);
  const caret = useRef(null);   // digits before the cursor, until the next draw
  const [, redraw] = useState(0);

  const handleChange = e => {
    const { value: shown, selectionStart } = e.target;
    const raw = shown.replace(/,/g, '');
    if (!isAmount(raw, dp)) return;
    caret.current = shown.slice(0, selectionStart).replace(/,/g, '').length;
    redraw(n => n + 1);
    onChange(raw);
  };

  // Keep the cursor after the same digit once the commas have moved
  useLayoutEffect(() => {
    if (caret.current === null) return;
    const { value: shown } = ref.current;
    let pos = 0;
    for (let seen = 0; seen < caret.current && pos < shown.length; pos++) if (shown[pos] !== ',') seen++;
    caret.current = null;
    ref.current.setSelectionRange(pos, pos);
  });

  const handlePaste = e => {
    e.preventDefault();
    const raw = cleanPastedAmount(e.clipboardData.getData('text'), dp);
    if (raw !== null) onChange(raw);
  };

  return <NumberInput ref={ref} id={id} value={withCommas(value)} onChange={handleChange} onPaste={handlePaste} {...props} />;
}

export const SwapIcon = () => (
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>
  </svg>
);

export const SwapButton = ({ onClick, label = 'Swap currencies' }) => (
  <button type="button" className="swap" onClick={onClick} aria-label={label} title={label}>
    <SwapIcon />
  </button>
);

// The button disappears once pressed, so keyboard focus goes back to the top of the page
export const LoadError = ({ onRetry, children }) => (
  <div className="load-error" role="alert">
    <p>{children || 'We couldn’t load the exchange rates. Check your connection, or try again in a moment.'}</p>
    <button type="button" className="btn" onClick={() => { onRetry(); document.querySelector('h1')?.focus(); }}>Try again</button>
  </div>
);

export const Flag = ({ countryCode, className = '' }) => (countryCode ? (
  <img className={`flag ${className}`} alt="" width="24" height="18" loading="lazy"
    src={`https://flagcdn.com/24x18/${countryCode}.png`}
    srcSet={`https://flagcdn.com/48x36/${countryCode}.png 2x`} />
) : <span className={`flag ${className}`} />);

export const PartnerNote = () => <p className="partner-note">Partner link. We may earn a commission.</p>;

// When the picture can't load, as with an ad blocker, nothing is shown: no gap and no label on its own.
// `labelled` is for a place that already has the partner note.
export function WiseBanner({ href, alt, placement, labelled = false }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <div className="wise">
      <a href={href} rel="sponsored noopener noreferrer" target="_blank" onClick={() => track('partner_click', { placement })}>
        <img src="https://wise-creative.prf.hn/source/camref:1011l5EJVV/creativeref:1101l102638" width="1456" height="180" alt={alt}
          onError={() => setFailed(true)} />
      </a>
      {!labelled && <PartnerNote />}
    </div>
  );
}

// About, Privacy and Terms
export const LegalPage = ({ title, updated, children }) => {
  const { pathname } = useLocation();
  return (
    <>
      <Band big={<BigLine as="h1" parts={title.split(' ')} />}>
        <p className="band-lead">{updated}</p>
        <nav className="tabs" aria-label="About, privacy and terms">
          {[['/about', 'About'], ['/privacy', 'Privacy'], ['/terms', 'Terms']].map(([to, label]) => (
            <Link key={to} to={to} aria-current={pathname === to ? 'page' : undefined}>{label}</Link>
          ))}
        </nav>
      </Band>
      <main className="page"><div className="prose">{children}</div></main>
    </>
  );
};
