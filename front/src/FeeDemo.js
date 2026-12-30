// src/FeeDemo.js - the animated example in the bank transfer guide. It is made of the Fee Checker's own pieces and
// maths, but nothing in it can be used, and it loads and counts nothing.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Chevron } from './CurrencyDropdown';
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
const STARTS = STEPS.map((_, i) => STEPS.slice(0, i).reduce((sum, { ms }) => sum + ms, 0));
const END    = STARTS[5] + STEPS[5].ms;
const TICK   = 100;

const endOf  = step => STARTS[step] + STEPS[step].ms - TICK; // everything in the step is done, the next hasn't begun
const typed  = (value, ms) => withCommas(String(value).slice(0, Math.max(0, Math.floor((ms - 700) / 180))));

// Looks like a field, but is only text
const Box = ({ name, active, className = '', children }) =>
  <span className={`input demo-box ${className}`} data-active={name === active || undefined}>{children}</span>;
const Amount = ({ name, active, value, code }) => (
  <span className={`number${code ? ' has-code' : ''}`} style={{ '--em': inputWidth(value) || 1 }}>
    <Box name={name} active={active}>{value || <span className="demo-empty">0</span>}</Box>
    {code && <span className="number-code">{code}</span>}
  </span>
);
const Pick = ({ children, ...props }) => <Box className="cdd-trigger" {...props}>{children}<Chevron /></Box>;

const noMotion = () => !window.IntersectionObserver || Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

export default function FeeDemo() {
  const [still] = useState(noMotion);           // no motion: the last step, and the others by button
  const [time, setTime]       = useState(still ? endOf(5) : 0); // the whole demo follows from this, in ms
  const [playing, setPlaying] = useState(false);
  const touched = useRef(still);                // it starts by itself at most once
  const windowRef = useRef(null);
  const pageRef   = useRef(null);
  const ringRef   = useRef(null);

  const step   = STARTS.filter(start => time >= start).length - 1;
  const ended  = time >= endOf(5);
  const at     = i => time - STARTS[i];
  const active = [
    at(0) < 2200 ? 'sent' : 'sentCurrency', 'transferFee', at(2) < 2200 ? 'received' : 'receivedCurrency', 'date',
  ][step];

  useEffect(() => {
    if (still) return undefined;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      if (!touched.current) { touched.current = true; setPlaying(true); }
    }, { threshold: 0.6 });
    observer.observe(windowRef.current);
    return () => observer.disconnect();
  }, [still]);

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setInterval(() => setTime(t => Math.min(t + TICK, END)), TICK);
    return () => clearInterval(timer);
  }, [playing]);
  useEffect(() => { if (ended) setPlaying(false); }, [ended]);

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
  }, [step, active]);

  const go   = i => { touched.current = true; setPlaying(false); setTime(endOf(i)); };
  const play = () => { touched.current = true; if (ended) setTime(0); setPlaying(v => !v); };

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
      <div className="demo-captions">
        {STEPS.map(({ name, text }, i) => (
          <p key={name} className={i === step ? 'is-on' : undefined}><span className="demo-count">{i + 1} of {STEPS.length}</span> {text}</p>
        ))}
      </div>
      <div className="demo-controls">
        {!still && <button type="button" className="btn-line" onClick={play}>{playing ? 'Pause' : ended ? 'Replay' : 'Play'}</button>}
        <div role="group" aria-label="Steps">
          {STEPS.map(({ name }, i) => (
            <button key={name} type="button" aria-label={`Step ${i + 1}: ${name}`} aria-current={i === step ? 'step' : undefined}
              onClick={() => go(i)}><span>{i + 1}</span></button>
          ))}
        </div>
      </div>
      <details>
        <summary>Read the steps as text</summary>
        <ol>{STEPS.map(({ name, text }) => <li key={name}>{text}</li>)}</ol>
      </details>
    </figure>
  );
}
