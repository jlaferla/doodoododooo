// src/pages/Converter.js — home page currency converter
import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CurrencyDropdown from '../CurrencyDropdown';
import { useTrackResult } from '../analytics';
import currencyMapping from '../currencyMapping.json';
import {
  POPULAR, clipDecimals, crossRate, currencyName, formatAmount, formatInputAmount, formatRate, minorUnits,
  priorityFirst, withMargin,
} from '../fx';
import { load, save } from '../storage';
import { AmountInput, Band, BigLine, Field, LoadError, NumberInput, SwapButton, WiseBanner } from '../ui';
import { useRates } from '../useLoad';

const PRIORITY  = ['USD', 'EUR', 'GBP', 'AUD', 'CAD', 'AED', 'ZAR'];
const ALL_CODES = priorityFirst(Object.keys(currencyMapping), PRIORITY); // until the rates arrive

const known = code => (code && currencyMapping[code.toUpperCase()] ? code.toUpperCase() : null);

export default function Converter({ onBase }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [from, setFrom] = useState(() => known(searchParams.get('from')) || known(load('fxping_base')) || 'USD');
  const [to, setTo]     = useState(() => known(searchParams.get('to')) || 'EUR');
  const [amount, setAmount] = useState(() => {
    const p = searchParams.get('amount')?.replace(/,/g, '');
    return (p && p.length <= 16 && /^[0-9]+(\.[0-9]+)?$/.test(p)) ? clipDecimals(p, minorUnits(from)) : '1000';
  });
  const [margin, setMargin] = useState(() => {
    const p = searchParams.get('m');
    return (p && /^[0-9]+(\.[0-9]+)?$/.test(p) && parseFloat(p) <= 100) ? p : '';
  });
  const { status, data, retry } = useRates();
  const rates = data?.conversion_rates;
  const codes = rates ? priorityFirst(Object.keys(rates), PRIORITY) : ALL_CODES;

  // SEO
  useEffect(() => {
    const prev = document.title;
    document.title = 'FX Ping — Free Currency Converter | Live Exchange Rates';
    const desc = document.querySelector('meta[name="description"]');
    const prevDesc = desc?.getAttribute('content');
    if (desc) desc.setAttribute('content', 'Convert any currency instantly with live mid-market rates. Free currency converter covering 150+ currencies — no hidden fees, no markup.');
    return () => {
      document.title = prev;
      if (desc && prevDesc) desc.setAttribute('content', prevDesc);
    };
  }, []);

  // Sync state → URL (replaceState so back button isn't polluted)
  useEffect(() => {
    const params = { from, to, amount: amount || '1000' };
    if (margin) params.m = margin;
    setSearchParams(params, { replace: true });
  }, [from, to, amount, margin]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { onBase?.(from); }, [from, onBase]);

  const changeFrom = code => {
    setFrom(code);
    setAmount(a => clipDecimals(a, minorUnits(code)));
  };
  const swap = () => { changeFrom(to); setTo(from); };

  const changeMargin = e => {
    const raw = e.target.value.replace(/[^0-9.]/g, '');
    // at most one decimal point, 2 decimals, and 100
    if (/^[0-9]*(\.[0-9]{0,2})?$/.test(raw) && !(parseFloat(raw) > 100)) setMargin(raw);
  };

  const num       = parseFloat(amount) || 0;
  const amountT   = formatInputAmount(num);
  const marginPct = parseFloat(margin) || 0;
  const rate      = crossRate(rates, from, to);
  const missing   = [from, to].find(c => rates && !rates[c]);

  useTrackResult('convert', num && rate !== null ? { from, to } : null, `${from}-${to}`, [from, to, amount, margin].join());

  const big = () => {
    if (!num) return ['Enter an amount'];
    if (status === 'loading') return ['Loading rates…'];
    if (rate === null) return [`${amountT} ${from}`, `to ${to}`];
    return [`${amountT} ${from}`, 'is', `${formatAmount(num * rate, to)} ${to}`];
  };

  return (
    <>
      <Band title="Currency converter" big={<BigLine parts={big()} loading={status === 'loading'} live />}>
        <div className="fields convert-fields">
          <Field id="amount" label="Amount" className="amount wide">
            <AmountInput id="amount" value={amount} onChange={setAmount} dp={minorUnits(from)} />
          </Field>
          <Field id="from" label="From" className="pick">
            <CurrencyDropdown id="from" value={from} codes={codes}
              onChange={c => { changeFrom(c); save('fxping_base', c); }} />
          </Field>
          <SwapButton onClick={swap} />
          <Field id="to" label="To" className="pick">
            <CurrencyDropdown id="to" value={to} codes={codes} onChange={setTo} />
          </Field>
          <Field id="margin" label="Add a margin, %" className="margin">
            <NumberInput id="margin" value={margin} onChange={changeMargin} />
          </Field>
        </div>
        {status !== 'error' && <p className="band-note convert-note">
          {rate !== null && <>1 {from} = {formatRate(rate)} {to} at the mid-market rate.</>}
          {rate !== null && marginPct > 0 && (
            <>
              {' '}With a {marginPct}% margin: <strong>{formatAmount(withMargin(num * rate, marginPct), to)} {to}</strong>
              {' '}<span className="nowrap">(1 {from} = {formatRate(withMargin(rate, marginPct))} {to})</span>.
            </>
          )}
          {status === 'loading' && 'Getting the latest mid-market rate.'}
          {missing && <>We don’t have a rate for {currencyName(missing)} today. Please choose another currency.</>}
        </p>}
      </Band>

      <main className="page">
        {status === 'error' && <LoadError onRetry={retry} />}
        <div className="convert">
          {status !== 'error' && (
            <section className="convert-table">
              <h2>{num ? `The same ${amountT} ${from} elsewhere` : 'The same amount elsewhere'}</h2>
              <table className="table">
                <thead><tr>
                  <th scope="col" style={{ width: '22%' }}>Code</th>
                  <th scope="col" style={{ width: '40%' }}>Currency</th>
                  <th scope="col" className="num">You get</th>
                </tr></thead>
                <tbody>
                  {POPULAR.filter(c => c !== from && c !== to).slice(0, 6).map(c => {
                    const each = num ? crossRate(rates, from, c) : null;
                    const text = each === null ? '—' : formatAmount(num * each, c);
                    return (
                      <tr key={c}>
                        <th scope="row">{c}</th>
                        <td>{currencyName(c)}</td>
                        <td className="num fig" style={{ '--len': text.length }}>{text}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <Link className="text-link" to={`/rates?base=${from}&amount=${amount || 1000}&margin=${margin || 0}`}>See all rates and export them</Link>
            </section>
          )}
          {marginPct > 0 && (
            <WiseBanner placement="converter" alt="Wise - mid-market exchange rate and fair fees"
              href="https://wise.prf.hn/click/camref:1011l5EJVV/creativeref:1101l102638/pubref:homepage-converter" />
          )}
          <section className="card">
            <h2>Did your bank give you less?</h2>
            <p className="muted">Tell us what you sent and what arrived. We show the fee hidden in the rate.</p>
            <Link className="btn" to="/fee-checker">Check the fee</Link>
            <Link className="btn-line" to={`/currency/${to}`} state={{ base: from }}>See currency charts</Link>
          </section>
        </div>
      </main>
    </>
  );
}
