// The mid-market rate guide: its links, dates and wording, and the animated picture's numbers and steps
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { getPost } from './blogPosts';
import { checkFee } from './fx';
import { MID, PRICES } from './MidpointDemo';
import { allPages, metaFor } from './pageMeta';

const PATH = '/blog/what-is-the-mid-market-rate';
const post = getPost('what-is-the-mid-market-rate');
const STEPS = [
  'Big banks buy pounds at one price, 1.1900 here, and sell them at a higher one, 1.2100.',
  'The mid-market rate is halfway between: 1.2000.',
  'Your bank gives you a rate of its own, further down. Here it is 1.1700.',
  'For 1,000 GBP you get 1,170.00 EUR, not 1,200.00 EUR. The gap is the margin: 30.00 EUR.',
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
const left   = name => parseFloat(document.querySelector(`.price.${name}`).style.left);

test('renders, with working links and no leftover markup', () => {
  open();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('What is the mid-market rate - and why don\'t you get it?');
  const links = [...document.querySelectorAll('article a')].map(a => a.getAttribute('href'));
  const known = allPages().map(page => page.path);
  ['/fee-checker', '/blog/what-is-fx-margin', '/blog/how-to-check-what-your-bank-charged-international-transfer']
    .forEach(href => expect(links).toContain(href));
  expect(links).toHaveLength(9);
  links.forEach(href => expect(href.startsWith('https://') || known.includes(href)).toBe(true));
  expect(document.querySelector('article').textContent).not.toMatch(/\*|\]\(|## |\[\[/);
});

test('drops the old claims', () => {
  expect(JSON.stringify(post)).not.toMatch(/\bWise\b|true cost|high-street|3-5%|unbiased|fairest|Reuters|Bloomberg|margin calculator/i);
});

test('says when it was first published and when it changed', () => {
  open();
  expect(screen.getByText(/18 Mar 2026 \(updated 30 Dec 2026\)/)).toBeInTheDocument();
  expect(metaFor(PATH).jsonLd['@graph'][0]).toMatchObject({ datePublished: '2026-03-18', dateModified: '2026-12-30' });
  expect(allPages()).toContainEqual({ path: PATH, listed: true, updated: '2026-12-30' });
  expect(metaFor(PATH).description).toBe(post.excerpt); // short enough to be shown whole
});

test('the picture and the maths give the same numbers', () => {
  // (1.19 + 1.21) / 2 = 1.20; 1,000 × (1.20 − 1.17) = 30, which is 2.5%
  expect(PRICES).toEqual({ buy: 1.19, sell: 1.21, yours: 1.17, sent: 1000, from: 'GBP', to: 'EUR' });
  expect(MID.toFixed(6)).toBe('1.200000');
  const { costReceived, marginPct } = checkFee({ midRate: MID, sent: 1000, received: 1170 });
  expect([costReceived, marginPct].map(n => n.toFixed(4))).toEqual(['30.0000', '2.5000']);
  open();
  expect(texts('.demo details li')).toEqual(STEPS);
  expect(texts('.price')).toEqual(['Banks buy1.1900', 'Banks sell1.2100', 'Mid-market1.2000', 'Your rate1.1700']);
  expect(texts('.midpoint-gap')).toEqual(['30.00 EUR less']);
  const [low, high] = [...document.querySelectorAll('.price.is-below')].map(node => parseFloat(node.style.left));
  expect(left('is-mid')).toBeCloseTo((low + high) / 2, 6);
  expect(document.querySelector('.midpoint')).toHaveAttribute('aria-hidden', 'true');
});

test('plays once when it comes into view, in under 18 seconds, and can be paused', () => {
  open();
  pass(5000);
  expect(step()).toBe('1');
  scrollTo();
  pass(4500);
  expect(step()).toBe('2');
  expect(left('is-yours')).toBe(left('is-mid'));
  pass(3500);
  expect(step()).toBe('3');
  expect(left('is-yours')).toBeLessThan(left('is-mid'));
  fireEvent.click(button('Pause'));
  pass(60000);
  expect(step()).toBe('3');
  fireEvent.click(button('Play'));
  pass(5500);
  expect(step()).toBe('4');
  expect(button('Replay')).toBeInTheDocument();
  fireEvent.click(button('Step 2: The middle'));
  pass(60000);
  expect(step()).toBe('2');
});

test('reduced motion: the result at once and nothing plays', () => {
  window.matchMedia = query => ({ matches: query.includes('reduced-motion: reduce') });
  open();
  pass(60000);
  expect(step()).toBe('4');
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
