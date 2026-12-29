// src/pages/Rates.js — every currency against one base, with sorting, filters and exports
import React, { memo, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ReactGA from 'react-ga4';
import CurrencyDropdown from '../CurrencyDropdown';
import currencyMapping from '../currencyMapping.json';
import { buildExportRows, toCSV, toJSONRates } from '../exportData';
import {
  EXCLUDED, crossRate, currencyName, formatAmount, formatDate, formatInputAmount, formatRate, matchesCurrency,
  minorUnits, priorityFirst, sortCodes, withMargin,
} from '../fx';
import { AmountInput, Band, BigLine, Field, Flag, LoadError, NumberInput } from '../ui';
import { useRates } from '../useLoad';
import './Rates.css';

const BASE_PRIORITY = ['USD', 'EUR', 'GBP', 'AUD', 'CAD', 'ZAR'];
const ALL_CODES     = priorityFirst(Object.keys(currencyMapping), BASE_PRIORITY); // until the rates arrive

const SORTS = [
  ['popular-asc',      'Most used'],
  ['code-asc',         'Code, A to Z'],
  ['code-desc',        'Code, Z to A'],
  ['numericCode-asc',  'Numeric code, low to high'],
  ['numericCode-desc', 'Numeric code, high to low'],
  ['currency-asc',     'Currency name, A to Z'],
  ['currency-desc',    'Currency name, Z to A'],
  ['location-asc',     'Country or region, A to Z'],
  ['location-desc',    'Country or region, Z to A'],
  ['rate-asc',         'Rate, low to high'],
  ['rate-desc',        'Rate, high to low'],
];

// `len` shrinks long figures so the columns always fit
const Fig = ({ as: Tag = 'td', children, className = '' }) => (
  <Tag className={`num fig ${className}`} style={{ '--len': children.length }}>{children}</Tag>
);

const SortArrow = ({ order }) => (
  <svg className="sort-arrow" aria-hidden="true" width="11" height="16" viewBox="0 0 11 16" fill="none"
    stroke="currentColor" strokeWidth={order ? 2.4 : 1.6} strokeLinecap="round" strokeLinejoin="round">
    {order !== 'desc' && <path d="M1.5 5.5l4-4 4 4" />}
    {order !== 'asc' && <path d="M1.5 10.5l4 4 4-4" />}
    <path d="M5.5 1.5v13" />
  </svg>
);

function RateCard({ row, showMargin, margin, base }) {
  return (
    <Link to={`/currency/${row.code}`} state={{ base }} className="rate-card">
      <span className="rate-card-head">
        <Flag countryCode={row.meta.countryCode} />
        <span className="rate-card-code">{row.code}</span>
        <span className="muted small rate-card-name">{currencyName(row.code)}</span>
      </span>
      <span className="rate-card-row"><span>Rate</span><span>{formatRate(row.rate)}</span></span>
      <Fig as="span">{formatAmount(row.converted, row.code)}</Fig>
      {showMargin && (
        <span className="rate-card-margin">
          <span className="rate-card-row"><span>With {margin}% margin</span><span>{formatRate(row.marginRate)}</span></span>
          <Fig as="span">{formatAmount(row.marginAmount, row.code)}</Fig>
        </span>
      )}
    </Link>
  );
}

function download(name, type, text) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function Rates({ onBase }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [amount, setAmount] = useState(() => {
    const p = searchParams.get('amount')?.replace(/,/g, '');
    return (p && p.length <= 16 && /^[0-9]+(\.[0-9]{0,4})?$/.test(p)) ? p : '1000';
  });
  const [chosen, setChosen] = useState(() => {
    const p = searchParams.get('base')?.toUpperCase();
    return (p && currencyMapping[p]) ? p : localStorage.getItem('fxping_base') || 'USD';
  });
  const [margin, setMargin] = useState(() => {
    const p = searchParams.get('margin');
    if (!p || !/^[0-9]+(\.[0-9]+)?$/.test(p) || !parseFloat(p)) return '';
    return String(Math.round(Math.min(parseFloat(p), 100) * 100000) / 100000);
  });
  const [find, setFind]             = useState('');
  const [sort, setSort]             = useState({ by: 'popular', order: 'asc' });
  const [filterSide, setFilterSide] = useState('gt');
  const [filterRate, setFilterRate] = useState('');
  const [view, setView] = useState(() => (localStorage.getItem('fxping_view') === 'cards' ? 'cards' : 'table'));
  const { status, data, retry } = useRates();
  const rates = data?.conversion_rates;
  // Fall back to the API's own base when the chosen one has no rate
  const base = !rates || rates[chosen] ? chosen : data.base_code || 'USD';

  if (window.location.hostname === 'fxping.co') {
    ReactGA.initialize('G-5RN2X8MD4P');
    ReactGA.send('pageview');
  }

  // Sync state → URL (replaceState so back button isn't polluted)
  useEffect(() => {
    setSearchParams({ base, amount: amount || '1000', margin: margin || '0' }, { replace: true });
  }, [base, amount, margin]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { onBase?.(base); }, [base, onBase]);

  const num       = parseFloat(amount) || 0;
  const marginPct = parseFloat(margin) || 0;

  const rows = useMemo(() => {
    if (!rates?.[base]) return [];
    const limit = parseFloat(filterRate);
    const codes = Object.keys(rates).filter(c => {
      if (EXCLUDED.includes(c) || !matchesCurrency(c, find)) return false;
      if (Number.isNaN(limit)) return true;
      const rate = crossRate(rates, base, c);
      return filterSide === 'gt' ? rate > limit : rate < limit;
    });
    return sortCodes(codes, { sortBy: sort.by, order: sort.order, rates }).map(code => {
      const rate = crossRate(rates, base, code);
      return {
        code, rate, meta: currencyMapping[code] || {},
        converted: num * rate,
        marginRate: withMargin(rate, marginPct),
        marginAmount: withMargin(num * rate, marginPct),
      };
    });
  }, [rates, base, num, marginPct, find, filterSide, filterRate, sort]);

  const changeMargin = e => {
    let raw = e.target.value;
    if (!/^[0-9]*\.?[0-9]*$/.test(raw)) return;
    // Cap at 5 decimal places — round the last digit if exceeded (e.g. from paste)
    if ((raw.split('.')[1] || '').length > 5) raw = String(Math.round(parseFloat(raw) * 100000) / 100000);
    if (parseFloat(raw) > 100) raw = '100';
    setMargin(raw);
  };

  const exportAs = format => {
    const exported = buildExportRows({ codes: rows.map(r => r.code), rates, base, amount, margin });
    if (format === 'csv') return download('exchange_rates.csv', 'text/csv', toCSV(exported));
    return download('exchange_rates.json', 'application/json', JSON.stringify({
      base, amount: num, margin: marginPct, timestamp: new Date().toISOString(), rates: toJSONRates(exported),
    }, null, 2));
  };

  const changeView = next => { setView(next); localStorage.setItem('fxping_view', next); };

  const heading = (key, label, className = '') => {
    const on = sort.by === key;
    const aria = on ? (sort.order === 'asc' ? 'ascending' : 'descending') : 'none';
    return (
      <th scope="col" className={className} aria-sort={aria}>
        <button type="button" className="sort"
          onClick={() => setSort({ by: key, order: on && sort.order === 'asc' ? 'desc' : 'asc' })}>
          {label}<SortArrow order={on ? sort.order : null} />
        </button>
      </th>
    );
  };

  const showMargin = marginPct > 0;
  const ready      = status === 'ready';
  const updated    = formatDate(data?.time_last_update_utc);

  return (
    <>
      <Band title="Exchange rates" big={<BigLine parts={num ? [`${formatInputAmount(num)} ${base}`, 'in', 'every', 'currency'] : ['Enter an amount']} />}>
        <div className="fields rates-fields">
          <Field id="amount" label="Amount" className="amount">
            <AmountInput id="amount" value={amount} onChange={setAmount} dp={Math.max(3, minorUnits(base))} />
          </Field>
          <Field id="base" label="Currency" className="pick">
            <CurrencyDropdown id="base" value={base} codes={rates ? priorityFirst(Object.keys(rates), BASE_PRIORITY) : ALL_CODES}
              onChange={c => { setChosen(c); localStorage.setItem('fxping_base', c); }} />
          </Field>
          <Field id="margin" label="Margin, %" className="rates-margin">
            <NumberInput id="margin" value={margin} onChange={changeMargin} />
          </Field>
          <Field id="find" label="Find a currency" className="find">
            <input id="find" className="input" type="search" autoComplete="off" placeholder="Name or code"
              value={find} onChange={e => setFind(e.target.value)} />
          </Field>
        </div>
      </Band>

      <main className="page rates">
        <div className="rates-top">
          <p className="muted" aria-live="polite">
            {ready && <>Mid-market rates{updated && <>, updated {updated}</>}. <span className="nowrap">{rows.length} {rows.length === 1 ? 'currency' : 'currencies'}</span></>}
            {status === 'loading' && 'Loading rates…'}
          </p>
          <div className="group" role="group" aria-label="Export this table">
            <span className="group-label">Export</span>
            <button type="button" className="btn-small" disabled={!rows.length} onClick={() => exportAs('csv')}>CSV</button>
            <button type="button" className="btn-small" disabled={!rows.length} onClick={() => exportAs('json')}>JSON</button>
          </div>
        </div>

        <div className="rates-tools">
          <div className="group group-sort">
            <label className="group-label" htmlFor="sort">Sort by</label>
            <select id="sort" className="select" value={`${sort.by}-${sort.order}`}
              onChange={e => { const [by, order] = e.target.value.split('-'); setSort({ by, order }); }}>
              {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="group group-view" role="group" aria-label="View">
            <button type="button" className="btn-small" aria-pressed={view === 'table'} onClick={() => changeView('table')}>Table</button>
            <button type="button" className="btn-small" aria-pressed={view === 'cards'} onClick={() => changeView('cards')}>Cards</button>
          </div>
          <div className="group group-filter" role="group" aria-label="Filter by rate">
            <label className="group-label" htmlFor="filter-side">Rate</label>
            <select id="filter-side" className="select" value={filterSide} onChange={e => setFilterSide(e.target.value)}>
              <option value="gt">above</option>
              <option value="lt">below</option>
            </select>
            <input className="select filter-rate" type="text" inputMode="decimal" autoComplete="off" aria-label="Rate limit"
              placeholder="Any" value={filterRate}
              onChange={e => { if (/^[0-9]*\.?[0-9]*$/.test(e.target.value)) setFilterRate(e.target.value); }} />
          </div>
        </div>

        {status === 'error' && <LoadError onRetry={retry} />}
        {status === 'loading' && <p className="status rates-loading">Loading rates…</p>}

        {rows.length > 0 && view === 'table' && (
          <table className={`table rates-table${showMargin ? ' has-margin' : ''}`}>
            <thead><tr>
              {heading('code', 'Code', 'col-code')}
              {heading('numericCode', 'Numeric', 'col-iso wide-only')}
              {heading('currency', 'Currency', 'wide-only')}
              {heading('rate', 'Rate', 'num col-rate')}
              {heading('rate', 'Mid-market', 'num col-fig')}
              {showMargin && heading('rate', 'With margin', 'num col-fig col-margin')}
            </tr></thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.code}>
                  <th scope="row">
                    <Link to={`/currency/${row.code}`} state={{ base }} className="rates-code">
                      <Flag countryCode={row.meta.countryCode} className="wide-only" />{row.code}
                    </Link>
                  </th>
                  <td className="col-iso wide-only">{row.meta.numericCode}</td>
                  <td className="wide-only two-line">{currencyName(row.code)}<small>{row.meta.location}</small></td>
                  <td className="num col-rate two-line">
                    {formatRate(row.rate)}{showMargin && <small>{formatRate(row.marginRate)}<span> with margin</span></small>}
                  </td>
                  <Fig className="mid">{formatAmount(row.converted, row.code)}</Fig>
                  {showMargin && <Fig className="col-margin">{formatAmount(row.marginAmount, row.code)}</Fig>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {rows.length > 0 && view === 'cards' && (
          <div className="rate-cards">
            {rows.map(row => <RateCard key={row.code} row={row} showMargin={showMargin} margin={margin} base={base} />)}
          </div>
        )}
        {ready && rows.length === 0 && (
          <p className="status" role="status">
            {find ? <>No currency matches “{find}”{filterRate && ' with that rate'}. Try a code such as GBP.</> : 'No currency has a rate in that range.'}
          </p>
        )}
      </main>
    </>
  );
}

// Only its own changes should redraw this long table
export default memo(Rates);
