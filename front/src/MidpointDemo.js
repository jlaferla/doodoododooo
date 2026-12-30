// src/MidpointDemo.js - the animated picture in the mid-market rate guide: two trading prices, the middle between
// them, and a bank's rate that moves away from it. Loads and counts nothing.
import React from 'react';
import { DemoSteps, useDemo } from './demoPlayer';
import { checkFee, formatAmount, formatRate, withCommas } from './fx';
import './GuideVisuals.css';

export const PRICES = { buy: 1.19, sell: 1.21, yours: 1.17, sent: 1000, from: 'GBP', to: 'EUR' };
const { buy, sell, yours, sent, from, to } = PRICES;
export const MID = (buy + sell) / 2;
const received = sent * yours;
const { midReceived, costReceived } = checkFee({ midRate: MID, sent, received });

const strong = text => <strong className="nowrap">{text}</strong>;
const money  = value => `${formatAmount(value, to)} ${to}`;

const STEPS = [
  { name: 'Two prices', ms: 4000,
    text: <>Big banks buy pounds at one price, {strong(formatRate(buy))} here, and sell them at a higher one, {strong(formatRate(sell))}.</> },
  { name: 'The middle', ms: 3500,
    text: <>The mid-market rate is halfway between: {strong(formatRate(MID))}.</> },
  { name: 'Your rate', ms: 4000,
    text: <>Your bank gives you a rate of its own, further down. Here it is {strong(formatRate(yours))}.</> },
  { name: 'The gap', ms: 1500,
    text: <>For {withCommas(String(sent))} {from} you get {money(received)}, not {money(midReceived)}. The gap is the margin: {strong(money(costReceived))}.</> },
];

// The ends of the line leave room for the outer labels
const LOW = 1.161, HIGH = 1.2165;
const place = rate => `${((rate - LOW) / (HIGH - LOW)) * 100}%`;
const across = (left, right) => ({ left: place(left), width: `${((right - left) / (HIGH - LOW)) * 100}%` });

const Price = ({ className, label, rate, at = rate }) => (
  <div className={`price ${className}`} style={{ left: place(at) }}>
    <span>{label}</span><b>{formatRate(rate)}</b><i />
  </div>
);

export default function MidpointDemo() {
  const demo = useDemo(STEPS);
  const { step } = demo;
  return (
    <figure className="demo" aria-label="Animated example: where the mid-market rate sits">
      <div className="demo-top">
        <strong>Example</strong>
        <span>Euros for 1 pound. Made-up prices, set far apart to show the gaps</span>
      </div>
      <div className={`midpoint is-step-${step + 1}`} ref={demo.frameRef} aria-hidden="true">
        <div className="midpoint-line">
          <span className="half is-low" style={across(buy, MID)} />
          <span className="half is-high" style={across(MID, sell)} />
          <Price className="is-below" label="Banks buy" rate={buy} />
          <Price className="is-below" label="Banks sell" rate={sell} />
          <Price className="is-mid" label="Mid-market" rate={MID} />
          <Price className="is-yours" label="Your rate" rate={yours} at={step < 2 ? MID : yours} />
          <span className="midpoint-gap" style={across(yours, MID)}>{money(costReceived)} less</span>
        </div>
      </div>
      <DemoSteps steps={STEPS} demo={demo} />
    </figure>
  );
}
