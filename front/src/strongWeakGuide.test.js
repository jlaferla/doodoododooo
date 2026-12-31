// The strong or weak currency guide: its links, dates and numbers, and the animated picture's amounts and steps
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { getPost } from './blogPosts';
import { withMargin } from './fx';
import { allPages, metaFor } from './pageMeta';

const PATH = '/blog/what-does-strong-weak-currency-mean';
const post = getPost('what-does-strong-weak-currency-mean');
// By hand: 1,000 × 1.2, 1.1 and 1.3, and 1,000 ÷ 1.2 = 833.33, ÷ 1.1 = 909.09, ÷ 1.3 = 769.23
const STEPS = [
  'At the start, 1 pound buys 1.2000 USD. So 1,000 GBP becomes 1,200.00 USD, and 1,000 USD becomes 833.33 GBP.',
  'The pound gets weaker: it buys 1.1000 USD. Compared with the start, 1,000 GBP brings 100.00 USD less, and 1,000 USD brings 75.76 GBP more.',
  'The pound gets stronger: it buys 1.3000 USD. Compared with the start, 1,000 GBP brings 100.00 USD more, and 1,000 USD brings 64.10 GBP less.',
];
const PICTURE = [
  ['The start1 pound buys', '1.2000 USD', 12, 0, '1,200.00 USD', undefined, '833.33 GBP', undefined],
  ['Weaker pound1 pound buys', '1.1000 USD', 11, 1, '1,100.00 USD', '100.00 USD less than at the start', '909.09 GBP', '75.76 GBP more than at the start'],
  ['Stronger pound1 pound buys', '1.3000 USD', 13, 0, '1,300.00 USD', '100.00 USD more than at the start', '769.23 GBP', '64.10 GBP less than at the start'],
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
const picture = () => {
  const cards = [...document.querySelectorAll('.strength .offer')].flatMap(card =>
    [card.querySelector('.offer-amount').textContent, card.querySelector('.strength-change .is-on')?.textContent]);
  const coins = ['.is-in', '.is-lost'].map(name => texts(`.strength .coins ${name}`).length);
  return [texts('.strength-rate > span')[0], ...texts('.strength-rate b'), ...coins, ...cards];
};

test('renders, with working links and no leftover markup', () => {
  open();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('What does it mean when a currency is strong or weak?');
  const links = [...document.querySelectorAll('article a')].map(a => a.getAttribute('href'));
  const known = allPages().map(page => page.path);
  expect(links.filter(href => !href.startsWith('https://')))
    .toEqual(['/currency/USD', '/blog/what-is-fx-margin', '/blog/what-is-the-mid-market-rate', '/fee-checker']);
  expect(links).toHaveLength(6);
  links.forEach(href => expect(href.startsWith('https://') || known.includes(href)).toBe(true));
  expect(document.querySelector('article').textContent).not.toMatch(/\*|\]\(|## |\[\[/);
});

test('says when it was first published and when it changed', () => {
  open();
  expect(screen.getByText(/13 Mar 2026 \(updated 31 Dec 2026\) · 3 min read/)).toBeInTheDocument();
  expect(metaFor(PATH).jsonLd['@graph'][0]).toMatchObject({ datePublished: '2026-03-13', dateModified: '2026-12-31' });
  expect(allPages()).toContainEqual({ path: PATH, listed: true, updated: '2026-12-31' });
  expect(metaFor(PATH).description).toBe(post.excerpt); // short enough to be shown whole
});

test('the numbers in the text are right', () => {
  const said = text => expect(post.content).toContain(text);
  said(`takes ${(1000 / 1.2).toFixed(2)} GBP at 1.20. At 1.30, it takes ${(1000 / 1.3).toFixed(2)} GBP, which is ${(1000 / 1.2 - 1000 / 1.3).toFixed(2)} GBP less`);
  said(`1 USD = ${(1 / 1.2).toFixed(4)} GBP, then ${(1 / 1.3).toFixed(4)} GBP`);
  said(`You get ${withMargin(1.3, -4).toFixed(4)}, so 1,000 GBP becomes 1,248 USD instead of 1,300 USD. That is 52 USD less. A 4% margin takes 4%`);
});

test('the picture shows the right amounts at every step, and the same as text', () => {
  open();
  expect(texts('.demo details li')).toEqual(STEPS);
  ['The start', 'Weaker pound', 'Stronger pound'].forEach((name, i) => {
    fireEvent.click(button(`Step ${i + 1}: ${name}`));
    expect(picture()).toEqual(PICTURE[i]);
    expect(document.querySelector('.demo-captions .is-on')).toHaveTextContent(`${i + 1} of 3 ${STEPS[i]}`);
  });
  expect(texts('.demo-top > span')).toEqual(['Made-up rates, no fees. Each coin is 0.10 USD']);
  expect(document.querySelector('.strength')).toHaveAttribute('aria-hidden', 'true');
  expect(screen.getByRole('figure', { name: 'Animated example: a weaker and a stronger pound, for two people sending money' })).toBeInTheDocument();
});

test('plays once when it comes into view, and can be paused and replayed', () => {
  open();
  pass(60000);
  expect(step()).toBe('1');
  scrollTo();
  pass(4900);
  expect(step()).toBe('1');
  pass(200);
  expect(step()).toBe('2');
  fireEvent.click(button('Pause'));
  pass(60000);
  expect(step()).toBe('2');
  fireEvent.click(button('Play'));
  pass(60000);
  expect(step()).toBe('3');
  fireEvent.click(button('Replay'));
  expect(picture()).toEqual(PICTURE[0]);
});

test('reduced motion: the last step at once, and the buttons still work', () => {
  window.matchMedia = query => ({ matches: query.includes('reduced-motion: reduce') });
  open();
  expect(picture()).toEqual(PICTURE[2]);
  expect(button(/Play|Pause|Replay/)).toBeNull();
  fireEvent.click(button('Step 2: Weaker pound'));
  pass(60000);
  expect(picture()).toEqual(PICTURE[1]);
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
