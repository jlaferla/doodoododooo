// src/StrengthDemo.js - the animated picture in the strong or weak currency guide: the pound gets weaker, then
// stronger, and what that does to money sent each way. Loads and counts nothing.
import React from 'react';
import { DemoSteps, useDemo } from './demoPlayer';
import { crossRate, formatAmount, formatRate, withCommas } from './fx';
import './GuideVisuals.css';

export const EXAMPLE = { rates: [1.2, 1.1, 1.3], sent: 1000, home: 'GBP', away: 'USD' }; // dollars for 1 pound, by step
const { rates, sent, home, away } = EXAMPLE;
const COIN = 0.1; // what a coin stands for, in dollars
const coinsFor = rate => Math.round(rate / COIN);
const SLOTS = Array.from({ length: coinsFor(Math.max(...rates)) }, (_, i) => i);
// A coin the pound had at the start and has lost leaves an empty ring
const slot = (i, step) => (i < coinsFor(rates[step]) ? 'is-in' : i < coinsFor(rates[0]) ? 'is-lost' : undefined);

const strong = text => <strong className="nowrap">{text}</strong>;
const money  = (value, code) => `${formatAmount(value, code)} ${code}`;
const whole  = code => `${withCommas(String(sent))} ${code}`;
const kept   = code => <span className="nowrap">{whole(code)}</span>;

// What arrives at each step, and the difference from the start
function transfer(from, to) {
  const arrives = rates.map(rate => sent * crossRate({ [home]: 1, [away]: rate }, from, to));
  const changes = arrives.map(amount => {
    const gap = amount - arrives[0];
    return gap === 0 ? null : { text: `${money(Math.abs(gap), to)} ${gap > 0 ? 'more' : 'less'}`, isGood: gap > 0 };
  });
  return { from, to, arrives, changes };
}
const PAIRS = [transfer(home, away), transfer(away, home)];

const buys = step => strong(`${formatRate(rates[step])} ${away}`);
const compare = step => (
  <>Compared with the start, {kept(home)} brings {strong(PAIRS[0].changes[step].text)}, and {kept(away)} brings {strong(PAIRS[1].changes[step].text)}.</>
);
const STEPS = [
  { name: 'The start', ms: 5000,
    text: <>At the start, 1 pound buys {buys(0)}. So {kept(home)} becomes {strong(money(PAIRS[0].arrives[0], away))}, and {kept(away)} becomes {strong(money(PAIRS[1].arrives[0], home))}.</> },
  { name: 'Weaker pound', ms: 6000, text: <>The pound gets weaker: it buys {buys(1)}. {compare(1)}</> },
  { name: 'Stronger pound', ms: 1500, text: <>The pound gets stronger: it buys {buys(2)}. {compare(2)}</> },
];

function Sender({ pair: { from, to, arrives, changes }, step }) {
  return (
    <div className="offer">
      <div className="offer-name"><strong>Sends {whole(from)}</strong></div>
      <p className="offer-label">Arrives</p>
      <p className="offer-amount">{money(arrives[step], to)}</p>
      <div className="strength-change">
        {changes.map((change, i) => change && (
          <p key={i} className={`${change.isGood ? 'is-good' : 'is-bad'}${i === step ? ' is-on' : ''}`}>{change.text} than at the start</p>
        ))}
      </div>
    </div>
  );
}

export default function StrengthDemo() {
  const demo = useDemo(STEPS);
  const { step } = demo;
  return (
    <figure className="demo" aria-label="Animated example: a weaker and a stronger pound, for two people sending money">
      <div className="demo-top">
        <strong>Example</strong>
        <span>Made-up rates, no fees. Each coin is <span className="nowrap">{money(COIN, away)}</span></span>
      </div>
      <div className="strength" ref={demo.frameRef} aria-hidden="true">
        <div className="strength-rate">
          <span><strong>{STEPS[step].name}</strong>1 pound buys</span><b>{formatRate(rates[step])} {away}</b>
          <span className="coins">{SLOTS.map(i => <i key={i} className={slot(i, step)} />)}</span>
        </div>
        <div className="offers">{PAIRS.map(pair => <Sender key={pair.from} pair={pair} step={step} />)}</div>
      </div>
      <DemoSteps steps={STEPS} demo={demo} />
    </figure>
  );
}
