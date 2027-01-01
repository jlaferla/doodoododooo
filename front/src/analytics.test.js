import React, { StrictMode } from 'react';
import { readFileSync } from 'fs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import App from './App';
import { PageViews, track } from './analytics';

// The real setup script from the page, run as the browser would
const HTML  = readFileSync('public/index.html', 'utf8');
const SETUP = HTML.match(/<script>((?:(?!<\/script>)[^])*'config'[^]*?)<\/script>/)[1];
const SITE    = 'https://fxping.co';
const DEFAULT = 'FX Ping - Daily Exchange Rates & Currency Converter';
const HOME    = 'FX Ping - Free Currency Converter | Daily Exchange Rates';
const FEES    = 'FX Fee Checker - Hidden Exchange Rate Fee Calculator | FX Ping';
const RATES   = 'Exchange rates for 150+ currencies, updated daily | FX Ping';
const EURO    = 'US dollar to euro (USD/EUR) rate and chart | FX Ping';
const GUIDES  = 'Exchange rates in plain English: guides and news | FX Ping';
const ABOUT   = 'About FX Ping: where our exchange rates come from';

const LIVE = { base_code: 'USD', conversion_rates: { USD: 1, EUR: 0.8, GBP: 0.75, JPY: 160, KWD: 0.3, AED: 3.6725 } };
const day  = ago => new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10);
const history = url => [day(2), day(1)].map((date, i) => ({ date, quote: new URL(url).searchParams.get('quotes'), rate: 0.7 + i / 10 }));

const realLocation = window.location;
const own = name => delete window.history[name];
const listen = window.addEventListener;
const handlers = ['onpopstate', 'onhashchange'].map(name => [name, Object.getOwnPropertyDescriptor(window, name)]);

beforeEach(() => {
  jest.useFakeTimers();
  // Whole seconds: the time sent to Google must not happen to contain an amount typed in a test
  jest.setSystemTime(Math.floor(Date.now() / 1000) * 1000);
  localStorage.clear();
  document.title = DEFAULT;
  global.fetch = jest.fn(url => Promise.resolve({
    ok: true, status: 200, json: () => Promise.resolve(url.includes('frankfurter') ? history(url) : url.includes('/rates') ? LIVE : {}),
  }));
});

afterEach(() => {
  jest.useRealTimers();
  delete window.location;
  window.location = realLocation;
  own('pushState'); own('replaceState');
  window.onpopstate = null; window.onhashchange = null;
  window.addEventListener = listen;
  handlers.forEach(([name, original]) => Object.defineProperty(window, name, original));
  delete window.gtag; delete window.dataLayer; delete window.fxpingPage;
});

const settle = async (ms = 50) => {
  for (let i = 0; i < 5; i++) await act(async () => { jest.advanceTimersByTime(ms / 5); });
};

async function visit(path, { host = 'fxping.co', referrer = '' } = {}) {
  window.history.pushState(null, '', path);
  delete window.location;
  window.location = {
    hostname: host, origin: `https://${host}`,
    get pathname() { return realLocation.pathname; },
    get search()   { return realLocation.search; },
    get hash()     { return realLocation.hash; },
    get href()     { return realLocation.href; },
  };
  Object.defineProperty(document, 'referrer', { configurable: true, value: referrer });
  new Function(SETUP)(); // eslint-disable-line no-new-func
  render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>);
  await settle();
}

const hits   = () => (window.dataLayer || []).map(args => [...args]);
const events = name => hits().filter(([type, event]) => type === 'event' && (!name || event === name)).map(([, , params]) => params);
const views  = () => events('page_view').map(v => [v.page_location, v.page_title]);
const follow = async name => { fireEvent.click(screen.getAllByRole('link', { name })[0]); await settle(); };
const type   = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pick   = (label, code) => {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: code } });
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
};

test('the page loads the tag once, after the set-up', () => {
  const tag = HTML.indexOf('src="https://www.googletagmanager.com/gtag/js?id=G-5RN2X8MD4P"');
  expect(HTML.indexOf(SETUP)).toBeGreaterThan(-1);
  expect(tag).toBeGreaterThan(HTML.indexOf(SETUP));
  expect(HTML.split('googletagmanager.com/gtag/js')).toHaveLength(2);
});

// First in this file, as a visit is counted once per load
test('our own counts follow the same pages and actions, plus sorting, filtering and the theme', async () => {
  navigator.sendBeacon = jest.fn(() => true);
  await visit('/rates?base=USD&amount=98765&margin=4.321&utm_source=news');
  type('Find a currency', 'yen');
  type('Find a currency', '');
  type('Amount', '55555');
  type('Margin, %', '7.7');
  fireEvent.click(document.getElementById('base'));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'GBP' } });
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  fireEvent.click(screen.getByRole('button', { name: 'Rate' }));
  fireEvent.click(screen.getByRole('button', { name: 'Rate' }));
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  fireEvent.change(screen.getByLabelText('Rate', { selector: 'input' }), { target: { value: '77' } });
  fireEvent.click(screen.getByRole('button', { name: /dark mode/ }));
  await follow('Convert');
  type('Amount', '66666');
  await settle(3000);
  window.dispatchEvent(new Event('pagehide'));
  const own = navigator.sendBeacon.mock.calls.flatMap(([, body]) => JSON.parse(body).events);
  delete navigator.sendBeacon;
  expect(own.filter(([metric]) => !['device', 'site', 'zone', 'time'].includes(metric))).toEqual([
    ['visit', 'all'], ['campaign', 'news'], ['entry', 'rates'], ['page', 'rates'], ['visit_page', 'rates'],
    ['visit_tool', 'table'], ['visit_tool', 'any'], ['visit_tool', 'sort'], ['visit_tool', 'filter'], ['visit_tool', 'theme'],
    ['step', 'rates>convert'], ['page', 'convert'], ['visit_page', 'convert'], ['convert', 'GBP-EUR'], ['visit_tool', 'convert'],
  ]);
  expect(JSON.stringify(own)).not.toMatch(/98765|4\.321|7\.?7|yen|55555|66666/);
  expect(events().map(params => Object.keys(params))).toHaveLength(3); // to Google: two page views and one conversion
});

describe('page views', () => {
  test('one per page, with its own title, also with back and forward', async () => {
    await visit('/');
    await follow('Rates');
    await follow('Fee checker');
    await follow('Charts');
    await follow('Guides');
    await follow('About');
    const seen = [
      [`${SITE}/`, HOME], [`${SITE}/rates`, RATES], [`${SITE}/fee-checker`, FEES],
      [`${SITE}/currency/EUR`, EURO], [`${SITE}/blog`, GUIDES], [`${SITE}/about`, ABOUT],
    ];
    expect(views()).toEqual(seen);
    expect(events('page_view').map(v => v.page_referrer)).toEqual(['', ...seen.slice(0, -1).map(([url]) => url)]);
    // What Google's tag uses for the hits it sends by itself
    expect(hits().filter(([type]) => type === 'set').pop()[1]).toEqual({ page_location: `${SITE}/about`, page_referrer: `${SITE}/blog` });

    const go = async step => {
      await act(async () => { const moved = new Promise(done => window.addEventListener('popstate', done, { once: true })); window.history.go(step); jest.advanceTimersByTime(50); await moved; });
      await settle();
    };
    await go(-3);
    await go(1);
    expect(views().slice(6)).toEqual([[`${SITE}/fee-checker`, FEES], [`${SITE}/currency/EUR`, EURO]]);
  });

  test('/currency/X to /currency/Y, articles and an unknown currency', async () => {
    await visit('/currency/GBP');
    fireEvent.click(screen.getByRole('button', { name: 'Swap currencies' }));
    await settle();
    await follow('Guides');
    fireEvent.click(document.querySelector('a.guide'));
    await settle();
    fireEvent.click(document.querySelector('a.next'));
    await settle();
    const paths = views().map(([url]) => url.replace(SITE, ''));
    expect(paths.slice(0, 3)).toEqual(['/currency/GBP', '/currency/USD', '/blog']);
    expect(paths).toHaveLength(5);
    expect(new Set(paths).size).toBe(5);
  });

  test.each([
    ['/currency/XXX', '/currency/XXX', 'Currency not found | FX Ping'],
    ['/no-such-page?amount=5', '/', HOME],
    ['/margin?utm_source=x&amount=5', '/fee-checker?utm_source=x', FEES],
    ['/blog/no-such-post', '/blog', GUIDES],
  ])('%s counts once, as the page it shows', async (path, url, title) => {
    await visit(path);
    expect(views()).toEqual([[SITE + url, title]]);
  });

  // A redirect changes the address before the new page is drawn
  test('none for an address that has already changed', async () => {
    await visit('/about');
    render(<MemoryRouter initialEntries={['/margin']}><PageViews /></MemoryRouter>);
    await settle();
    expect(views()).toEqual([[`${SITE}/about`, ABOUT]]);
  });

  test('none for typing, address changes in the query, sorting or the theme', async () => {
    await visit('/rates');
    ['1', '12', '123', '1234'].forEach(value => type('Amount', value));
    type('Margin, %', '2.5');
    type('Find a currency', 'yen');
    type('Find a currency', '');
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Code' }));
    fireEvent.click(screen.getByRole('button', { name: /dark mode/ }));
    await settle(5000);
    expect(realLocation.search).toBe('?base=USD&amount=1234&margin=2.5');
    expect(events()).toHaveLength(1);
  });
});

describe('addresses', () => {
  test('the query is left out, campaign parameters are kept for the first page', async () => {
    await visit('/rates?base=GBP&amount=98765&margin=4.321&utm_source=news&utm_medium=email&utm_campaign=a%26amount%3D1&gclid=G1&email=x&UTM=1&%E0%A4%A=1');
    const landing = `${SITE}/rates?utm_source=news&utm_medium=email&utm_campaign=a%26amount%3D1&gclid=G1`;
    expect(hits().map(([type, a, b]) => [type, b || a]).slice(1, 3)).toEqual([
      ['set', { page_location: landing, page_referrer: '' }], ['config', { send_page_view: false }],
    ]);
    expect(hits()[2][1]).toBe('G-5RN2X8MD4P');
    await follow('About');
    expect(views().map(([url]) => url)).toEqual([landing, `${SITE}/about`]);
    expect(events('page_view')[1].page_referrer).toBe(`${SITE}/rates`);
    expect(JSON.stringify(hits())).not.toMatch(/98765|4\.321|email=|base/);
  });

  test('campaign values stop at 100 characters', async () => {
    await visit(`/?utm_source=${'x'.repeat(5000)}&gclid=${'é'.repeat(101)}`);
    const query = new URL(events('page_view')[0].page_location).searchParams;
    expect([...query]).toEqual([['utm_source', 'x'.repeat(100)], ['gclid', 'é'.repeat(100)]]);
  });

  test.each([
    ['https://www.google.com/search?q=fx', 'https://www.google.com/search?q=fx'],
    ['https://fxping.co.example/?a=1', 'https://fxping.co.example/?a=1'],
    ['https://fxping.co/rates?base=USD&amount=98765', 'https://fxping.co/rates'],
    ['http://www.fxping.co/?amount=98765#x', 'http://www.fxping.co/'],
    ['https://fxping.co?amount=98765', 'https://fxping.co'],
  ])('referrer %s is sent as %s', async (referrer, expected) => {
    await visit('/about', { referrer });
    expect(events('page_view')[0].page_referrer).toBe(expected);
  });

  test("the tag's own wrapping of address changes is ignored", async () => {
    await visit('/');
    const wrapped = jest.fn();
    window.history.replaceState = wrapped;
    window.history.pushState = wrapped;
    type('Amount', '98765');
    await settle();
    await follow('See all rates and export them');
    expect(realLocation.pathname).toBe('/rates');
    expect(wrapped).not.toHaveBeenCalled();
  });
});

// Runs code as if a script from `url` had it, so that its name is in the error stack
const runFrom = (url, code) => new Function('seen', `${code}\n//# sourceURL=${url}`); // eslint-disable-line no-new-func
const LISTEN = `
  addEventListener('popstate', () => seen('listener'));
  addEventListener('hashchange', () => seen('hash'));
  window.onpopstate = () => seen('handler');
  window.onhashchange = () => seen('hash handler');
  addEventListener('scroll', () => seen('scroll'));`;

test.each([['/stats', true], ['/stats/', true], ['/Stats', true], ['/statsx', undefined], ['/rates', undefined]])(
  "Google's own switch at %s", async (path, off) => {
    await visit(path);
    if (off) await screen.findByLabelText('Password');
    expect(window['ga-disable-G-5RN2X8MD4P']).toBe(off);
    expect(HTML.indexOf('ga-disable')).toBeLessThan(HTML.indexOf("window.gtag('config'"));
    expect(events('page_view')).toHaveLength(off ? 0 : 1);
    delete window['ga-disable-G-5RN2X8MD4P'];
  });

describe('listening for back and forward', () => {
  test.each([
    ['ignored for the tag', 'https://www.googletagmanager.com/gtag/js?id=G-1', ['scroll']],
    ['kept for others', 'https://example.com/a.js', ['handler', 'hash', 'hash handler', 'listener', 'scroll']],
    ["kept when an address of ours mentions the tag's host", 'https://fxping.co/?utm_source=https://www.googletagmanager.com/', ['handler', 'hash', 'hash handler', 'listener', 'scroll']],
  ])('%s', async (_, url, expected) => {
    await visit('/');
    const seen = jest.fn();
    runFrom(url, LISTEN)(seen);
    act(() => ['popstate', 'hashchange', 'scroll'].forEach(name => window.dispatchEvent(new Event(name))));
    expect(seen.mock.calls.map(([name]) => name).sort()).toEqual(expected);
  });

  test.each([
    ['no stack', undefined, 1],
    ['Firefox, the tag', 'window.addEventListener@https://fxping.co/:9:9\nlisten@https://www.googletagmanager.com/gtag/js?id=G-1:1:2\n', 0],
    ['Safari, the tag', '@https://fxping.co/:9:9\n@https://www.googletagmanager.com/gtag/js?id=G-1:1:2', 0],
    ['Safari, the site', '@https://fxping.co/:9:9\neffect@https://fxping.co/static/js/main.js:1:2\n[native code]', 1],
  ])('other browsers: %s', async (_, stack, times) => {
    await visit('/');
    const RealError = window.Error;
    const seen = jest.fn();
    window.Error = function () { this.stack = stack; };
    window.addEventListener('popstate', seen);
    window.Error = RealError;
    act(() => { window.dispatchEvent(new Event('popstate')); });
    expect(seen).toHaveBeenCalledTimes(times);
    window.removeEventListener('popstate', seen);
  });
});

describe('events', () => {
  test('convert: after a change and a pause, once per pair', async () => {
    await visit('/?from=GBP&to=KWD&amount=500&m=2');
    await settle(10000);
    expect(events('convert')).toEqual([]);
    type('Amount', '98');
    await settle(1500);
    type('Amount', '98765');
    await settle(1500);
    expect(events('convert')).toEqual([]);
    await settle(600);
    expect(events('convert')).toEqual([{ from: 'GBP', to: 'KWD' }]);
    type('Amount', '');
    await settle(3000);
    type('Add a margin, %', '3');
    type('Amount', '77');
    await settle(3000);
    expect(events('convert')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Swap currencies' }));
    await settle(3000);
    expect(events('convert')).toEqual([{ from: 'GBP', to: 'KWD' }, { from: 'KWD', to: 'GBP' }]);
    expect(JSON.stringify(hits())).not.toMatch(/98|77|500/);
  });

  test('fee_check: once per pair and band', async () => {
    await visit('/fee-checker');
    await settle(3000);
    expect(events('fee_check')).toEqual([]);
    // 1,000 USD is 800 EUR at mid-market
    for (const amount of ['768', '769', '800', '816', '784', '700']) { type('They received', amount); await settle(3000); }
    const check = (fee_band, past_date = false) => ({ from: 'USD', to: 'EUR', fee_band, past_date, other_fees: false });
    const bands = [check('Above average'), check('Excellent'), check('Favourable'), check('Typical retail'), check('Expensive')];
    expect(events('fee_check')).toEqual(bands);
    fireEvent.click(screen.getByRole('button', { name: 'Swap currencies' }));
    type('Rate from', '2026-05-05');
    await settle(3000);
    expect(events('fee_check').slice(5)).toEqual([{ from: 'EUR', to: 'USD', fee_band: 'Favourable', past_date: true, other_fees: false }]);
    expect(JSON.stringify(events())).not.toMatch(/7\d\d|2026/);
  });

  test('fee_check: only whether there was another fee, never how much', async () => {
    navigator.sendBeacon = jest.fn(() => true);
    await visit('/fee-checker');
    // 1,000 GBP is 1,066.67 EUR at mid-market. A pair no other test here checks.
    pick('Currency sent', 'GBP');
    type(/^Transfer fee/, '43.21');
    type('They received', '1000');
    await settle(3000);
    expect(events('fee_check')).toEqual([{ from: 'GBP', to: 'EUR', fee_band: 'Expensive', past_date: false, other_fees: true }]);
    type(/^Transfer fee/, '43210'); // still the same check
    await settle(3000);
    expect(events('fee_check')).toHaveLength(1);
    window.dispatchEvent(new Event('pagehide'));
    const own = navigator.sendBeacon.mock.calls.map(([, body]) => body).join();
    delete navigator.sendBeacon;
    expect(own).toContain('["check","GBP-EUR"],["fee_band","Expensive"]');
    const urls = global.fetch.mock.calls.map(([url]) => url).join();
    // 43.21; the total is 62.50 + 43.21 = 105.71 of 1,043.21, 10.13%
    expect([own, urls, window.location.href, JSON.stringify(hits())].join()).not.toMatch(/43[.,]?21|105[.,]?71|10[.,]13|transfer-fee/);
  });

  test('partner_click, without touching the links', async () => {
    await visit('/fee-checker');
    type('They received', '768');
    const [button, banner] = document.querySelectorAll('a[href*="prf.hn"]');
    // fireEvent returns false when something has called preventDefault
    expect(fireEvent.click(button)).toBe(true);
    expect(fireEvent.click(banner)).toBe(true);
    await follow('Convert');
    type('Add a margin, %', '2');
    expect(fireEvent.click(document.querySelector('a[href*="prf.hn"]'))).toBe(true);
    expect(events('partner_click')).toEqual([
      { placement: 'fee_checker_button' }, { placement: 'fee_checker_banner' }, { placement: 'converter' },
    ]);
  });

  test('export_rates', async () => {
    URL.createObjectURL = () => 'blob:x';
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await visit('/rates?amount=98765');
    for (const name of [/CSV/, /JSON/]) {
      fireEvent.click(screen.getByRole('button', { name: 'Export' }));
      fireEvent.click(screen.getByRole('menuitem', { name }));
    }
    expect(click).toHaveBeenCalledTimes(2);
    expect(events('export_rates')).toEqual([{ format: 'csv' }, { format: 'json' }]);
    click.mockRestore();
    delete URL.createObjectURL;
  });

  test('chart_view and chart_period, after the page view', async () => {
    await visit('/currency/GBP');
    fireEvent.click(screen.getByRole('button', { name: 'Last year' }));
    fireEvent.click(screen.getByRole('button', { name: 'Last year' }));
    type('Amount to compare', '98765');
    await settle(3000);
    pick('From', 'EUR');
    await settle();
    expect(hits().filter(([type]) => type === 'event').map(([, name, { page_location, page_referrer, page_title, ...rest }]) => [name, rest])).toEqual([
      ['page_view', {}],
      ['chart_view', { from: 'USD', to: 'GBP' }],
      ['chart_period', { period: '1Y' }],
      ['chart_view', { from: 'EUR', to: 'GBP' }],
    ]);
  });
});

describe('silence', () => {
  test.each(['localhost', 'deploy-preview-7--fxping.netlify.app', 'fxping.co.example'])('nothing is sent on %s', async host => {
    await visit('/rates', { host });
    expect(window.dataLayer).toBeUndefined();
    window.gtag = jest.fn();
    await follow('About');
    track('convert', { from: 'USD', to: 'EUR' });
    expect(window.gtag).not.toHaveBeenCalled();
  });

  test('a missing or broken tag does no harm', async () => {
    await visit('/');
    delete window.gtag;
    await follow('Rates');
    window.gtag = () => { throw new Error('blocked'); };
    await follow('About');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('About FX Ping');
  });
});
