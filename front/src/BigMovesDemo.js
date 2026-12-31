// src/BigMovesDemo.js - the animated charts in the big moves guide: the pound around the UK's vote in 2016, and the
// euro against the Swiss franc in January 2015. Real rates, kept here, so it loads and counts nothing.
import React from 'react';
import { DemoSteps, useDemo } from './demoPlayer';
import { formatAmount, formatDate, formatRate, withCommas } from './fx';
import './GuideVisuals.css';

// ECB daily reference rates, one for each working day, read from Frankfurter on 31 December 2026. `event` is the big day.
const rows = (month, text) => text.split(', ').map(pair => {
  const [day, rate] = pair.split(' ');
  return { date: day.length > 2 ? day : `${month}-${day}`, rate: Number(rate) };
});
export const MOVES = [
  {
    from: 'GBP', to: 'USD', name: 'the pound', one: 'Dollars for 1 pound', event: '2016-06-24', ticks: [1.2, 1.3, 1.4, 1.5],
    points: rows('2016-06', '13 1.4171, 14 1.4123, 15 1.4187, 16 1.4138, 17 1.4287, 20 1.4646, 21 1.4740, 22 1.4693, 23 1.4869, '
      + '24 1.3704, 27 1.3187, 28 1.3386, 29 1.3434, 30 1.3433, 2016-07-01 1.3283, 2016-07-04 1.3275, 2016-07-05 1.3113, '
      + '2016-07-06 1.2977, 2016-07-07 1.3022, 2016-07-08 1.2986'),
  },
  {
    from: 'EUR', to: 'CHF', name: 'the euro', one: 'Swiss francs for 1 euro', event: '2015-01-15', ticks: [1, 1.1, 1.2],
    points: rows('2015-01', '05 1.2016, 06 1.2014, 07 1.2011, 08 1.2010, 09 1.2010, 12 1.2010, 13 1.2010, 14 1.2010, 15 1.0280, '
      + '16 1.0128, 19 1.0120, 20 1.0087, 21 0.9997, 22 0.9943, 23 0.9816, 26 1.0014, 27 1.0170, 28 1.0242, 29 1.0372, 30 1.0468'),
  },
];
const SENT = 1000;

// The day before, the big day, and the difference, for 1,000
export function bigDay({ points, event }) {
  const at = points.findIndex(({ date }) => date === event);
  const [before, after] = [points[at - 1], points[at]];
  return { at, before, after, fall: (1 - after.rate / before.rate) * 100, had: SENT * before.rate, got: SENT * after.rate };
}
const DAYS = MOVES.map(bigDay);
const less = i => `${formatAmount(DAYS[i].had - DAYS[i].got, MOVES[i].to)} ${MOVES[i].to} less`;
const day  = date => formatDate(date).replace(/ \d{4}$/, '');

const strong = text => <strong className="nowrap">{text}</strong>;
const fell = i => {
  const { from, to, name } = MOVES[i];
  const { before, after, fall, had, got } = DAYS[i];
  return (
    <>{name} fell {strong(`${fall.toFixed(1)}%`)}, from {formatRate(before.rate)} to {formatRate(after.rate)}. For {withCommas(String(SENT))} {from},
      that is {formatAmount(got, to)} {to} instead of {formatAmount(had, to)}: {strong(less(i))}.</>
  );
};
const STEPS = [
  { name: 'The pound before', ms: 4500,
    text: <>June 2016: the UK is about to vote on leaving the EU. The day before the result, 1 pound buys {strong(`${formatRate(DAYS[0].before.rate)} USD`)}.</> },
  { name: 'The pound falls', ms: 8000, text: <>The result comes in on 24 June. In one day {fell(0)}</> },
  { name: 'The euro before', ms: 4500,
    text: <>January 2015: Switzerland’s central bank keeps the euro at 1.20 francs or more. The rate barely moves from {strong(`${formatRate(DAYS[1].before.rate)} CHF`)}.</> },
  { name: 'The euro falls', ms: 4000, text: <>On 15 January, the central bank drops that limit. In one day {fell(1)}</> },
];

// Both charts run from 20% below to 3% above the rate on the day before, so the falls can be compared by eye
const TOP = 1.03, BOTTOM = 0.8;
const placeY = (rate, base) => ((TOP - rate / base) / (TOP - BOTTOM)) * 100;

function Chart({ move: { points, ticks, one }, big: { at, before, after, fall }, done, ms }) {
  const last = points.length - 1;
  const x = i => (i / last) * 100;
  const y = rate => placeY(rate, before.rate);
  const line = (from, to) => points.slice(from, to + 1).map((p, i) => `${i ? 'L' : 'M'}${x(from + i)} ${y(p.rate)}`).join('');
  // Draws up to the day before in the first step, then the fall, and after a moment the rest
  const drawn = done ? x(at) + Math.min(100 - x(at), Math.max(0, ms - 1500) / 40) : x(at - 1) * Math.min(1, ms / 3000);
  return (
    <>
      <p className="moves-title"><strong>{one}</strong><span>{formatDate(points[0].date)} to {formatDate(points[last].date)}</span></p>
      <div className="moves-plot">
        {ticks.map(rate => <span key={rate} className="moves-tick" style={{ top: `${y(rate)}%` }}><i>{rate.toFixed(2)}</i></span>)}
        <span className={`moves-day${done ? ' is-on' : ''}`} style={{ left: `${x(at)}%` }}>
          <b>{day(after.date)}</b><strong>Down {fall.toFixed(1)}%</strong><span>in one day</span>
        </span>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ clipPath: `inset(-10% ${100 - drawn}% -10% -2%)` }}>
          <path d={line(0, done ? last : at - 1)} />{done && <path className="is-fall" d={line(at - 1, at)} />}
        </svg>
      </div>
    </>
  );
}

export default function BigMovesDemo() {
  const demo = useDemo(STEPS);
  const { step, at } = demo;
  const which = step < 2 ? 0 : 1;
  const done  = step % 2 === 1;
  const { from, to } = MOVES[which];
  const { before, after, had, got } = DAYS[which];
  return (
    <figure className="demo" aria-label="Animated charts: two days with a very big move in an exchange rate">
      <div className="demo-top">
        <strong>Real rates</strong>
        <span>ECB daily reference rates. The scales don’t start at zero</span>
      </div>
      <div className="moves" ref={demo.frameRef} aria-hidden="true">
        <Chart key={which} move={MOVES[which]} big={DAYS[which]} done={done} ms={at(step)} />
        <div className="moves-money">
          <strong>What {withCommas(String(SENT))} {from} brings</strong>
          <p>{day(before.date)}<b>{formatAmount(had, to)} {to}</b></p>
          <p className={done ? 'is-bad' : 'is-off'}>{day(after.date)}<b>{formatAmount(got, to)} {to}</b></p>
        </div>
      </div>
      <DemoSteps steps={STEPS} demo={demo} />
    </figure>
  );
}
