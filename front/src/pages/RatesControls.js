// src/pages/RatesControls.js — the Filter and Export buttons above the rates table, each with its own panel
import React, { useEffect, useRef, useState } from 'react';
import { withCommas } from '../fx';

const Icon = ({ children }) => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);

// Open state for a panel under a button. Closes on Escape, on a press outside and when focus moves on.
function usePanel() {
  const [open, setOpen] = useState(false);
  const wrapRef    = useRef(null);
  const triggerRef = useRef(null);
  const panelRef   = useRef(null);

  const close = () => { setOpen(false); triggerRef.current.focus(); };

  useEffect(() => {
    if (!open) return undefined;
    panelRef.current.scrollIntoView?.({ block: 'nearest' });
    const outside = e => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const wrapProps = {
    ref: wrapRef,
    onKeyDown: e => { if (open && e.key === 'Escape') { e.preventDefault(); close(); } },
    onBlur: e => { if (open && e.relatedTarget && !wrapRef.current.contains(e.relatedTarget)) setOpen(false); },
  };
  return { open, setOpen, close, wrapProps, triggerRef, panelRef };
}

const FORMATS = [
  { format: 'csv',  name: 'CSV',  hint: 'for Excel or Sheets' },
  { format: 'json', name: 'JSON', hint: 'for developers' },
];

export function ExportMenu({ disabled, onExport }) {
  const { open, setOpen, close, wrapProps, triggerRef, panelRef } = usePanel();
  const [active, setActive] = useState(0);

  useEffect(() => { if (open) panelRef.current.children[active].focus(); }, [open, active, panelRef]);

  const show = index => { setActive(index); setOpen(true); };
  const last = FORMATS.length - 1;

  const onMenuKey = e => {
    const next = { ArrowDown: active === last ? 0 : active + 1, ArrowUp: active ? active - 1 : last, Home: 0, End: last }[e.key];
    if (next !== undefined) { e.preventDefault(); setActive(next); }
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div className="popover popover-export" {...wrapProps}>
      <button ref={triggerRef} type="button" className="btn-small" disabled={disabled} aria-haspopup="menu" aria-expanded={open}
        onClick={() => (open ? close() : show(0))}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); show(0); }
          if (e.key === 'ArrowUp')   { e.preventDefault(); show(last); }
        }}>
        <Icon><path d="M12 3v12M7 10.5l5 5 5-5M4 20.5h16" /></Icon>Export
      </button>
      {open && (
        <div ref={panelRef} className="panel panel-menu" role="menu" aria-label="Export" onKeyDown={onMenuKey}>
          {FORMATS.map(({ format, name, hint }, i) => (
            <button key={format} type="button" role="menuitem" tabIndex={i === active ? 0 : -1}
              onClick={() => { onExport(format); close(); }}>
              <b>{name}</b> <span>{hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// `rate` is the text typed; the filter is on once it is a number
export function RateFilter({ side, rate, onSide, onRate, disabled }) {
  const { open, setOpen, close, wrapProps, triggerRef, panelRef } = usePanel();
  const inputRef = useRef(null);
  const active = !Number.isNaN(parseFloat(rate));
  const text = active ? `Rate ${side === 'gt' ? 'above' : 'below'} ${withCommas(rate.replace(/\.$/, ''))}` : 'Filter';

  useEffect(() => { if (open) inputRef.current.focus(); }, [open]);

  return (
    <div className="popover popover-filter" {...wrapProps}>
      <button ref={triggerRef} type="button" className={`btn-small${active ? ' is-on' : ''}`} disabled={disabled}
        aria-haspopup="dialog" aria-expanded={open} aria-label={active ? `Filter: ${text}` : undefined}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); } }}>
        <Icon><path d="M4 6h16M7 12h10M10.5 18h3" /></Icon>
        <span className="btn-text">{text}</span>
      </button>
      {open && (
        <div ref={panelRef} className="panel panel-filter" role="dialog" aria-label="Filter by rate">
          <p className="panel-title">Show rates</p>
          <div className="panel-sides" role="group" aria-label="Above or below">
            <button type="button" className="btn-small" aria-pressed={side === 'gt'} onClick={() => onSide('gt')}>Above</button>
            <button type="button" className="btn-small" aria-pressed={side === 'lt'} onClick={() => onSide('lt')}>Below</button>
          </div>
          <input ref={inputRef} type="text" inputMode="decimal" autoComplete="off" aria-label="Rate" placeholder="Any rate"
            value={rate} maxLength={14}
            onKeyDown={e => {
              if (e.key !== 'Enter') return;
              e.preventDefault(); // or the same key press would go on to click the button that gets focus
              close();
            }}
            onChange={e => { if (/^[0-9]*\.?[0-9]*$/.test(e.target.value)) onRate(e.target.value); }} />
          <div className="panel-sides">
            <button type="button" className="btn-small" onClick={() => { onRate(''); inputRef.current.focus(); }}>Clear</button>
            <button type="button" className="btn-small btn-done" onClick={close}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
