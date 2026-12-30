// src/pages/MarginCalculator.js — Fee Checker
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import CurrencyDropdown from '../CurrencyDropdown';
import { track, useTrackResult } from '../analytics';
import currencyMapping from '../currencyMapping.json';
import {
  EXCLUDED, checkFee, clipDecimals, crossRate, currencyName, describeFee, feeBand, formatAmount, formatDate, formatRate,
  minorUnits, priorityFirst, totalCost,
} from '../fx';
import { AmountInput, Band, BigLine, Field, LoadError, PartnerNote, SwapButton, WiseBanner } from '../ui';
import { getRates, useLoad } from '../useLoad';
import './MarginCalculator.css';

const PRIORITY    = ['USD','EUR','GBP','AUD','CAD','ZAR','CHF','JPY','CNY','INR','AED','SGD','HKD','NZD'];
const ALL_CODES   = priorityFirst(Object.keys(currencyMapping).filter(c => !EXCLUDED.includes(c)), PRIORITY);
const HISTORY_MIN = '2026-03-08'; // earliest date in daily_rates
const WISE_LINK   = 'https://wise.prf.hn/click/camref:1011l5EJVV/creativeref:1101l102638/pubref:fee-checker';

const getToday = () => new Date().toISOString().slice(0, 10);

const Row = ({ label, note, children }) => (
  <div className="fee-row"><dt>{label}</dt><dd>{children}</dd>{note && <dd className="fee-share">{note}</dd>}</div>
);

// What the transfer cost altogether, once the visitor has added a fee
function Total({ cost, otherFees, from }) {
  const { rateCost, total, paid, pct } = cost;
  const money = value => <span className="nowrap">{formatAmount(Math.abs(value), from)} {from}</span>;
  return (
    <dl className="fee-total">
      {rateCost < 0 && <Row label="Gained on the rate">{money(rateCost)}</Row>}
      <Row label="Other fees">{money(otherFees)}</Row>
      <Row label={total < 0 ? 'Total in your favour' : 'Total cost'} note={<>{Math.abs(pct).toFixed(2)}% of the {money(paid)} you paid</>}>
        <strong>{money(total)}</strong>
      </Row>
    </dl>
  );
}

function Result({ result, sent, received, otherFees, from, to }) {
  const { marginPct, costSent } = result;
  const { heading, verdict, amount, isCost } = describeFee(result, to);
  const amountT  = `${formatAmount(amount, to)} ${to}`;
  const cost     = totalCost(result, { sent, otherFees, from, to });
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
        {cost && <Total cost={cost} otherFees={otherFees} from={from} />}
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
  const [feeAmount, setFeeAmount]       = useState(''); // in the currency sent

  const today = getToday();
  const { status, data, error, retry } = useLoad(date, () => getRates(date ? `/rates/historical?date=${date}` : '/rates'));
  const rates = data?.conversion_rates;

  const codes = useMemo(() => (rates ? ALL_CODES.filter(c => rates[c]) : ALL_CODES), [rates]);

  const changeSend = code => {
    setSendCurrency(code);
    [setSendAmount, setFeeAmount].forEach(set => set(a => clipDecimals(a, minorUnits(code))));
  };
  const changeRecv = code => { setRecvCurrency(code); setRecvAmount(a => clipDecimals(a, minorUnits(code))); };
  const swap = () => {
    setSendCurrency(recvCurrency);
    setRecvCurrency(sendCurrency);
    setSendAmount(recvAmount);
    setRecvAmount(sendAmount);
    setFeeAmount(''); // it was in the other currency
  };

  const sent     = parseFloat(sendAmount);
  const received = parseFloat(recvAmount);
  const otherFees = parseFloat(feeAmount);
  const result   = checkFee({ midRate: crossRate(rates, sendCurrency, recvCurrency), sent, received });
  const missing  = [sendCurrency, recvCurrency].find(c => rates && !rates[c]);
  const dayText  = date ? formatDate(date) : 'today';

  // Rounding can leave a tiny negative fee, which the result shows as no fee
  const band = result && feeBand(result.marginPct < -1e-9 ? result.marginPct : Math.max(0, result.marginPct));
  useTrackResult('fee_check',
    result && { from: sendCurrency, to: recvCurrency, fee_band: band, past_date: Boolean(date) && date !== today, other_fees: otherFees > 0 },
    `${sendCurrency}-${recvCurrency} ${band}`,
    [sendAmount, sendCurrency, recvAmount, recvCurrency, date, feeAmount].join());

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
        <div className="fee-other">
          <Field id="other-fees" label="Other fees paid" className="amount">
            <AmountInput id="other-fees" value={feeAmount} onChange={setFeeAmount} dp={minorUnits(sendCurrency)} aria-describedby="other-fees-hint" />
          </Field>
          <p id="other-fees-hint">Optional, in {sendCurrency}. Only fees on top of the amount you sent.</p>
        </div>
      </Band>

      <main className="page">
        {status === 'loading' && <p className="status" role="status">Loading rates…</p>}
        {status === 'error' && (error.status === 404
          ? <LoadError onRetry={retry}>We don’t have rates for {dayText}. Please choose another date, or try again later.</LoadError>
          : <LoadError onRetry={retry} />)}
        {status === 'ready' && (missing
          ? <p className="status" role="status">We don’t have a rate for {currencyName(missing)} on this date. Please choose another currency or date.</p>
          : result
            ? <Result result={result} sent={sent} received={received} otherFees={otherFees} from={sendCurrency} to={recvCurrency} />
            : <p className="status">Enter both amounts to see the fee.</p>)}

        <p className="fee-info muted">
          <strong>What is an FX fee?</strong> Banks and money transfer providers rarely exchange currency at the
          mid-market rate. They apply a hidden markup - the margin - which is how they profit on every transaction.
          A fee under 1% is excellent; 1-3% is typical retail; above 5% is expensive.
          This tool uses live mid-market rates to reveal the true cost buried in your quote.
        </p>
        <p className="fee-guide">
          <Link to="/blog/how-to-check-what-your-bank-charged-international-transfer">How to check what your bank charged on a transfer abroad</Link>
        </p>
      </main>
    </>
  );
}
