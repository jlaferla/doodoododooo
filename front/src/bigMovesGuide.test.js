// The big moves guide: its links and dates, and that its text and charts match the stored ECB rates
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { MOVES, bigDay } from './BigMovesDemo';
import { getPost } from './blogPosts';
import { allPages, metaFor } from './pageMeta';

const PATH = '/blog/what-causes-big-moves-in-exchange-rates';
const post = getPost('what-causes-big-moves-in-exchange-rates');
// By hand: 1.3704 / 1.4869 = 0.92165, so 7.8% down; 1.0280 / 1.2010 = 0.85595, so 14.4% down
const STEPS = [
  'June 2016: the UK is about to vote on leaving the EU. The day before the result, 1 pound buys 1.4869 USD.',
  'The result comes in on 24 June. In one day the pound fell 7.8%, from 1.4869 to 1.3704. For 1,000 GBP, that is 1,370.40 USD instead of 1,486.90: 116.50 USD less.',
  'January 2015: Switzerland’s central bank keeps the euro at 1.20 francs or more. The rate barely moves from 1.2010 CHF.',
  'On 15 January, the central bank drops that limit. In one day the euro fell 14.4%, from 1.2010 to 1.0280. For 1,000 EUR, that is 1,028.00 CHF instead of 1,201.00: 173.00 CHF less.',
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
const hidden = () => Number(document.querySelector('.moves-plot svg').style.clipPath.match(/inset\(-10% ([\d.]+)%/)[1]); // % of the line still covered

test('renders, with working links and no leftover markup', () => {
  open();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('What causes big moves in exchange rates?');
  const links = [...document.querySelectorAll('article a')].map(a => a.getAttribute('href'));
  const known = allPages().map(page => page.path);
  expect(links.filter(href => !href.startsWith('https://')))
    .toEqual(['/blog/what-is-a-currency-peg', '/currency/USD', '/fee-checker', '/blog/what-is-the-mid-market-rate']);
  expect(links).toHaveLength(15);
  links.forEach(href => expect(href.startsWith('https://') || known.includes(href)).toBe(true));
  expect(document.querySelector('article').textContent).not.toMatch(/\*|\]\(|## |\[\[/);
});

test('drops the old mistakes', () => {
  expect(JSON.stringify(post)).not.toMatch(/15%|in minutes|pegged|more reliably|ever seen|store of value|clearest/);
});

test('says when it was first published and when it changed', () => {
  open();
  expect(screen.getByText(/17 Mar 2026 \(updated 31 Dec 2026\)/)).toBeInTheDocument();
  expect(metaFor(PATH).jsonLd['@graph'][0]).toMatchObject({ datePublished: '2026-03-17', dateModified: '2026-12-31' });
  expect(allPages()).toContainEqual({ path: PATH, listed: true, updated: '2026-12-31' });
  expect(metaFor(PATH).description).toBe(post.excerpt); // short enough to be shown whole
});

test('the stored rates are 20 working days each, in order, and the text follows from them', () => {
  MOVES.forEach(({ points, event }) => {
    expect(points).toHaveLength(20);
    const dates = points.map(({ date }) => date);
    expect(dates).toEqual([...new Set(dates)].sort());
    expect(dates).toContain(event);
    dates.forEach(date => expect([1, 2, 3, 4, 5]).toContain(new Date(date).getUTCDay()));
  });
  expect(MOVES.map(({ points }) => [points[0], points[19]])).toEqual([
    [{ date: '2016-06-13', rate: 1.4171 }, { date: '2016-07-08', rate: 1.2986 }],
    [{ date: '2015-01-05', rate: 1.2016 }, { date: '2015-01-30', rate: 1.0468 }],
  ]);
  // As read from the European Central Bank's rates on 31 December 2026
  expect(MOVES.map(({ points }) => points.map(({ rate }) => rate))).toEqual([
    [1.4171, 1.4123, 1.4187, 1.4138, 1.4287, 1.4646, 1.474, 1.4693, 1.4869, 1.3704, 1.3187, 1.3386, 1.3434, 1.3433, 1.3283, 1.3275, 1.3113, 1.2977, 1.3022, 1.2986],
    [1.2016, 1.2014, 1.2011, 1.201, 1.201, 1.201, 1.201, 1.201, 1.028, 1.0128, 1.012, 1.0087, 0.9997, 0.9943, 0.9816, 1.0014, 1.017, 1.0242, 1.0372, 1.0468],
  ]);
  const [pound, euro] = MOVES.map(bigDay);
  expect([pound.before, pound.after]).toEqual([{ date: '2016-06-23', rate: 1.4869 }, { date: '2016-06-24', rate: 1.3704 }]);
  expect([euro.before, euro.after]).toEqual([{ date: '2015-01-14', rate: 1.201 }, { date: '2015-01-15', rate: 1.028 }]);
  const rise = (euro.before.rate / euro.after.rate - 1) * 100; // the franc against the euro
  expect(post.content).toContain(`When the euro fell ${euro.fall.toFixed(1)}% against the franc, the franc rose ${rise.toFixed(1)}% against the euro.`);
});

test('every step is there as text, with the right numbers', () => {
  open();
  expect(texts('.demo details li')).toEqual(STEPS);
  expect(document.querySelector('.moves')).toHaveAttribute('aria-hidden', 'true');
  expect(texts('.demo-top')).toEqual(['Real ratesECB daily reference rates. The scales don’t start at zero']);
});

test('draws each chart day by day, once it comes into view, and can be paused', () => {
  open();
  pass(60000);
  expect([step(), hidden()]).toEqual(['1', 100]);
  scrollTo();
  pass(4400);
  expect(hidden()).toBeCloseTo(100 - (8 / 19) * 100, 5); // up to the day before
  expect(texts('.moves-day.is-on')).toEqual([]);
  pass(300);
  expect(step()).toBe('2');
  expect(texts('.moves-day.is-on')).toEqual(['24 JunDown 7.8%in one day']);
  expect(hidden()).toBeCloseTo(100 - (9 / 19) * 100, 5);
  pass(6500);
  expect(hidden()).toBe(0);
  fireEvent.click(button('Pause'));
  pass(60000);
  expect(step()).toBe('2');
  fireEvent.click(button('Play'));
  pass(60000);
  expect([step(), hidden()]).toEqual(['4', 0]);
  expect(texts('.moves-day.is-on')).toEqual(['15 JanDown 14.4%in one day']);
  expect(texts('.moves-money p')).toEqual(['14 Jan1,201.00 CHF', '15 Jan1,028.00 CHF']);
  fireEvent.click(button('Step 2: The pound falls'));
  expect(hidden()).toBe(0);
  expect(texts('.moves-money p')).toEqual(['23 Jun1,486.90 USD', '24 Jun1,370.40 USD']);
});

test('each tick and point sits at its true height, on the same percentage scale', () => {
  open();
  const height = rate => parseFloat([...document.querySelectorAll('.moves-tick')].find(node => node.textContent === rate).style.top);
  // 23% of the starting rate fills the height
  expect(height('1.20') - height('1.50')).toBeCloseTo((0.3 / 1.4869 / 0.23) * 100, 5);
  fireEvent.click(button('Step 4: The euro falls'));
  expect(height('1.00') - height('1.20')).toBeCloseTo((0.2 / 1.201 / 0.23) * 100, 5);
  const ys = document.querySelector('.moves-plot path').getAttribute('d').split(/[ML]/).slice(1).map(p => Number(p.split(' ')[1]));
  expect(ys).toHaveLength(20);
  ys.forEach(y => { expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(100); });
  expect(ys[8] - ys[7]).toBeCloseTo((0.173 / 1.201 / 0.23) * 100, 5);
});

test('reduced motion: the last chart whole at once, and nothing plays', () => {
  window.matchMedia = query => ({ matches: query.includes('reduced-motion: reduce') });
  open();
  pass(60000);
  expect([step(), hidden()]).toEqual(['4', 0]);
  expect(button(/Play|Pause|Replay/)).toBeNull();
});

test('the charts load and count nothing', () => {
  open();
  global.fetch.mockClear();
  window.gtag.mockClear();
  scrollTo();
  pass(30000);
  expect(document.querySelectorAll('article img, article [aria-live], article a[href*="prf.hn"]')).toHaveLength(0);
  [global.fetch, window.gtag, navigator.sendBeacon].forEach(call => expect(call).not.toHaveBeenCalled());
});
