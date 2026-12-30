// src/CurrencyDropdown.js — searchable currency picker
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import currencyMapping from './currencyMapping.json';
import { currencyName, matchesCurrency } from './fx';
import { Flag } from './ui';
import './CurrencyDropdown.css';

const PANEL_WIDTH = 320;

// Codes that start with the text come before names and places that contain it
const search = (codes, text) => {
  const q = text.trim().toLowerCase();
  const found = codes.filter(c => matchesCurrency(c, q));
  const starts = c => c.toLowerCase().startsWith(q);
  return q ? [...found.filter(starts), ...found.filter(c => !starts(c))] : found;
};

export const Chevron = () => (
  <svg className="cdd-chevron" aria-hidden="true" width="12" height="8" viewBox="0 0 12 8" fill="none">
    <path d="M1.5 1.5 6 6l4.5-4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
  </svg>
);

export default function CurrencyDropdown({
  id,        // the label is expected to be `${id}-label`
  value,
  onChange,  // called with code string
  codes,     // array of currency codes to show
}) {
  const [open, setOpen]     = useState(false);
  const [text, setText]     = useState('');
  const [active, setActive] = useState(0);
  const [place, setPlace]   = useState({});
  const wrapRef    = useRef(null);
  const triggerRef = useRef(null);
  const inputRef   = useRef(null);
  const listRef    = useRef(null);
  const listId     = useId();

  const options = useMemo(() => search(codes, text), [codes, text]);

  const show = (initial = '') => {
    const rect  = wrapRef.current.getBoundingClientRect();
    const room  = document.documentElement.clientWidth;
    const width = Math.min(Math.max(rect.width, PANEL_WIDTH), room - 16);
    const left  = Math.min(Math.max(rect.left, 8), room - width - 8);
    setPlace({ width, left: left - rect.left });
    setText(initial);
    setActive(initial ? 0 : Math.max(0, codes.indexOf(value)));
    setOpen(true);
  };
  const close = () => { setOpen(false); triggerRef.current?.focus(); };
  const choose = code => { if (code) onChange(code); close(); };

  useEffect(() => {
    if (!open) return undefined;
    inputRef.current.focus();
    inputRef.current.parentElement.scrollIntoView?.({ block: 'nearest' });
    const outside = e => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const item = list?.children[active];
    if (!item) return;
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
    }
  }, [open, active, options]);

  const onTriggerKey = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show(); }
    else if (/^[a-z]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); show(e.key); }
  };

  const onInputKey = e => {
    const last = options.length - 1;
    const moves = {
      ArrowDown: Math.min(active + 1, last), ArrowUp: Math.max(active - 1, 0),
      PageDown: Math.min(active + 8, last), PageUp: Math.max(active - 8, 0),
    };
    if (e.key in moves) { e.preventDefault(); setActive(Math.max(0, moves[e.key])); }
    else if (e.key === 'Enter') { e.preventDefault(); if (options[active]) choose(options[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };

  return (
    <div className="cdd" ref={wrapRef}
      onBlur={e => { if (open && e.relatedTarget && !wrapRef.current.contains(e.relatedTarget)) setOpen(false); }}>
      <button ref={triggerRef} id={id} type="button" className="input cdd-trigger"
        aria-haspopup="listbox" aria-expanded={open} aria-labelledby={`${id}-label ${id}`}
        onClick={() => (open ? close() : show())} onKeyDown={onTriggerKey}>
        <Flag countryCode={currencyMapping[value]?.countryCode} />
        <span className="cdd-code">{value || '-'}</span>
        <Chevron />
      </button>

      {open && (
        <div className="cdd-panel" style={place}>
          <input ref={inputRef} type="text" className="cdd-search" value={text}
            role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
            aria-activedescendant={options[active] ? `${listId}-${options[active]}` : undefined}
            aria-label="Search currencies" placeholder="Search currency…" autoComplete="off" spellCheck="false"
            onChange={e => { setText(e.target.value); setActive(0); }} onKeyDown={onInputKey} />
          <div ref={listRef} id={listId} className="cdd-list" role="listbox" tabIndex={-1} aria-labelledby={`${id}-label`}
            onMouseDown={e => e.preventDefault()}>
            {options.map((c, i) => (
              <div key={c} id={`${listId}-${c}`} role="option" aria-selected={c === value}
                className={`cdd-option${i === active ? ' is-active' : ''}`} onClick={() => choose(c)}>
                <Flag countryCode={currencyMapping[c]?.countryCode} />
                <span className="cdd-code">{c}</span>
                <span className="cdd-name">{currencyName(c)}</span>
              </div>
            ))}
          </div>
          {options.length === 0 && <p className="cdd-empty" role="status">No currencies found</p>}
        </div>
      )}
    </div>
  );
}
