// The bank transfer guide: it renders, and the numbers in its example are what the Fee Checker gives
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { blogPosts, getPost } from './blogPosts';
import { EXAMPLE } from './FeeDemo';
import { checkFee, feeBand, totalCost } from './fx';
import { VISUALS } from './GuideVisuals';
import { allPages, metaFor } from './pageMeta';

const SLUG  = 'how-to-check-what-your-bank-charged-international-transfer';
const PATH  = `/blog/${SLUG}`;
const post  = getPost(SLUG);
const RATES = { USD: 1, GBP: 0.75, EUR: 0.87 }; // 0.87 / 0.75 = 1.16, the guide's example rate
// The result, as it reads on the Fee Checker and in the demo
const RESULT = 'Hidden fee58.00 EUR2.50%. Typical retail \\(≈ 50.00 GBP\\)0%1%3%5%10%\\+Transfer fee15.00 GBPTotal cost65.00 GBP3.23% of the 2,015.00 GBP you paid';
const STEPS = [
  'Under You sent, enter 2,000 and pick GBP. Leave out the fee, as it has its own box.',
  'Your bank added a 15 GBP fee on top, so enter 15 under Transfer fee.',
  'Under They received, enter the 2,262 that arrived and pick EUR.',
  'Set Rate from to the day your bank set the rate. Our mid-market rate of 1.1600 is made up.',
  'The exchange rate hid a fee of 58.00 EUR. That is 2.50%, or about 50.00 GBP. We call that typical retail.',
  'With the 15.00 GBP fee, the transfer cost 65.00 GBP in total. That is 3.23% of the 2,015.00 GBP you paid.',
];

beforeEach(() => {
  localStorage.clear();
  global.fetch = jest.fn(() => Promise.resolve({
    ok: true, status: 200, json: () => Promise.resolve({ base_code: 'USD', conversion_rates: RATES }),
  }));
});

const open = path => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
const type = (label, text) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
const pick = (id, code) => {
  fireEvent.click(document.getElementById(id));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: code } });
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
};

test('renders, with working links and no leftover markup', () => {
  open(PATH);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(post.title);
  const article = document.querySelector('article');
  expect(within(article).getAllByRole('link', { name: 'Fee Checker' })[0]).toHaveAttribute('href', '/fee-checker');
  const links = [...article.querySelectorAll('a')].map(a => a.getAttribute('href'));
  const known = allPages().map(page => page.path);
  expect(links).toHaveLength(9);
  links.forEach(href => expect(href.startsWith('https://') || known.includes(href)).toBe(true));
  expect(article.textContent).not.toMatch(/\*|\]\(|## |\[\[/);
  expect(JSON.stringify([post, metaFor(PATH)])).not.toMatch(/[\u2013\u2014]/); // no long dashes
});

test('is in the list of guides, the sitemap and the structured data', () => {
  open('/blog');
  expect(screen.getByRole('link', { name: new RegExp(post.title) })).toHaveAttribute('href', PATH);
  expect(allPages()).toContainEqual({ path: PATH, listed: true, updated: '2026-12-30' });
  expect(metaFor(PATH).jsonLd['@graph'][0]).toMatchObject({ '@type': 'BlogPosting', headline: post.title, datePublished: '2026-12-30' });
});

test('the text, the demo and the maths give the same numbers', () => {
  expect(EXAMPLE).toEqual({ midRate: 1.16, sent: 2000, from: 'GBP', received: 2262, to: 'EUR', transferFee: 15 });
  expect(post.content).toContain('You send 2,000 GBP to an account in euros, your bank adds a 15 GBP fee on top, and 2,262 EUR arrives.');
  // 2,000 × 1.16 = 2,320; 58 EUR short, 2.5%, or 50 GBP; 50 + 15 = 65 of 2,015
  const result = checkFee(EXAMPLE);
  const { total, paid, pct } = totalCost(result, EXAMPLE);
  expect([result.costReceived, result.marginPct, result.costSent, total, paid, pct].map(n => n.toFixed(2)))
    .toEqual(['58.00', '2.50', '50.00', '65.00', '2015.00', '3.23']);
  open(PATH);
  expect(document.querySelector('.demo .fee-main')).toHaveTextContent(new RegExp(`^${RESULT}$`));
  expect([...document.querySelectorAll('.demo ol li')].map(li => li.textContent)).toEqual(STEPS);
  expect([...document.querySelectorAll('.demo-captions p')].map(p => p.textContent)).toEqual(STEPS.map((text, i) => `${i + 1} of 6 ${text}`));
  expect(document.querySelector('.demo-top')).toHaveTextContent('ExampleMid-market rate 1.1600 (made up)');
});

test('the text says what the demo cannot show, and has no old limits or long lists of steps', () => {
  expect(post.content).toContain('leave **Transfer fee** empty, because the hidden fee already includes it');
  expect(post.content).toContain('If another bank takes money along the way, less arrives, so the rate looks worse than it was.');
  expect(JSON.stringify(post)).not.toMatch(/8 March|2026-03-08|## Add the separate fees|## When the rate looks worse/);
});

test('the bands in the guide are the Fee Checker\'s', () => {
  open(PATH);
  const shown = [...document.querySelectorAll('.bands li')].map(li => [...li.children].map(node => node.textContent));
  expect(shown).toEqual([
    ['Excellent', 'Under 1%'], ['Typical retail', '1% to just under 3%'], ['Above average', '3% to just under 5%'], ['Expensive', '5% or more'],
  ]);
  [[0, 0.99], [1, 2.99], [3, 4.99], [5, 50]].forEach((limits, i) => limits.forEach(pct => expect(feeBand(pct)).toBe(shown[i][0])));
});

test('the route shows where each cost comes off, as text', () => {
  open(PATH);
  expect([...document.querySelectorAll('.route li')].map(li => [...li.children].slice(1).map(node => node.textContent))).toEqual([
    ['Your bank', 'Rate markup', 'Sending fee'], ['Another bank', 'Not always', 'Fee along the way'], ['Their bank', 'Receiving fee'],
  ]);
});

test('every picture a post asks for exists, on a line of its own', () => {
  const names = blogPosts.flatMap(({ content }) => content.split('\n').filter(line => line.includes('[[')));
  expect(names).toEqual(['[[money-route]]', '[[fee-demo]]', '[[fee-bands]]', '[[strong-weak]]', '[[big-moves]]', '[[midpoint]]', '[[two-offers]]', '[[margin-slider]]', '[[peg]]', '[[rates-table]]']);
  names.forEach(name => expect(VISUALS).toHaveProperty([name.slice(2, -2)]));
});

describe('the demo', () => {
  let scrollTo;
  const demo   = () => document.querySelector('.demo');
  const fields = () => [...demo().querySelectorAll('.demo-box')].map(box => box.textContent);
  const step   = () => demo().querySelector('[aria-current="step"]').textContent;
  const button = name => within(demo()).queryByRole('button', { name });
  const pass   = ms => act(() => { jest.advanceTimersByTime(ms); });
  const last   = ['2,000', 'GBP', '15', '2,262', 'EUR', '14 May'];

  beforeEach(() => {
    jest.useFakeTimers();
    window.gtag = jest.fn();
    navigator.sendBeacon = jest.fn(() => true);
    window.IntersectionObserver = class {
      constructor(callback) { scrollTo = isIntersecting => act(() => callback([{ isIntersecting }])); }
      observe() {}
      disconnect() {}
    };
  });
  afterEach(() => {
    jest.useRealTimers();
    ['gtag', 'IntersectionObserver', 'matchMedia'].forEach(name => delete window[name]);
    delete navigator.sendBeacon;
  });

  test('plays once when it comes into view, step by step, and stops on the result', () => {
    open(PATH);
    scrollTo(false);
    pass(5000);
    expect([step(), ...fields()]).toEqual(['1', '0', 'USD', '0', '0', 'EUR', 'Today']);
    scrollTo(true);
    pass(1100);
    expect(fields()[0]).toBe('20');
    const seen = [];
    for (let i = 0; i < 60; i++) { pass(500); seen.push(step()); }
    expect([...new Set(seen)]).toEqual(['1', '2', '3', '4', '5', '6']);
    const seconds = seen.indexOf('6') / 2;
    expect(seconds).toBeGreaterThan(20);
    expect(seconds).toBeLessThan(30);
    expect(fields()).toEqual(last);
    expect(button('Replay')).toBeInTheDocument();
    fireEvent.click(button('Replay'));
    expect([step(), fields()[0]]).toEqual(['1', '0']);
    pass(35000);
    expect(step()).toBe('6');
  });

  test('pauses, goes on, and lets readers pick a step', () => {
    open(PATH);
    scrollTo(true);
    pass(8000);
    fireEvent.click(button('Pause'));
    const before = fields();
    pass(60000);
    expect([step(), ...fields()]).toEqual(['2', ...before]);
    fireEvent.click(button('Play'));
    pass(4000);
    expect(step()).toBe('3');
    fireEvent.click(button('Step 4: Rate from'));
    pass(60000);
    expect([step(), ...fields()]).toEqual(['4', ...last]);
    expect(demo().querySelector('.demo-captions .is-on')).toHaveTextContent('4 of 6 ' + STEPS[3]);
    fireEvent.click(button('Step 1: You sent'));
    expect(fields()).toEqual(['2,000', 'GBP', '0', '0', 'EUR', 'Today']);
  });

  test('does not start by itself after a reader has picked a step', () => {
    open(PATH);
    fireEvent.click(button('Step 2: Transfer fee'));
    scrollTo(true);
    pass(60000);
    expect(step()).toBe('2');
  });

  test('reduced motion: the result at once, the steps by button, and nothing plays', () => {
    window.matchMedia = query => ({ matches: query.includes('reduced-motion: reduce') });
    open(PATH);
    pass(60000);
    expect([step(), ...fields()]).toEqual(['6', ...last]);
    expect(button(/Play|Pause|Replay/)).toBeNull();
    fireEvent.click(button('Step 1: You sent'));
    pass(60000);
    expect(step()).toBe('1');
  });

  test('nothing in the picture can be used, and it loads and counts nothing', () => {
    open(PATH);
    global.fetch.mockClear();
    scrollTo(true);
    pass(35000);
    const frame = demo().querySelector('.demo-window');
    expect(frame).toHaveAttribute('aria-hidden', 'true');
    expect(frame.querySelectorAll('a, button, input, select, textarea, img, [tabindex], [aria-live]')).toHaveLength(0);
    expect(demo().querySelectorAll('a, img, [aria-live]')).toHaveLength(0);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(window.gtag).not.toHaveBeenCalled();
    expect(navigator.sendBeacon).not.toHaveBeenCalled();
  });

  test('has the labels of the Fee Checker, in its order', async () => {
    const labels = () => [...document.querySelectorAll('.field label')].map(label => label.textContent);
    const { unmount } = open(PATH);
    const inDemo = labels();
    unmount();
    jest.useRealTimers();
    open('/fee-checker');
    await screen.findByText('Enter both amounts to see the fee.');
    expect(inDemo).toEqual(labels());
    expect(inDemo).toHaveLength(6);
  });
});

test('the example works in the Fee Checker, which links to the guide', async () => {
  open('/fee-checker');
  await screen.findByText('Enter both amounts to see the fee.');
  pick('sent-currency', 'GBP');
  type('You sent', '2000');
  type('They received', '2262');
  await waitFor(() => expect(document.querySelector('.fee-main')).toHaveTextContent('Hidden fee58.00 EUR2.50%. Typical retail (≈ 50.00 GBP)'));
  type(/^Transfer fee/, '15');
  expect(document.querySelector('.fee-main')).toHaveTextContent(new RegExp(`^${RESULT}Based on one rate for [^,]+, so small fees are approximate\\.$`));
  expect(document.querySelector('.fee-card')).toHaveTextContent('Mid-market rate1.1600Rate you got1.1310Should have been2,320.00 EURArrived2,262.00 EUR');
  fireEvent.click(screen.getByRole('link', { name: post.title }));
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(post.title);
});
