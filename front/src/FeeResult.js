// src/FeeResult.js - how the Fee Checker lays out its fields and shows its result. The animated example in the
// guides (FeeDemo.js) uses the same pieces. The styles are in pages/MarginCalculator.css.
import React from 'react';
import { describeFee, formatAmount, totalCost } from './fx';
import { Field } from './ui';
import './pages/MarginCalculator.css';

// The controls come from the caller. `code` is the currency sent, `id` goes in front of every id.
export const FeeFields = ({ id = '', code, sent, sentCurrency, transferFee, swap, received, receivedCurrency, date }) => (
  <div className="fee-fields">
    <Field id={`${id}sent`} label="You sent">{sent}</Field>
    <Field id={`${id}sent-currency`} label={<>Currency<span className="more"> sent</span></>}>{sentCurrency}</Field>
    <Field id={`${id}transfer-fee`} label={<>Transfer fee <span className="optional">(optional)</span><span className="sr-only"> in {code}</span></>}>{transferFee}</Field>
    {swap}
    <Field id={`${id}received`} label="They received">{received}</Field>
    <Field id={`${id}received-currency`} label={<>Currency<span className="more"> received</span></>}>{receivedCurrency}</Field>
    <Field id={`${id}rate-date`} label="Rate from" className="day">{date}</Field>
  </div>
);

export const Row = ({ label, note, children }) => (
  <div className="fee-row"><dt>{label}</dt><dd>{children}</dd>{note && <dd className="fee-share">{note}</dd>}</div>
);

// The bar from 0 to 10% and more. `label` describes it, `marginPct` puts the marker on it.
export const Scale = ({ label, marginPct }) => (
  <>
    <div className="scale" role="img" aria-label={label}>
      <span /><span /><span /><span />
      {marginPct !== undefined && <i style={{ left: `${Math.min(Math.max(marginPct, 0), 10) * 10}%` }} />}
    </div>
    <div className="scale-ticks" aria-hidden="true">
      <span>0%</span><span>1%</span><span>3%</span><span>5%</span><span>10%+</span>
    </div>
  </>
);

// What the transfer cost altogether, once the visitor has added a fee
function Total({ cost, transferFee, from }) {
  const { rateCost, total, paid, pct } = cost;
  const money = value => <span className="nowrap">{formatAmount(Math.abs(value), from)} {from}</span>;
  return (
    <dl className="fee-total">
      {rateCost < 0 && <Row label="Gained on the rate">{money(rateCost)}</Row>}
      <Row label="Transfer fee">{money(transferFee)}</Row>
      <Row label={total < 0 ? 'Total in your favour' : 'Total cost'} note={<>{Math.abs(pct).toFixed(2)}% of the {money(paid)} you paid</>}>
        <strong>{money(total)}</strong>
      </Row>
    </dl>
  );
}

export function HiddenFee({ result, sent, transferFee, from, to, live, children }) {
  const { marginPct, costSent } = result;
  const { heading, verdict, amount, isCost } = describeFee(result, to);
  const amountT = `${formatAmount(amount, to)} ${to}`;
  const cost    = totalCost(result, { sent, transferFee, from, to });

  return (
    <section className="fee-main" aria-live={live ? 'polite' : undefined}>
      <h2>{heading}</h2>
      <p className={`fee-big ${marginPct < 1 ? 'is-good' : 'is-bad'}`} style={{ '--len': amountT.length }}>{amountT}</p>
      <p className="fee-verdict">
        {verdict}
        {isCost && <>{' '}<span className="muted">(≈ {formatAmount(costSent, from)} {from})</span></>}
      </p>
      <Scale label={`Fee scale from 0 to 10%: ${verdict}`} marginPct={marginPct} />
      {cost && <Total cost={cost} transferFee={transferFee} from={from} />}
      {children}
    </section>
  );
}
