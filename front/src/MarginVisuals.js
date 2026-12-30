// src/MarginVisuals.js - the two pictures in the FX margin guide. They load and count nothing.
import React, { useState } from 'react';
import { DemoSteps, useDemo } from './demoPlayer';
import { Scale } from './FeeResult';
import { FEE_BANDS, checkFee, feeBand, formatAmount, formatRate, withCommas, withMargin } from './fx';
import './GuideVisuals.css';

// ── Two offers ──────────────────────────────────────────────────────────────
// The guide's text gives the same numbers. Each offer takes its fee out of the 1,000 first, then exchanges the rest.
export const OFFERS = { midRate: 1.2, budget: 1000, from: 'GBP', to: 'EUR', a: { fee: 0, margin: 4 }, b: { fee: 10, margin: 0.5 } };
const { midRate, budget, from, to } = OFFERS;
const COIN = 6; // what a coin stands for, in the currency received

const eur = value => `${formatAmount(value, to)} ${to}`;
const strong = value => <strong className="nowrap">{eur(value)}</strong>;

export function priceOffer({ fee, margin }) {
  const sent     = budget - fee;
  const received = Number(withMargin(sent * midRate, -margin).toFixed(2));
  const { yourRate, costReceived } = checkFee({ midRate, sent, received });
  return { fee, margin, received, rate: yourRate, feeCost: fee * midRate, afterFee: sent * midRate, marginCost: costReceived };
}
const A = priceOffer(OFFERS.a);
const B = priceOffer(OFFERS.b);
const more = B.received - A.received;

const STEPS = [
  { name: 'The start', ms: 5500,
    text: <>You have {withCommas(String(budget))} {from} to spend, fees included. At a mid-market rate of {formatRate(midRate)}, that is worth {strong(budget * midRate)}.</> },
  { name: 'The fee', ms: 5500,
    text: <>Offer A has no fee. Offer B takes {B.fee} {from}, worth {strong(B.feeCost)}.</> },
  { name: 'The margin', ms: 8000,
    text: <>Offer A’s rate is {formatRate(A.rate)}, a {A.margin}% margin, so you lose {strong(A.marginCost)}. Offer B’s is {formatRate(B.rate)}, a {B.margin}% margin, so you lose {strong(B.marginCost)}.</> },
  { name: 'What arrives', ms: 1000,
    text: <>Offer A said “no fee”, but offer B delivers {strong(more)} more.</> },
];

const Coins = ({ amount, on }) => (
  <span className={`coins${on ? ' is-on' : ''}`}>
    {Array.from({ length: Math.round(amount / COIN) }, (_, i) => <i key={i} style={{ '--i': i }} />)}
  </span>
);

function Offer({ name, offer, step, wins }) {
  const { fee, margin, received, feeCost, afterFee, marginCost } = offer;
  const amount = step === 0 ? budget * midRate : step === 1 ? afterFee : received;
  return (
    <div className={`offer${wins && step === 3 ? ' is-best' : ''}`}>
      <div className="offer-name"><strong>{name}</strong><span>{fee ? `${fee} ${from} fee` : 'No fee'}</span></div>
      <p className="offer-label">{['Worth', fee ? 'After the fee' : 'Still worth', 'After the margin', wins ? `Arrives: ${eur(more)} more` : 'Arrives'][step]}</p>
      <p className="offer-amount">{eur(amount)}</p>
      <div className="offer-cost">
        <span>Fee</span><Coins amount={feeCost} on={step > 0} /><b>{step > 0 ? eur(feeCost) : ''}</b>
      </div>
      <div className="offer-cost">
        <span>Margin{step > 1 && ` ${margin}%`}</span><Coins amount={marginCost} on={step > 1} /><b>{step > 1 ? eur(marginCost) : ''}</b>
      </div>
    </div>
  );
}

export function TwoOffers() {
  const demo = useDemo(STEPS);
  return (
    <figure className="demo" aria-label="Animated example: the same money with two offers">
      <div className="demo-top">
        <strong>Example</strong>
        <span>Made-up offers. Each coin is about {COIN} {to}</span>
      </div>
      <div className="offers" ref={demo.frameRef} aria-hidden="true">
        <Offer name="Offer A" offer={A} step={demo.step} />
        <Offer name="Offer B" offer={B} step={demo.step} wins />
      </div>
      <DemoSteps steps={STEPS} demo={demo} />
    </figure>
  );
}

// ── The slider ──────────────────────────────────────────────────────────────
const bandRange = (min, max) =>
  min === 0 ? `Under ${max}%` : max ? `${min}% to just under ${max}%` : `${min}% or more`;

// The Fee Checker's bands in words, with the one a margin falls in marked
export const BandList = ({ marginPct }) => (
  <ul className="bands">
    {FEE_BANDS.map(({ min, name }, i) => (
      <li key={name} className={marginPct !== undefined && name === feeBand(marginPct) ? 'is-on' : undefined}>
        <strong>{name}</strong><span>{bandRange(min, FEE_BANDS[i + 1]?.min)}</span>
      </li>
    ))}
  </ul>
);

export function MarginSlider() {
  const [margin, setMargin] = useState(2.5);
  const { costSent } = checkFee({ midRate, sent: budget, received: withMargin(budget * midRate, -margin) });
  const lost = `${formatAmount(costSent, from)} ${from}`;
  return (
    <figure className="visual">
      <div className="slider-top">
        <label htmlFor="margin-slider">Margin on {withCommas(String(budget))} {from}: <strong>{margin.toFixed(1)}%</strong></label>
        <p>You lose <strong className={`slider-lost ${margin < 1 ? 'is-good' : 'is-bad'}`}>{lost}</strong></p>
      </div>
      <div className="slider">
        <Scale label="Margin scale from 0 to 10%, in four bands" />
        <input id="margin-slider" type="range" min="0" max="10" step="0.1" value={margin}
          aria-valuetext={`${margin.toFixed(1)}%. You lose ${lost}. ${feeBand(margin)}`}
          onChange={e => setMargin(Number(e.target.value))} />
      </div>
      <BandList marginPct={margin} />
    </figure>
  );
}
