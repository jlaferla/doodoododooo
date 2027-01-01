// The guide to reading a rate table: its links and dates, and that its numbers and picture match the real table
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { getPost } from './blogPosts';
import { TABLE } from './RatesDemo';
import { formatRate, withMargin } from './fx';
import { allPages, metaFor } from './pageMeta';

const PATH = '/blog/how-to-read-an-exchange-rate-table';
const post = getPost('how-to-read-an-exchange-rate-table');
const STEPS = [
  'Under Currency, pick the base. Here it is USD and the amount is 1,000, so every row is about 1,000 USD.',
  'Read the EUR row. The rate says 1 USD buys 0.9000 EUR. So 1,000 USD is 900.00 EUR.',
  'Make EUR the base and the rate turns round: 1 EUR buys 1.1111 USD. That is 1 divided by 0.9000.',
  'Back to USD, on another day. The rate is up from 0.9000 to 0.9500: the dollar got stronger. The same 1,000 USD is now 950.00 EUR.',
  'Back at 0.9000, type 2 under Margin, %. The amount goes up by 2%, from 900.00 EUR to 918.00 EUR. That is the price of 1,000 USD in euros, with 2% on top.',
];
// By hand: 1,000 × 0.9, 0.75 and 150; from euros 1 ÷ 0.9, 0.75 ÷ 0.9 and 150 ÷ 0.9; then + 2%
const USD_ROWS = [['EUR', '0.9000', '900.00'], ['GBP', '0.7500', '750.00'], ['JPY', '150.0000', '150,000']];
const TABLES = [
  ['1,000 USD in every currency', null, USD_ROWS],
  ['1,000 USD in every currency', 'EUR', USD_ROWS],
  ['1,000 EUR in every currency', 'USD', [['USD', '1.1111', '1,111.11'], ['GBP', '0.8333', '833.33'], ['JPY', '166.6667', '166,667']]],
  ['1,000 USD in every currency', 'EUR', [['EUR', '0.9500', '950.00'], ...USD_ROWS.slice(1)]],
  ['1,000 USD in every currency', 'EUR', [['EUR', '0.90000.9180', '900.00', '918.00'], ['GBP', '0.75000.7650', '750.00', '765.00'], ['JPY', '150.0000153.0000', '150,000', '153,000']]],
];

let scrollTo;
beforeEach(() => {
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

const open   = (path = PATH) => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
const texts  = (selector, root = document) => [...root.querySelectorAll(selector)].map(node => node.textContent);
const pass   = ms => act(() => { jest.advanceTimersByTime(ms); });
const step   = () => document.querySelector('.demo [aria-current="step"]').textContent;
const button = name => within(document.querySelector('.demo')).queryByRole('button', { name });
const go     = i => fireEvent.click(document.querySelectorAll('.demo-controls div button')[i]);
// Each row without the currency's name, which only wide screens show
const rows   = () => [...document.querySelectorAll('.rates-table tbody tr')].map(tr => texts('th, td:not(.wide-only)', tr));
const picture = () => [texts('.rates-demo-title')[0], texts('.is-read .rates-code')[0] || null, rows()];

test('renders, with working links and no leftover markup', () => {
  open();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('How to read an exchange rate table without getting confused');
  const links = [...document.querySelectorAll('article a')].map(a => a.getAttribute('href'));
  const known = allPages().map(page => page.path);
  expect(links).toEqual(['/rates', '/blog/what-is-the-mid-market-rate', '/blog/what-does-strong-weak-currency-mean', '/fee-checker', '/']);
  links.forEach(href => expect(known).toContain(href));
  expect(document.querySelector('article').textContent).not.toMatch(/\*|\]\(|## |\[\[/);
});

test('drops the old mistakes', () => {
  expect(JSON.stringify(post)).not.toMatch(/£|pips|header|margin calculator|intuitive|any single number|hover|actually receive/);
});

test('says when it was first published and when it changed', () => {
  open();
  expect(screen.getByText(/22 Mar 2026 \(updated 1 Jan 2027\)/)).toBeInTheDocument();
  expect(metaFor(PATH).jsonLd['@graph'][0]).toMatchObject({ datePublished: '2026-03-22', dateModified: '2027-01-01' });
  expect(allPages()).toContainEqual({ path: PATH, listed: true, updated: '2027-01-01' });
  expect(metaFor(PATH).description).toBe(post.excerpt); // short enough to be shown whole
});

test('the numbers in the text are right', () => {
  const said = text => expect(post.content).toContain(text);
  expect(TABLE).toEqual({ amount: 1000, margin: 2, rates: { USD: 1, EUR: 0.9, GBP: 0.75, JPY: 150 }, later: { EUR: 0.95 } });
  said(`- 1 USD = ${formatRate(0.9)} EUR\n- 1 EUR = ${formatRate(1 / 0.9)} USD`);
  said(`you get ${(100000 * (1.275 - 1.27)).toFixed(0)} USD more`);
  said(`With a 2% margin, the table shows ${withMargin(900, 2).toFixed(2)} EUR`);
  expect([formatRate(0.01), formatRate(0.0099)]).toEqual(['0.0100', '0.009900']); // four decimals, or six below 0.01
});

test('the picture shows the right table at every step, and the same as text', () => {
  open();
  expect(texts('.demo details li')).toEqual(STEPS);
  TABLES.forEach((table, i) => {
    go(i);
    expect(picture()).toEqual(table);
    expect(texts('.rates-demo [data-active]')).toEqual([['USD'], [], ['EUR'], ['USD'], ['2']][i]); // the field that changes
    expect(document.querySelector('.demo-captions .is-on')).toHaveTextContent(`${i + 1} of 5 ${STEPS[i]}`);
  });
  expect(texts('.demo-top')).toEqual(['ExampleA few rows of our rates table, with made-up rates']);
});

test.each([
  ['base=USD&amount=1000', {}, 1],
  ['base=EUR&amount=1000', {}, 2],
  ['base=USD&amount=1000', TABLE.later, 3],
  ['base=USD&amount=1000&margin=2', {}, 4],
])('the real rates page shows the same for %s', async (query, later, i) => {
  global.fetch = jest.fn(() => Promise.resolve({
    ok: true, status: 200, json: () => Promise.resolve({ base_code: 'USD', conversion_rates: { ...TABLE.rates, ...later } }),
  }));
  const headings = () => texts('.rates-table thead th').filter(text => text !== 'Numeric'); // left out of the picture
  const { unmount } = open();
  go(i);
  const [title, , shown] = picture();
  const labels = texts('.rates-demo .field label');
  const columns = headings();
  unmount();
  open(`/rates?${query}`);
  await screen.findByText('Japanese yen');
  const base = query.slice(5, 8);
  expect(document.querySelector('p.big').textContent).toBe(title);
  expect(headings()).toEqual(columns);
  expect(texts('.rates-fields .field label').slice(0, 3)).toEqual(labels);
  // The real small line also says "with margin" on wide screens
  const real = rows().filter(([code]) => code !== base).map(row => row.map(text => text.replace(' with margin', '')));
  expect(real).toEqual(shown);
});

test('plays once when it comes into view, changing each field a moment after its step begins', () => {
  jest.useFakeTimers();
  open();
  pass(60000);
  expect(step()).toBe('1');
  scrollTo();
  pass(9600);
  expect([step(), picture()[0]]).toEqual(['3', TABLES[1][0]]);
  pass(900);
  expect(picture()).toEqual(TABLES[2]);
  fireEvent.click(button('Pause'));
  pass(60000);
  expect(step()).toBe('3');
  fireEvent.click(button('Play'));
  pass(60000);
  expect([step(), picture()]).toEqual(['5', TABLES[4]]);
  fireEvent.click(button('Replay'));
  expect(picture()).toEqual(TABLES[0]);
});

test('reduced motion: the last step at once, and nothing plays', () => {
  window.matchMedia = query => ({ matches: query.includes('reduced-motion: reduce') });
  jest.useFakeTimers();
  open();
  pass(60000);
  expect(picture()).toEqual(TABLES[4]);
  expect(button(/Play|Pause|Replay/)).toBeNull();
});

test('nothing in the picture can be used, and it loads and counts nothing', () => {
  jest.useFakeTimers();
  open();
  global.fetch.mockClear();
  window.gtag.mockClear();
  scrollTo();
  pass(30000);
  const frame = document.querySelector('.rates-demo');
  expect(frame).toHaveAttribute('aria-hidden', 'true');
  expect(frame.querySelectorAll('a, button, input, select, textarea, img, [tabindex], [aria-live]')).toHaveLength(0);
  expect(document.querySelectorAll('article img, article a[href*="prf.hn"]')).toHaveLength(0);
  [global.fetch, window.gtag, navigator.sendBeacon].forEach(call => expect(call).not.toHaveBeenCalled());
});
