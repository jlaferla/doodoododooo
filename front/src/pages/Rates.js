// src/pages/Rates.js — every currency against one base, with sorting, filters and exports
import React, { memo, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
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
import { ExportMenu, RateFilter } from './RatesControls';
import './Rates.css';

const BASE_PRIORITY = ['USD', 'EUR', 'GBP', 'AUD', 'CAD', 'ZAR'];
const ALL_CODES     = priorityFirst(Object.keys(currencyMapping), BASE_PRIORITY); // until the rates arrive

// What each column sorts by, and how the line above the table words it
const COLUMNS = {
  code:   { by: 'code',        name: 'code',          asc: 'A to Z',       desc: 'Z to A' },
  number: { by: 'numericCode', name: 'numeric code',  asc: 'lowest first', desc: 'highest first' },
  name:   { by: 'currency',    name: 'currency name', asc: 'A to Z',       desc: 'Z to A' },
  rate:   { by: 'rate',        name: 'rate',          asc: 'lowest first', desc: 'highest first' },
  mid:    { by: 'rate',        name: 'amount',        asc: 'lowest first', desc: 'highest first' },
  after:  { by: 'rate',        name: 'amount',        asc: 'lowest first', desc: 'highest first' },
};

// `len` shrinks long figures so the columns always fit
const Fig = ({ children, className = '' }) => (
  <td className={`num fig ${className}`} style={{ '--len': children.length }}>{children}</td>
);

const SortArrow = ({ order }) => (
  <svg className="sort-arrow" aria-hidden="true" width="11" height="16" viewBox="0 0 11 16" fill="none"
    stroke="currentColor" strokeWidth={order ? 2.4 : 1.6} strokeLinecap="round" strokeLinejoin="round">
    {order !== 'desc' && <path d="M1.5 5.5l4-4 4 4" />}
    {order !== 'asc' && <path d="M1.5 10.5l4 4 4-4" />}
    <path d="M5.5 1.5v13" />
  </svg>
);

const phone = window.matchMedia?.('(max-width: 640px)'); // the width at which Rates.css drops the Rate column
const watchPhone = notify => {
  phone?.addEventListener?.('change', notify);
  return () => phone?.removeEventListener?.('change', notify);
};

// Setting or clearing a margin can hide the sorted column. Mid-market has the same order, so it stands in.
// Used only inside the small parts below: a turned phone must not redraw, and so recount, the whole page.
function useShownSort(sort, showMargin) {
  const isPhone = useSyncExternalStore(watchPhone, () => Boolean(phone?.matches));
  const hidden  = (sort?.column === 'after' && !showMargin) || (sort?.column === 'rate' && showMargin && isPhone);
  return hidden ? { ...sort, column: 'mid' } : sort;
}

function Headings({ sort, onSort, showMargin }) {
  const shown = useShownSort(sort, showMargin);
  // Lowest first, then highest first, then back to most used first
  const next = column => {
    if (shown?.column !== column) return { column, order: 'asc' };
    return shown.order === 'asc' ? { column, order: 'desc' } : null;
  };
  const heading = (column, label, className = '') => {
    const order = shown?.column === column ? shown.order : null;
    return (
      <th scope="col" className={`${className}${order ? ' is-sorted' : ''}`} aria-sort={{ asc: 'ascending', desc: 'descending' }[order] || 'none'}>
        <button id={`sort-${column}`} type="button" className="sort" onClick={() => onSort(next(column))}>
          {label}<SortArrow order={order} />
        </button>
      </th>
    );
  };
  return (
    <thead><tr>
      {heading('code', 'Code', 'col-code')}
      {heading('number', 'Numeric', 'col-iso wide-only')}
      {heading('name', 'Currency', 'wide-only')}
      {heading('rate', 'Rate', 'num col-rate')}
      {heading('mid', 'Mid-market', 'num col-fig')}
      {showMargin && heading('after', 'With margin', 'num col-fig col-margin')}
    </tr></thead>
  );
}

// The line under the count, and its Reset button. The button goes once pressed, so focus moves to the
// column that was sorted, or to the search field when nothing matches and there are no headings.
function Info({ children, sort, onSort, showMargin }) {
  const shown = useShownSort(sort, showMargin);
  const column = COLUMNS[shown?.column];
  const reset = () => {
    [`sort-${shown.column}`, 'sort-code', 'find'].some(id => {
      const el = document.getElementById(id);
      el?.focus();
      return el && document.activeElement === el;
    });
    onSort(null);
  };
  return (
    <div className={`rates-info${shown ? ' has-sort' : ''}`}>
      <div aria-live="polite">
        <p>{children}</p>
        {shown && <p>Sorted by {column.name}, {column[shown.order]}</p>}
      </div>
      {shown && <button type="button" className="reset" onClick={reset} aria-label="Reset sorting">Reset</button>}
    </div>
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
  const [sort, setSort]             = useState(null); // { column, order }, or null for most used first
  const [filterSide, setFilterSide] = useState('gt');
  const [filterRate, setFilterRate] = useState('');
  const { status, data, retry } = useRates();
  const rates = data?.conversion_rates;
  // Fall back to the API's own base when the chosen one has no rate
  const base = !rates || rates[chosen] ? chosen : data.base_code || 'USD';

  if (window.location.hostname === 'fxping.co') {
    ReactGA.initialize('G-5RN2X8MD4P');
    ReactGA.send('pageview');
  }

  // The cards view is gone, and with it the choice it saved
  useEffect(() => {
    try { localStorage.removeItem('fxping_view'); } catch { /* storage is blocked */ }
  }, []);

  // Sync state → URL (replaceState so back button isn't polluted)
  useEffect(() => {
    setSearchParams({ base, amount: amount || '1000', margin: margin || '0' }, { replace: true });
  }, [base, amount, margin]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { onBase?.(base); }, [base, onBase]);

  const num       = parseFloat(amount) || 0;
  const marginPct = parseFloat(margin) || 0;
  const showMargin = marginPct > 0;

  const rows = useMemo(() => {
    if (!rates?.[base]) return [];
    const limit = parseFloat(filterRate);
    const codes = Object.keys(rates).filter(c => {
      if (EXCLUDED.includes(c) || !matchesCurrency(c, find)) return false;
      if (Number.isNaN(limit)) return true;
      const rate = crossRate(rates, base, c);
      return filterSide === 'gt' ? rate > limit : rate < limit;
    });
    return sortCodes(codes, { sortBy: sort ? COLUMNS[sort.column].by : 'popular', order: sort?.order, rates }).map(code => {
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
        {status !== 'error' && (
          <div className="rates-top">
            <Info sort={ready ? sort : null} onSort={setSort} showMargin={showMargin}>
              {ready && updated && <><span className="long">Mid-market rates, updated</span><span className="short">Updated</span> {updated} · </>}
              {ready && `${rows.length} ${rows.length === 1 ? 'currency' : 'currencies'}`}
            </Info>
            <div className="rates-buttons">
              <RateFilter side={filterSide} rate={filterRate} onSide={setFilterSide} onRate={setFilterRate} disabled={!ready} />
              <ExportMenu onExport={exportAs} disabled={!rows.length} />
            </div>
          </div>
        )}

        {status === 'error' && <LoadError onRetry={retry} />}
        {status === 'loading' && <p className="status rates-loading" role="status">Loading rates…</p>}

        {rows.length > 0 && (
          <table className={`table rates-table${showMargin ? ' has-margin' : ''}`}>
            <Headings sort={sort} onSort={setSort} showMargin={showMargin} />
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
        {ready && rows.length === 0 && (
          <p className="status" role="status">
            {find ? <>No currency matches “{find}”{!Number.isNaN(parseFloat(filterRate)) && ' with that rate'}. Try a code such as GBP.</> : 'No currency has a rate in that range.'}
          </p>
        )}
      </main>
    </>
  );
}

// Only its own changes should redraw this long table
export default memo(Rates);
