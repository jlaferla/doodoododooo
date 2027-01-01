// src/RatesDemo.js - the animated rates table in the guide to reading one. It has the real table's styles and maths
// (pages/Rates.js), with a few made-up rates. Nothing in it can be used, and it loads and counts nothing.
import React from 'react';
import { DemoSteps, useDemo } from './demoPlayer';
import { Box, Pick } from './FeeDemo';
import currencyMapping from './currencyMapping.json';
import { crossRate, currencyName, formatAmount, formatRate, withCommas, withMargin } from './fx';
import { Field } from './ui';
import './GuideVisuals.css';
import './pages/Rates.css';

// Units of each currency for 1 USD. The guide's text gives the same numbers.
export const TABLE = { amount: 1000, margin: 2, rates: { USD: 1, EUR: 0.9, GBP: 0.75, JPY: 150 }, later: { EUR: 0.95 } };
const { amount, margin, rates } = TABLE;
const LATER = { ...rates, ...TABLE.later };
const whole = withCommas(String(amount));

const strong = text => <strong className="nowrap">{text}</strong>;
const money  = (value, code) => `${formatAmount(value, code)} ${code}`;
const usdToEur = crossRate(rates, 'USD', 'EUR');
const plain  = amount * usdToEur;
const raised = withMargin(plain, margin);

const STEPS = [
  { name: 'The base', ms: 4500, base: 'USD', rates, read: null,
    text: <>Under <strong>Currency</strong>, pick the base. Here it is USD and the amount is {whole}, so every row is about {strong(`${whole} USD`)}.</> },
  { name: 'One row', ms: 5000, base: 'USD', rates, read: 'EUR',
    text: <>Read the EUR row. The rate says 1 USD buys {strong(`${formatRate(usdToEur)} EUR`)}. So {whole} USD is {strong(money(plain, 'EUR'))}.</> },
  { name: 'The other way round', ms: 5500, base: 'EUR', rates, read: 'USD',
    text: <>Make EUR the base and the rate turns round: 1 EUR buys {strong(`${formatRate(crossRate(rates, 'EUR', 'USD'))} USD`)}. That is 1 divided by {formatRate(usdToEur)}.</> },
  { name: 'A stronger base', ms: 5000, base: 'USD', rates: LATER, read: 'EUR',
    text: <>Back to USD, on another day. The rate is up from {formatRate(usdToEur)} to {strong(formatRate(LATER.EUR))}: the dollar got stronger. The same {whole} USD is now {strong(money(amount * LATER.EUR, 'EUR'))}.</> },
  { name: 'The margin', ms: 2500, base: 'USD', rates, read: 'EUR', margin,
    text: <>Back at {formatRate(usdToEur)}, type {margin} under <strong>Margin, %</strong>. The amount goes up by {margin}%, from {money(plain, 'EUR')} to {strong(money(raised, 'EUR'))}. That is the price of {whole} USD in euros, with {margin}% on top.</> },
];

function Row({ code, base, rates: day, marginPct, isRead }) {
  const rate = crossRate(day, base, code);
  const fig  = (value, className) => {
    const text = formatAmount(value, code);
    return <td className={`num fig ${className}`} style={{ '--len': text.length }}>{text}</td>;
  };
  return (
    <tr className={isRead ? 'is-read' : undefined}>
      <th scope="row"><span className="rates-code">{code}</span></th>
      <td className="wide-only two-line">{currencyName(code)}<small>{currencyMapping[code].location}</small></td>
      <td className="num col-rate two-line">{formatRate(rate)}{marginPct > 0 && <small>{formatRate(withMargin(rate, marginPct))}</small>}</td>
      {fig(amount * rate, 'mid')}
      {marginPct > 0 && fig(withMargin(amount * rate, marginPct), 'col-margin')}
    </tr>
  );
}

const Heading = ({ className, children }) => <th scope="col" className={className}><span className="sort">{children}</span></th>;

export default function RatesDemo() {
  const demo = useDemo(STEPS);
  const { step, at } = demo;
  const now = STEPS[step];
  // A field changes a moment after its step begins, and the table with it
  const shown = at(step) < 900 && step > 0 ? STEPS[step - 1] : now;
  const { base, margin: marginPct = 0 } = shown;
  const active = [0, 2, 3].includes(step) ? 'currency' : step === 4 ? 'margin' : null;
  return (
    <figure className="demo" aria-label="Animated example: how to read our rates table">
      <div className="demo-top">
        <strong>Example</strong>
        <span>A few rows of our rates table, with made-up rates</span>
      </div>
      <div className="rates-demo" ref={demo.frameRef} aria-hidden="true">
        <div className="band">
          <p className="rates-demo-title">{whole} {base} in every currency</p>
          <div className="rates-demo-fields">
            <Field id="demo-amount" label="Amount"><Box name="amount" active={active}>{whole}</Box></Field>
            <Field id="demo-base" label="Currency"><Pick name="currency" active={active}>{base}</Pick></Field>
            <Field id="demo-margin" label="Margin, %"><Box name="margin" active={active}>{marginPct || <span className="demo-empty">0</span>}</Box></Field>
          </div>
        </div>
        <table className={`table rates-table${marginPct ? ' has-margin' : ''}`}>
          <thead><tr>
            <Heading className="col-code">Code</Heading>
            <Heading className="wide-only">Currency</Heading>
            <Heading className="num col-rate">Rate</Heading>
            <Heading className="num col-fig">Mid-market</Heading>
            {marginPct > 0 && <Heading className="num col-fig col-margin">With margin</Heading>}
          </tr></thead>
          <tbody>
            {Object.keys(rates).filter(code => code !== base).map(code => (
              <Row key={code} code={code} base={base} rates={shown.rates} marginPct={marginPct} isRead={shown.read === code} />
            ))}
          </tbody>
        </table>
      </div>
      <DemoSteps steps={STEPS} demo={demo} />
    </figure>
  );
}
