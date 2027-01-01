// src/FeeDemo.js - the animated example in the bank transfer guide. It is made of the Fee Checker's own pieces and
// maths, but nothing in it can be used, and it loads and counts nothing.
import React, { useLayoutEffect, useRef } from 'react';
import { Chevron } from './CurrencyDropdown';
import { DemoSteps, useDemo } from './demoPlayer';
import { FeeFields, HiddenFee } from './FeeResult';
import { checkFee, feeBand, formatAmount, formatRate, inputWidth, totalCost, withCommas } from './fx';
import { SwapIcon } from './ui';

// The guide's text gives the same numbers
export const EXAMPLE = { midRate: 1.16, sent: 2000, from: 'GBP', received: 2262, to: 'EUR', transferFee: 15 };
const { midRate, sent, from, received, to, transferFee } = EXAMPLE;
const DAY = '14 May'; // no year, so it doesn't go out of date

const result = checkFee(EXAMPLE);
const cost   = totalCost(result, EXAMPLE);
const money  = (value, code) => <strong className="nowrap">{formatAmount(value, code)} {code}</strong>;
const whole  = value => withCommas(String(value));

const STEPS = [
  { name: 'You sent', ms: 6500,
    text: <>Under <strong>You sent</strong>, enter {whole(sent)} and pick {from}. Leave out the fee, as it has its own box.</> },
  { name: 'Transfer fee', ms: 5500,
    text: <>Your bank added a {transferFee} {from} fee on top, so enter {transferFee} under <strong>Transfer fee</strong>.</> },
  { name: 'They received', ms: 4500,
    text: <>Under <strong>They received</strong>, enter the {whole(received)} that arrived and pick {to}.</> },
  { name: 'Rate from', ms: 5000,
    text: <>Set <strong>Rate from</strong> to the day your bank set the rate. Our mid-market rate of {formatRate(midRate)} is made up.</> },
  { name: 'Hidden fee', ms: 6500,
    text: <>The exchange rate hid a fee of {money(result.costReceived, to)}. That is {result.marginPct.toFixed(2)}%, or about {formatAmount(result.costSent, from)} {from}. We call that {feeBand(result.marginPct).toLowerCase()}.</> },
  { name: 'Total cost', ms: 1000,
    text: <>With the {formatAmount(transferFee, from)} {from} fee, the transfer cost {money(cost.total, from)} in total. That is {cost.pct.toFixed(2)}% of the {formatAmount(cost.paid, from)} {from} you paid.</> },
];
const typed  = (value, ms) => withCommas(String(value).slice(0, Math.max(0, Math.floor((ms - 700) / 180))));

// Looks like a field, but is only text
export const Box = ({ name, active, className = '', children }) =>
  <span className={`input demo-box ${className}`} data-active={name === active || undefined}>{children}</span>;
const Amount = ({ name, active, value, code }) => (
  <span className={`number${code ? ' has-code' : ''}`} style={{ '--em': inputWidth(value) || 1 }}>
    <Box name={name} active={active}>{value || <span className="demo-empty">0</span>}</Box>
    {code && <span className="number-code">{code}</span>}
  </span>
);
export const Pick = ({ children, ...props }) => <Box className="cdd-trigger" {...props}>{children}<Chevron /></Box>;

export default function FeeDemo() {
  const demo = useDemo(STEPS);
  const { frameRef: windowRef, step, at } = demo;
  const pageRef   = useRef(null);
  const ringRef   = useRef(null);

  const active = [
    at(0) < 2200 ? 'sent' : 'sentCurrency', 'transferFee', at(2) < 2200 ? 'received' : 'receivedCurrency', 'date',
  ][step];

  // Scrolls the little page to the active field or the result, and puts the ring around the field
  useLayoutEffect(() => {
    const place = () => {
      const page   = pageRef.current;
      const origin = page.getBoundingClientRect();
      const field  = page.querySelector('[data-active]');
      const height = windowRef.current.clientHeight;
      const { top, left, width, height: tall } = (field || page.querySelector('.demo-result')).getBoundingClientRect();
      const y = top - origin.top;
      const target = field ? y - (height - tall) / 2 : step === 4 ? y : Infinity;
      const max = field ? page.querySelector('.band').offsetHeight - height : page.offsetHeight - height;
      page.style.transform = `translateY(${-Math.max(0, Math.min(target, max))}px)`;
      if (field) Object.assign(ringRef.current.style, { transform: `translate(${left - origin.left}px, ${y}px)`, width: `${width}px`, height: `${tall}px` });
    };
    place();
    if (!window.ResizeObserver) return undefined;
    const sizes = new ResizeObserver(place); // the width of the screen, or the fonts arriving
    [windowRef.current, pageRef.current].forEach(node => sizes.observe(node));
    return () => sizes.disconnect();
  }, [windowRef, step, active]);

  const code   = at(0) >= 3000 ? from : 'USD'; // the page starts on US dollars
  const amount = (name, value, i, end) => <Amount name={name} active={active} value={typed(value, at(i))} code={end} />;
  return (
    <figure className="demo" aria-label="Animated example of the Fee Checker">
      <div className="demo-top">
        <strong>Example</strong>
        <span>Mid-market rate {formatRate(midRate)} (made up)</span>
      </div>
      <div className="demo-window" ref={windowRef} aria-hidden="true">
        <div className={`demo-page is-step-${step + 1}`} ref={pageRef}>
          <div className="band">
            <FeeFields id="demo-" code={code}
              sent={amount('sent', sent, 0)}
              sentCurrency={<Pick name="sentCurrency" active={active}>{code}</Pick>}
              transferFee={amount('transferFee', transferFee, 1, code)}
              swap={<span className="swap"><SwapIcon /></span>}
              received={amount('received', received, 2)}
              receivedCurrency={<Pick name="receivedCurrency" active={active}>{to}</Pick>}
              date={<Box name="date" active={active}>{at(3) >= 1500 ? DAY : 'Today'}</Box>} />
          </div>
          <div className="demo-result">
            <HiddenFee result={result} {...{ sent, transferFee, from, to }} />
          </div>
          <div className="demo-ring" ref={ringRef} />
        </div>
      </div>
      <DemoSteps steps={STEPS} demo={demo} />
    </figure>
  );
}
