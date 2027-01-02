// The currency peg guide: its links, claims and dates, and the animated picture's numbers and steps
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { getPost } from './blogPosts';
import { checkFee, formatAmount } from './fx';
import { allPages, metaFor } from './pageMeta';
import { PEG } from './PegDemo';

const PATH = '/blog/what-is-a-currency-peg';
const post = getPost('what-is-a-currency-peg');
// By hand: 7.80 × 0.98 = 7.644; 1,000 × 7.644 = 7,644; 7,800 − 7,644 = 156
const STEPS = [
  'Hong Kong keeps 1 US dollar between 7.75 and 7.85 Hong Kong dollars.',
  'If the rate reaches 7.85, the authority buys Hong Kong dollars from banks at that price. That stops the Hong Kong dollar from getting weaker.',
  'If it reaches 7.75, the authority sells Hong Kong dollars to banks at that price. That stops the Hong Kong dollar from getting stronger.',
  'The limits don’t cover your bank’s margin. Say the mid-market rate is 7.80 and the margin is 2%. You get 7.6440, so 1,000 USD brings 7,644.00 HKD instead of 7,800.00: 156.00 HKD less.',
];
const LINKS = [
  ['mid-market rate', '/blog/what-is-the-mid-market-rate'],
  ['margin', '/blog/what-is-fx-margin'],
  ['since 1983', 'https://www.hkma.gov.hk/eng/news-and-media/insight/2023/05/20230503/'],
  ['two limits', 'https://www.hkma.gov.hk/eng/key-functions/money/linked-exchange-rate-system/how-does-the-lers-work/'],
  ['since November 1997', 'https://www.imf.org/-/media/files/publications/cr/2025/english/1areea2025001-source-pdf.pdf'],
  ['lower inflation and steadier exchange rates', 'https://www.imf.org/external/pubs/ft/fandd/2009/12/ghosh.htm'],
  ['tied to those of the other currency', 'https://www.imf.org/external/pubs/ft/fandd/2008/03/basics.htm'],
  ['run out of reserves', 'https://www.imf.org/external/pubs/ft/fandd/2008/03/basics.htm'],
  ['6% below its old floor', 'https://www.bankofengland.co.uk/-/media/boe/files/quarterly-bulletin/1992/operation-of-monetary-policy-qb-1992-q4.pdf'],
  ['September 2011', 'https://www.snb.ch/en/publications/communication/press-releases/2011/pre_20110906'],
  ['with immediate effect', 'https://www.bis.org/review/r150116a.htm'],
  ['big moves', '/blog/what-causes-big-moves-in-exchange-rates'],
  ['dirham', '/currency/AED'],
  ['euro', '/currency/EUR'],
  ['Fee Checker', '/fee-checker'],
];

let scrollTo;
beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  global.fetch = jest.fn(() => new Promise(() => {}));
  window.gtag = jest.fn();
  navigator.sendBeacon = jest.fn(() => true);
  window.IntersectionObserver = class {
    constructor(callback) { scrollTo = () => act(() => callback([{ isIntersecting: true }])); }
    observe() {}
    disconnect() {}
  };
});
afterEach(() => {
  jest.useRealTimers();
  ['gtag', 'IntersectionObserver', 'matchMedia'].forEach(name => delete window[name]);
  delete navigator.sendBeacon;
});

const open   = () => render(<MemoryRouter initialEntries={[PATH]}><App /></MemoryRouter>);
const texts  = selector => [...document.querySelectorAll(selector)].map(node => node.textContent);
const pass   = ms => act(() => { jest.advanceTimersByTime(ms); });
const step   = () => document.querySelector('.demo [aria-current="step"]').textContent;
const button = name => within(document.querySelector('.demo')).queryByRole('button', { name });
const left   = selector => parseFloat(document.querySelector(selector).style.left);
const spot   = rate => ((rate - 7.6) / 0.3) * 100; // the line runs from 7.60 to 7.90
const mid    = () => document.querySelector('.price.is-mid').textContent;

test('renders, with a link for every claim and no leftover markup', () => {
  open();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('What is a currency peg, and what happens when it breaks?');
  expect([...document.querySelectorAll('article a')].map(a => [a.textContent, a.getAttribute('href')])).toEqual(LINKS);
  const known = allPages().map(page => page.path);
  LINKS.forEach(([, href]) => expect(href.startsWith('https://') || known.includes(href)).toBe(true));
  expect(document.querySelector('article').textContent).not.toMatch(/\*|\]\(|## |\[\[/);
});

test('calls the franc’s limit a cap, and drops the old claims', () => {
  expect(post.content).toContain('**The Swiss franc, 2015.** This was a cap, not a full peg.');
  expect(JSON.stringify(post)).not.toMatch(/20%|ever seen|fortunes|wiped out|Soros|billion|economists|oil|30 years|constant intervention|dramatic|fascinating|significant news/i);
});

test('says when it was first published and when it changed', () => {
  open();
  expect(screen.getByText(/21 Mar 2026 \(updated 2 Jan 2027\)/)).toBeInTheDocument();
  expect(metaFor(PATH).jsonLd['@graph'][0]).toMatchObject({ datePublished: '2026-03-21', dateModified: '2027-01-02' });
  expect(allPages()).toContainEqual({ path: PATH, listed: true, updated: '2027-01-02' });
  expect(metaFor(PATH).description).toBe(post.excerpt); // short enough to be shown whole
});

test('the picture, the text and the maths give the same numbers', () => {
  expect(PEG).toEqual({ low: 7.75, mid: 7.8, high: 7.85, margin: 2, sent: 1000, from: 'USD', to: 'HKD' });
  const { yourRate, costReceived, marginPct } = checkFee({ midRate: 7.8, sent: 1000, received: 7644 });
  expect([yourRate, costReceived, marginPct].map(n => n.toFixed(4))).toEqual(['7.6440', '156.0000', '2.0000']);
  expect(post.content).toContain('7.75 and 7.85 Hong Kong dollars for 1 US dollar');
  // 1.20 × 3.6725 = 4.407 and 1.30 × 3.6725 = 4.77425
  expect([1.2, 1.3].map(rate => formatAmount(1000 * rate * 3.6725, 'AED'))).toEqual(['4,407.00', '4,774.25']);
  expect(post.content).toContain('from 1.20 to 1.30 US dollars, 1,000 GBP goes from 4,407.00 to 4,774.25 AED');
  // The stored ECB rates in the big moves guide: 1.2010 to 1.0280
  expect(((1 - 1.028 / 1.201) * 100).toFixed(1)).toBe('14.4');
  expect(post.content).toContain('the euro fell 14.4% against the franc in one day');
});

test('every step is there as text, and the picture is named', () => {
  open();
  expect(texts('.demo details li')).toEqual(STEPS);
  expect(document.querySelector('.peg')).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getByRole('figure', { name: 'Animated example: how Hong Kong keeps its dollar between two limits, and what a bank’s margin does' })).toBeInTheDocument();
});

test('the rate stops at each limit, and only the bank’s rate goes outside them', () => {
  open();
  expect(texts('.peg .is-below')).toEqual(['Lower limit7.75', 'Upper limit7.85']);
  expect(texts('.peg-ways span')).toEqual(['← Stronger HKD', 'Weaker HKD →']); // more HKD for 1 USD is a weaker HKD
  expect(document.querySelector('.peg-ways')).toBeVisible();
  expect(mid()).toBe('Mid-market7.80');
  fireEvent.click(button('Step 2: The upper limit'));
  expect([mid(), ...texts('.peg-act.is-on')]).toEqual(['Mid-market7.85', 'Authoritybuys HKD']);
  expect(left('.is-mid')).toBeCloseTo(spot(7.85), 6);
  fireEvent.click(button('Step 3: The lower limit'));
  expect([mid(), ...texts('.peg-act.is-on')]).toEqual(['Mid-market7.75', 'Authoritysells HKD']);
  expect(left('.is-mid')).toBeCloseTo(spot(7.75), 6);
  expect(texts('.is-yours')).toEqual([]);
  fireEvent.click(button('Step 4: Your bank'));
  expect([mid(), ...texts('.is-yours.is-on, .midpoint-gap.is-on, .peg-act')]).toEqual(['Mid-market7.80', 'Your rate7.6440', '156.00 HKD less']);
  expect(document.querySelector('.peg-ways')).not.toBeVisible(); // a margin is not a move in the currency
  expect(left('.is-yours')).toBeCloseTo(spot(7.644), 6);
  expect(left('.midpoint-gap')).toBeCloseTo(spot(7.644), 6);
});

test('plays once when it comes into view, in under 18 seconds, and can be paused', () => {
  open();
  pass(60000);
  expect(step()).toBe('1');
  scrollTo();
  pass(4500);
  expect([step(), mid(), texts('.peg-act.is-on').length]).toEqual(['2', expect.stringMatching(/7\.8[23]$/), 0]); // on its way
  pass(600);
  expect([mid(), texts('.peg-act.is-on').length]).toEqual(['Mid-market7.85', 1]);
  fireEvent.click(button('Pause'));
  pass(60000);
  expect(step()).toBe('2');
  fireEvent.click(button('Play'));
  pass(12500);
  expect(step()).toBe('4');
  expect(button('Replay')).toBeInTheDocument();
  expect(texts('.midpoint-gap.is-on')).toEqual(['156.00 HKD less']);
});

test('reduced motion: the last step whole at once, and nothing plays', () => {
  window.matchMedia = query => ({ matches: query.includes('reduced-motion: reduce') });
  open();
  pass(60000);
  expect([step(), ...texts('.midpoint-gap.is-on')]).toEqual(['4', '156.00 HKD less']);
  expect(button(/Play|Pause|Replay/)).toBeNull();
});

test('the picture loads and counts nothing', () => {
  open();
  global.fetch.mockClear();
  window.gtag.mockClear();
  scrollTo();
  pass(20000);
  expect(document.querySelectorAll('article img, article [aria-live], article a[href*="prf.hn"]')).toHaveLength(0);
  [global.fetch, window.gtag, navigator.sendBeacon].forEach(call => expect(call).not.toHaveBeenCalled());
});
