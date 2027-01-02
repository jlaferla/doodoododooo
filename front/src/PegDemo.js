// src/PegDemo.js - the animated picture in the currency peg guide: Hong Kong's two limits, what happens at each, and
// a bank's rate that falls outside them. Uses the line from MidpointDemo. Loads and counts nothing.
import React from 'react';
import { DemoSteps, useDemo } from './demoPlayer';
import { checkFee, formatAmount, formatRate, withCommas } from './fx';
import './GuideVisuals.css';

// Hong Kong dollars for 1 US dollar. The limits are real; the margin is made up.
export const PEG = { low: 7.75, mid: 7.8, high: 7.85, margin: 2, sent: 1000, from: 'USD', to: 'HKD' };
const { low, mid, high, margin, sent, from, to } = PEG;
const received = sent * mid * (1 - margin / 100);
const { yourRate, midReceived, costReceived } = checkFee({ midRate: mid, sent, received });

const strong = text => <strong className="nowrap">{text}</strong>;
const short  = rate => rate.toFixed(2);
const less   = `${formatAmount(costReceived, to)} ${to} less`;

const STEPS = [
  { name: 'The limits', ms: 4000,
    text: <>Hong Kong keeps 1 US dollar between {strong(short(low))} and {strong(short(high))} Hong Kong dollars.</> },
  { name: 'The upper limit', ms: 4500,
    text: <>If the rate reaches {strong(short(high))}, the authority buys Hong Kong dollars from banks at that price. That stops the Hong Kong dollar from getting weaker.</> },
  { name: 'The lower limit', ms: 4500,
    text: <>If it reaches {strong(short(low))}, the authority sells Hong Kong dollars to banks at that price. That stops the Hong Kong dollar from getting stronger.</> },
  { name: 'Your bank', ms: 2500,
    text: <>The limits don’t cover your bank’s margin. Say the mid-market rate is {strong(short(mid))} and the margin is {margin}%. You get {strong(formatRate(yourRate))}, so {withCommas(String(sent))} {from} brings {formatAmount(received, to)} {to} instead of {formatAmount(midReceived, to)}: {strong(less)}.</> },
];

const LOW = 7.6, HIGH = 7.9;
const place = rate => `${((rate - LOW) / (HIGH - LOW)) * 100}%`;
const across = (left, right) => ({ left: place(left), width: `${((right - left) / (HIGH - LOW)) * 100}%` });

// Where the mid-market rate goes in each step. Every slide takes a second.
const MOVES = [[mid, mid], [mid, high], [high, low], [low, mid]];
const slide = ([start, end], ms) => start + (end - start) * Math.min(1, Math.max(0, ms / 1000));

const Price = ({ className, label, rate, children }) => (
  <div className={`price ${className}`} style={{ left: place(rate) }}><span>{label}</span><b>{children}</b><i /></div>
);

export default function PegDemo() {
  const demo = useDemo(STEPS);
  const { step, at } = demo;
  const ms = at(step);
  const rate = slide(MOVES[step], ms);
  const arrived = name => `${name}${ms >= 1000 ? ' is-on' : ''}`;
  return (
    <figure className="demo" aria-label="Animated example: how Hong Kong keeps its dollar between two limits, and what a bank’s margin does">
      <div className="demo-top">
        <strong>Example</strong>
        <span>Hong Kong dollars for 1 US dollar. The limits are real, the margin is made up</span>
      </div>
      <div className="midpoint peg" ref={demo.frameRef} aria-hidden="true">
        <div className="midpoint-line">
          <span className="half" style={across(low, high)} />
          <Price className="is-below" label="Lower limit" rate={low}>{short(low)}</Price>
          <Price className="is-below" label="Upper limit" rate={high}>{short(high)}</Price>
          <Price className="is-mid" label="Mid-market" rate={rate}>{short(rate)}</Price>
          {step === 1 && <span className={arrived('peg-act')} style={{ left: place(high) }}>Authority<br />buys HKD</span>}
          {step === 2 && <span className={arrived('peg-act')} style={{ left: place(low) }}>Authority<br />sells HKD</span>}
          {step === 3 && ms >= 1000 && (
            <>
              <Price className={`is-yours${ms >= 2000 ? ' is-on' : ''}`} label="Your rate" rate={slide([mid, yourRate], ms - 1000)}>{formatRate(yourRate)}</Price>
              <span className={`midpoint-gap${ms >= 2000 ? ' is-on' : ''}`} style={across(yourRate, mid)}>{less}</span>
            </>
          )}
        </div>
        {/* Hidden, not gone, for the bank's rate: a margin is not a move in the currency */}
        <p className="peg-ways" style={step === 3 ? { visibility: 'hidden' } : undefined}><span>← Stronger HKD</span><span>Weaker HKD →</span></p>
      </div>
      <DemoSteps steps={STEPS} demo={demo} />
    </figure>
  );
}
