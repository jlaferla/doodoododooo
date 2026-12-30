// src/FeeResult.js - how the Fee Checker lays out its fields and shows its result. The animated example in the
// guides (FeeDemo.js) uses the same pieces. The styles are in pages/MarginCalculator.css.
import React from 'react';
import { describeFee, formatAmount, totalCost } from './fx';
import { Field } from './ui';
import './pages/MarginCalculator.css';

// The controls come from the caller. `note` goes under the date. `id` goes in front of every id.
export function FeeFields({ id = '', sent, sentCurrency, swap, received, receivedCurrency, date, otherFees, code, note }) {
  return (
    <>
      <div className="fields fee-fields">
        <Field id={`${id}sent`} label="You sent" className="amount">{sent}</Field>
        <Field id={`${id}sent-currency`} label="Currency sent" className="pick">{sentCurrency}</Field>
        {swap}
        <span className="row-break" />
        <Field id={`${id}received`} label="They received" className="amount">{received}</Field>
        <Field id={`${id}received-currency`} label="Currency received" className="pick pick-long">{receivedCurrency}</Field>
        <Field id={`${id}rate-date`} label="Rate from" className="day">{date}</Field>
      </div>
      {note}
      <div className="fee-other">
        <Field id={`${id}other-fees`} label="Other fees paid" className="amount">{otherFees}</Field>
        <p id={`${id}other-fees-hint`}>Optional, in {code}. Only fees on top of the amount you sent.</p>
      </div>
    </>
  );
}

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

export function HiddenFee({ result, sent, otherFees, from, to, live, children }) {
  const { marginPct, costSent } = result;
  const { heading, verdict, amount, isCost } = describeFee(result, to);
  const amountT = `${formatAmount(amount, to)} ${to}`;
  const cost    = totalCost(result, { sent, otherFees, from, to });

  return (
    <section className="fee-main" aria-live={live ? 'polite' : undefined}>
      <h2>{heading}</h2>
      <p className={`fee-big ${marginPct < 1 ? 'is-good' : 'is-bad'}`} style={{ '--len': amountT.length }}>{amountT}</p>
      <p className="fee-verdict">
        {verdict}
        {isCost && <>{' '}<span className="muted">(≈ {formatAmount(costSent, from)} {from})</span></>}
      </p>
      <Scale label={`Fee scale from 0 to 10%: ${verdict}`} marginPct={marginPct} />
      {cost && <Total cost={cost} otherFees={otherFees} from={from} />}
      {children}
    </section>
  );
}
