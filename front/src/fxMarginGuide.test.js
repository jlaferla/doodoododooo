// The FX margin guide: its text and pictures give the same numbers as the Fee Checker's maths
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { blogPosts, getPost } from './blogPosts';
import { checkFee, feeBand } from './fx';
import { OFFERS, priceOffer } from './MarginVisuals';
import { allPages, metaFor } from './pageMeta';

const SLUG = 'what-is-fx-margin';
const PATH = `/blog/${SLUG}`;
const post = getPost(SLUG);
const STEPS = [
  'You have 1,000 GBP to spend, fees included. At a mid-market rate of 1.2000, that is worth 1,200.00 EUR.',
  'Offer A has no fee. Offer B takes 10 GBP, worth 12.00 EUR.',
  'Offer A’s rate is 1.1520, a 4% margin, so you lose 48.00 EUR. Offer B’s is 1.1940, a 0.5% margin, so you lose 5.94 EUR.',
  'Offer A said “no fee”, but offer B delivers 30.06 EUR more.',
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

const open    = (path = PATH) => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
const article = () => document.querySelector('article');
const texts   = (selector, root = document) => [...root.querySelectorAll(selector)].map(node => node.textContent);

test('renders, with working links, a real numbered list and no leftover markup', () => {
  open();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('What is FX margin and how does it cost you money?');
  const links = [...article().querySelectorAll('a')].map(a => a.getAttribute('href'));
  const known = allPages().map(page => page.path);
  ['/fee-checker', '/', '/blog/what-is-the-mid-market-rate', '/blog/how-to-check-what-your-bank-charged-international-transfer']
    .forEach(href => expect(links).toContain(href));
  links.forEach(href => expect(/^https:\/\/www\.(canada\.ca|accc\.gov\.au|bankofcanada\.ca)\//.test(href) || known.includes(href)).toBe(true));
  expect(article().textContent).not.toMatch(/\*|\]\(|## |\[\[/);
  expect(texts('article > ol > li')).toHaveLength(3);
  expect(texts('article > ol > li')[0]).toBe('Find the mid-market rate on our converter. It is updated once a day.');
});

test('no other post has a numbered list, so the others read as before', () => {
  expect(blogPosts.filter(({ content }) => /^\s*\d{1,2}\. /m.test(content)).map(({ slug }) => slug)).toEqual([SLUG]);
});

test('names no provider and drops the old claims', () => {
  expect(JSON.stringify(post)).not.toMatch(/\bWise\b|OFX|true cost|High-street|bureaux|long ago|many countries|in reverse/);
});

test('says when it was first published and when it changed', () => {
  open();
  expect(screen.getByText(/19 Mar 2026 \(updated 30 Dec 2026\)/)).toBeInTheDocument();
  expect(metaFor(PATH).jsonLd['@graph'][0]).toMatchObject({ datePublished: '2026-03-19', dateModified: '2026-12-30' });
  expect(allPages()).toContainEqual({ path: PATH, listed: true, updated: '2026-12-30' });
  expect(metaFor('/blog/why-do-exchange-rates-change').jsonLd['@graph'][0]).not.toHaveProperty('dateModified');
});

test('the text and the maths give the same numbers', () => {
  // A: 1,000 × 1.2 × 0.96 = 1,152. B: 990 × 1.2 = 1,188, × 0.995 = 1,182.06
  expect(OFFERS).toEqual({ midRate: 1.2, budget: 1000, from: 'GBP', to: 'EUR', a: { fee: 0, margin: 4 }, b: { fee: 10, margin: 0.5 } });
  const [a, b] = [OFFERS.a, OFFERS.b].map(priceOffer);
  expect([a.received, a.rate, a.feeCost, a.marginCost, b.received, b.rate, b.feeCost, b.marginCost].map(n => n.toFixed(4)))
    .toEqual(['1152.0000', '1.1520', '0.0000', '48.0000', '1182.0600', '1.1940', '12.0000', '5.9400']);
  expect(checkFee({ midRate: 1.2, sent: 1000, received: 1152 }).marginPct.toFixed(2)).toBe('4.00');
  expect(post.content).toContain('(1.2000 − 1.1520) ÷ 1.2000 × 100 = 4%');
  expect(((1.2 - 1.152) / 1.2 * 100).toFixed(6)).toBe('4.000000');
  expect(checkFee({ midRate: 1.2, sent: 1000, received: 1152 }).costSent.toFixed(2)).toBe('40.00');
  expect(post.content).toContain('you lose 40 GBP of every 1,000 GBP');
  expect(post.content).toContain('A 2% margin is 20 GBP on 1,000 GBP, but 1,000 GBP on 50,000 GBP.');
});

describe('two offers', () => {
  const demo    = () => document.querySelector('.demo');
  const step    = () => demo().querySelector('[aria-current="step"]').textContent;
  const button  = name => within(demo()).queryByRole('button', { name });
  const amounts = () => texts('.offer-amount');
  const coins   = () => [...document.querySelectorAll('.coins.is-on')].map(row => row.children.length);
  const pass    = ms => act(() => { jest.advanceTimersByTime(ms); });

  test('plays once when it comes into view, and stops on what arrives', () => {
    jest.useFakeTimers();
    open();
    pass(5000);
    expect([step(), amounts(), coins()]).toEqual(['1', ['1,200.00 EUR', '1,200.00 EUR'], []]);
    scrollTo();
    pass(6000);
    expect([step(), amounts(), coins()]).toEqual(['2', ['1,200.00 EUR', '1,188.00 EUR'], [0, 2]]);
    pass(5500);
    expect([step(), amounts(), coins()]).toEqual(['3', ['1,152.00 EUR', '1,182.06 EUR'], [0, 8, 2, 1]]);
    expect(document.querySelector('.is-best')).toBeNull();
    pass(60000);
    expect([step(), texts('.offer-label'), texts('.is-best strong')]).toEqual(['4', ['Arrives', 'Arrives: 30.06 EUR more'], ['Offer B']]);
    fireEvent.click(button('Replay'));
    expect(step()).toBe('1');
    fireEvent.click(button('Pause'));
    pass(60000);
    expect(step()).toBe('1');
    fireEvent.click(button('Step 3: The margin'));
    pass(60000);
    expect(step()).toBe('3');
  });

  test('every step is there as text', () => {
    open();
    expect(texts('.demo details li')).toEqual(STEPS);
    expect(demo().querySelector('.offers')).toHaveAttribute('aria-hidden', 'true');
  });

  test('reduced motion: the result at once and nothing plays', () => {
    window.matchMedia = query => ({ matches: query.includes('reduced-motion: reduce') });
    jest.useFakeTimers();
    open();
    pass(60000);
    expect([step(), amounts()]).toEqual(['4', ['1,152.00 EUR', '1,182.06 EUR']]);
    expect(button(/Play|Pause|Replay/)).toBeNull();
  });
});

test('the slider shows the money lost and the Fee Checker\'s band', () => {
  open();
  const slider = screen.getByRole('slider', { name: /^Margin on 1,000 GBP/ });
  const set = value => fireEvent.change(slider, { target: { value } });
  const shown = () => [...texts('.slider-lost'), ...texts('.bands .is-on strong')];
  expect(slider).toHaveValue('2.5');
  [['0', '0.00'], ['0.9', '9.00'], ['1', '10.00'], ['2.9', '29.00'], ['3', '30.00'], ['4.9', '49.00'], ['5', '50.00'], ['10', '100.00']].forEach(([value, lost]) => {
    set(value);
    expect(shown()).toEqual([`${lost} GBP`, feeBand(Number(value))]);
    expect(slider).toHaveAttribute('aria-valuetext', `${Number(value).toFixed(1)}%. You lose ${lost} GBP. ${feeBand(Number(value))}`);
  });
  expect(texts('.bands li')).toEqual(['ExcellentUnder 1%', 'Typical retail1% to just under 3%', 'Above average3% to just under 5%', 'Expensive5% or more']);
});

test('the pictures load and count nothing', () => {
  jest.useFakeTimers();
  open();
  global.fetch.mockClear();
  window.gtag.mockClear();
  scrollTo();
  act(() => { jest.advanceTimersByTime(30000); });
  fireEvent.change(screen.getByRole('slider'), { target: { value: '7' } });
  expect(document.querySelectorAll('article img, article [aria-live], article a[href*="prf.hn"]')).toHaveLength(0);
  [global.fetch, window.gtag, navigator.sendBeacon].forEach(call => expect(call).not.toHaveBeenCalled());
});
