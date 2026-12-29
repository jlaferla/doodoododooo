// src/pages/MarginCalculator.js — Fee Checker
import React, { useEffect, useMemo, useState } from 'react';
import CurrencyDropdown from '../CurrencyDropdown';
import { track, useTrackResult } from '../analytics';
import currencyMapping from '../currencyMapping.json';
import {
  EXCLUDED, checkFee, clipDecimals, crossRate, currencyName, describeFee, feeBand, formatAmount, formatDate, formatRate,
  minorUnits, priorityFirst,
} from '../fx';
import { AmountInput, Band, BigLine, Field, LoadError, PartnerNote, SwapButton, WiseBanner } from '../ui';
import { getRates, useLoad } from '../useLoad';
import './MarginCalculator.css';

const PRIORITY    = ['USD','EUR','GBP','AUD','CAD','ZAR','CHF','JPY','CNY','INR','AED','SGD','HKD','NZD'];
const ALL_CODES   = priorityFirst(Object.keys(currencyMapping).filter(c => !EXCLUDED.includes(c)), PRIORITY);
const HISTORY_MIN = '2026-03-08'; // earliest date in daily_rates
const WISE_LINK   = 'https://wise.prf.hn/click/camref:1011l5EJVV/creativeref:1101l102638/pubref:fee-checker';

const getToday = () => new Date().toISOString().slice(0, 10);

const Row = ({ label, children }) => <div className="fee-row"><dt>{label}</dt><dd>{children}</dd></div>;

function Result({ result, received, from, to }) {
  const { marginPct, costSent } = result;
  const { heading, verdict, amount, isCost } = describeFee(result, to);
  const amountT  = `${formatAmount(amount, to)} ${to}`;
  const position = Math.min(Math.max(marginPct, 0), 10) * 10; // 0–10% fills the scale

  return (
    <div className="fee">
      <section className="fee-main" aria-live="polite">
        <h2>{heading}</h2>
        <p className={`fee-big ${marginPct < 1 ? 'is-good' : 'is-bad'}`} style={{ '--len': amountT.length }}>{amountT}</p>
        <p className="fee-verdict">
          {verdict}
          {isCost && <>{' '}<span className="muted">(≈ {formatAmount(costSent, from)} {from})</span></>}
        </p>
        <div className="scale" role="img" aria-label={`Fee scale from 0 to 10%: ${verdict}`}>
          <span /><span /><span /><span />
          <i style={{ left: `${position}%` }} />
        </div>
        <div className="scale-ticks" aria-hidden="true">
          <span>0%</span><span>1%</span><span>3%</span><span>5%</span><span>10%+</span>
        </div>
        <WiseBanner placement="fee_checker_banner" href={WISE_LINK} alt="Wise" />
      </section>

      <section className="card fee-card">
        <h2>The breakdown</h2>
        <dl>
          <Row label="Mid-market rate">{formatRate(result.midRate)}</Row>
          <Row label="Rate you got">{formatRate(result.yourRate)}</Row>
          <Row label="Should have been">{formatAmount(result.midReceived, to)} {to}</Row>
          <Row label="Arrived">{formatAmount(received, to)} {to}</Row>
        </dl>
        <div>
          <a className="btn" href={WISE_LINK} rel="sponsored noopener noreferrer" target="_blank"
            onClick={() => track('partner_click', { placement: 'fee_checker_button' })}>Compare with Wise</a>
          <PartnerNote />
        </div>
      </section>
    </div>
  );
}

export default function MarginCalculator() {
  const [date, setDate] = useState(getToday);
  const [sendAmount, setSendAmount]     = useState('1000');
  const [sendCurrency, setSendCurrency] = useState('USD');
  const [recvAmount, setRecvAmount]     = useState('');
  const [recvCurrency, setRecvCurrency] = useState('EUR');

  const today = getToday();
  const { status, data, error, retry } = useLoad(date, () => getRates(date ? `/rates/historical?date=${date}` : '/rates'));
  const rates = data?.conversion_rates;

  // SEO: update title, description, keywords and add JSON-LD for this page
  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'FX Fee Checker — Hidden Exchange Rate Fee Calculator | FX Ping';

    const descEl = document.querySelector('meta[name="description"]');
    const prevDesc = descEl?.getAttribute('content') || '';
    descEl?.setAttribute('content',
      'Free FX Fee Checker — reveal the hidden fee, markup and true exchange rate your bank or transfer provider is charging. ' +
      'Enter what you send and receive to instantly calculate your real FX cost. ' +
      'Also known as: hidden exchange fee calculator, FX markup detector, true rate calculator, ' +
      'exchange rate transparency tool and currency transfer fee calculator. Powered by live mid-market rates.'
    );

    const kwEl = document.querySelector('meta[name="keywords"]');
    const prevKw = kwEl?.getAttribute('content') || '';
    kwEl?.setAttribute('content',
      'FX Fee Checker, Hidden FX Fee Calculator, Hidden Exchange Fee Calculator, Exchange Rate Fee Checker, ' +
      'Currency Transfer Fee Calculator, FX Transparency Calculator, Exchange Rate Transparency Tool, ' +
      'FX Markup Detector, Exchange Rate Markup Checker, True Rate Calculator, Real Exchange Rate Checker, ' +
      "What's My Real FX Rate, Currency Cost Calculator, FXPing Fee Checker, FXPing True Rate Tool, " +
      'FXPing Hidden Fee Calculator'
    );

    const ld = document.createElement('script');
    ld.type = 'application/ld+json';
    ld.id = 'fee-checker-ld';
    ld.text = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      'name': 'FX Fee Checker',
      'alternateName': [
        'Hidden FX Fee Calculator', 'Hidden Exchange Fee Calculator',
        'Exchange Rate Fee Checker', 'Currency Transfer Fee Calculator',
        'FX Markup Detector', 'True Rate Calculator',
        'Real Exchange Rate Checker', 'Exchange Rate Transparency Tool',
        'FXPing Fee Checker', 'FXPing Hidden Fee Calculator'
      ],
      'url': 'https://fxping.co/fee-checker',
      'description': 'Calculate the hidden fee and true markup in your exchange rate. Find out your real FX rate and how much you are being charged for your currency transfer.',
      'applicationCategory': 'FinanceApplication',
      'operatingSystem': 'All',
      'offers': { '@type': 'Offer', 'price': '0', 'priceCurrency': 'USD' }
    });
    document.head.appendChild(ld);

    return () => {
      document.title = prevTitle;
      descEl?.setAttribute('content', prevDesc);
      kwEl?.setAttribute('content', prevKw);
      document.getElementById('fee-checker-ld')?.remove();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const codes = useMemo(() => (rates ? ALL_CODES.filter(c => rates[c]) : ALL_CODES), [rates]);

  const changeSend = code => { setSendCurrency(code); setSendAmount(a => clipDecimals(a, minorUnits(code))); };
  const changeRecv = code => { setRecvCurrency(code); setRecvAmount(a => clipDecimals(a, minorUnits(code))); };
  const swap = () => {
    setSendCurrency(recvCurrency);
    setRecvCurrency(sendCurrency);
    setSendAmount(recvAmount);
    setRecvAmount(sendAmount);
  };

  const sent     = parseFloat(sendAmount);
  const received = parseFloat(recvAmount);
  const result   = checkFee({ midRate: crossRate(rates, sendCurrency, recvCurrency), sent, received });
  const missing  = [sendCurrency, recvCurrency].find(c => rates && !rates[c]);
  const dayText  = date ? formatDate(date) : 'today';

  // Rounding can leave a tiny negative fee, which the result shows as no fee
  const band = result && feeBand(result.marginPct < -1e-9 ? result.marginPct : Math.max(0, result.marginPct));
  useTrackResult('fee_check',
    result && { from: sendCurrency, to: recvCurrency, fee_band: band, past_date: Boolean(date) && date !== today },
    `${sendCurrency}-${recvCurrency} ${band}`,
    [sendAmount, sendCurrency, recvAmount, recvCurrency, date].join());

  return (
    <>
      <Band title="Fee checker" big={<BigLine parts={['What', 'did', 'that', 'transfer', 'really', 'cost?']} />}>
        <div className="fields fee-fields">
          <Field id="sent" label="You sent" className="amount">
            <AmountInput id="sent" value={sendAmount} onChange={setSendAmount} dp={minorUnits(sendCurrency)} />
          </Field>
          <Field id="sent-currency" label="Currency sent" className="pick">
            <CurrencyDropdown id="sent-currency" value={sendCurrency} onChange={changeSend} codes={codes} />
          </Field>
          <SwapButton onClick={swap} />
          <span className="row-break" />
          <Field id="received" label="They received" className="amount">
            <AmountInput id="received" value={recvAmount} onChange={setRecvAmount} dp={minorUnits(recvCurrency)} />
          </Field>
          <Field id="received-currency" label="Currency received" className="pick pick-long">
            <CurrencyDropdown id="received-currency" value={recvCurrency} onChange={changeRecv} codes={codes} />
          </Field>
          <Field id="rate-date" label="Rate from" className="day">
            <input id="rate-date" className="input" type="date" value={date} min={HISTORY_MIN} max={today}
              onChange={e => setDate(e.target.value)} />
          </Field>
        </div>
        {date !== today && (
          <p className="band-note fee-past">
            Using the mid-market rate from {dayText}.
            <button type="button" className="fee-live" onClick={() => { setDate(today); document.getElementById('rate-date').focus(); }}>Use live rates</button>
          </p>
        )}
      </Band>

      <main className="page">
        {status === 'loading' && <p className="status" role="status">Loading rates…</p>}
        {status === 'error' && (error.status === 404
          ? <LoadError onRetry={retry}>We don’t have rates for {dayText}. Please choose another date, or try again later.</LoadError>
          : <LoadError onRetry={retry} />)}
        {status === 'ready' && (missing
          ? <p className="status" role="status">We don’t have a rate for {currencyName(missing)} on this date. Please choose another currency or date.</p>
          : result
            ? <Result result={result} received={received} from={sendCurrency} to={recvCurrency} />
            : <p className="status">Enter both amounts to see the fee.</p>)}

        <p className="fee-info muted">
          <strong>What is an FX fee?</strong> Banks and money transfer providers rarely exchange currency at the
          mid-market rate. They apply a hidden markup — the margin — which is how they profit on every transaction.
          A fee under 1% is excellent; 1–3% is typical retail; above 5% is expensive.
          This tool uses live mid-market rates to reveal the true cost buried in your quote.
        </p>
      </main>
    </>
  );
}
