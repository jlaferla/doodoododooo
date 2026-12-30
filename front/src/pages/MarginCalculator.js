// src/pages/MarginCalculator.js — Fee Checker
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import CurrencyDropdown from '../CurrencyDropdown';
import { track, useTrackResult } from '../analytics';
import currencyMapping from '../currencyMapping.json';
import {
  EXCLUDED, checkFee, clipDecimals, crossRate, currencyName, feeBand, formatAmount, formatDate, formatRate,
  minorUnits, priorityFirst,
} from '../fx';
import { FeeFields, HiddenFee, Row } from '../FeeResult';
import { AmountInput, Band, BigLine, LoadError, PartnerNote, SwapButton, WiseBanner } from '../ui';
import { getRates, useLoad } from '../useLoad';

const PRIORITY    = ['USD','EUR','GBP','AUD','CAD','ZAR','CHF','JPY','CNY','INR','AED','SGD','HKD','NZD'];
const ALL_CODES   = priorityFirst(Object.keys(currencyMapping).filter(c => !EXCLUDED.includes(c)), PRIORITY);
const HISTORY_MIN = '2026-03-08'; // earliest date in daily_rates
const WISE_LINK   = 'https://wise.prf.hn/click/camref:1011l5EJVV/creativeref:1101l102638/pubref:fee-checker';

const getToday = () => new Date().toISOString().slice(0, 10);

function Result({ result, received, to, rateDay, ...rest }) {
  return (
    <div className="fee">
      <HiddenFee live {...{ result, to, ...rest }}>
        <p className="fee-day">Based on one rate for {rateDay || 'the day'}, so small fees are approximate.</p>
      </HiddenFee>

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
          <WiseBanner placement="fee_checker_banner" href={WISE_LINK} alt="Wise" labelled />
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
  const transferFee = parseFloat(feeAmount);
  const result   = checkFee({ midRate: crossRate(rates, sendCurrency, recvCurrency), sent, received });
  const missing  = [sendCurrency, recvCurrency].find(c => rates && !rates[c]);
  const rateDay  = formatDate(date || data?.time_last_update_utc); // with the date box empty, the newest rates' own date
  const dayText  = rateDay || 'today';

  // Rounding can leave a tiny negative fee, which the result shows as no fee
  const band = result && feeBand(result.marginPct < -1e-9 ? result.marginPct : Math.max(0, result.marginPct));
  useTrackResult('fee_check',
    result && { from: sendCurrency, to: recvCurrency, fee_band: band, past_date: Boolean(date) && date !== today, other_fees: transferFee > 0 },
    `${sendCurrency}-${recvCurrency} ${band}`,
    [sendAmount, sendCurrency, recvAmount, recvCurrency, date, feeAmount].join());

  return (
    <>
      <Band title="Fee checker" big={<BigLine parts={['What', 'did', 'that', 'transfer', 'really', 'cost?']} />}>
        <FeeFields code={sendCurrency}
          sent={<AmountInput id="sent" value={sendAmount} onChange={setSendAmount} dp={minorUnits(sendCurrency)} />}
          sentCurrency={<CurrencyDropdown id="sent-currency" value={sendCurrency} onChange={changeSend} codes={codes} />}
          transferFee={<AmountInput id="transfer-fee" value={feeAmount} onChange={setFeeAmount} dp={minorUnits(sendCurrency)} code={sendCurrency} />}
          swap={<SwapButton onClick={swap} />}
          received={<AmountInput id="received" value={recvAmount} onChange={setRecvAmount} dp={minorUnits(recvCurrency)} />}
          receivedCurrency={<CurrencyDropdown id="received-currency" value={recvCurrency} onChange={changeRecv} codes={codes} />}
          date={<input id="rate-date" className="input" type="date" value={date} min={HISTORY_MIN} max={today}
            onChange={e => setDate(e.target.value)} />} />
        {date !== today && (
          <p className="band-note fee-past">
            Using the mid-market rate from {dayText}.
            <button type="button" className="fee-live" onClick={() => { setDate(today); document.getElementById('rate-date').focus(); }}>Use today’s rate</button>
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
            ? <Result result={result} rateDay={rateDay} sent={sent} received={received} transferFee={transferFee} from={sendCurrency} to={recvCurrency} />
            : <p className="status">Enter both amounts to see the fee.</p>)}

        <p className="fee-info muted">
          <strong>What is an FX fee?</strong> Banks and money transfer providers rarely exchange currency at the
          mid-market rate. They apply a hidden markup - the margin - which is how they profit on every transaction.
          A fee under 1% is excellent; 1-3% is typical retail; above 5% is expensive.
          This tool compares the rate you got with the mid-market rate for the day.
        </p>
        <p className="fee-guide">
          <Link to="/blog/how-to-check-what-your-bank-charged-international-transfer">How to check what your bank charged on a transfer abroad</Link>
        </p>
      </main>
    </>
  );
}
