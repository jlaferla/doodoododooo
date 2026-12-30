import { readFileSync } from 'fs';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { blogPosts } from './blogPosts';
import currencyMapping from './currencyMapping.json';
import { CHARTED } from './fx';
import { KEYWORDS, allPages, metaFor } from './pageMeta';

const HEAD  = readFileSync('public/index.html', 'utf8').match(/<head>([^]*)<\/head>/)[1].replace(/<script>[^]*?<\/script>/g, '');
const pages = allPages().map(page => ({ ...page, ...metaFor(page.path) }));

const shown = pages.filter(page => !page.noindex);

describe('texts', () => {
  test('every route, post and currency has a page', () => {
    const routes = [...readFileSync('src/App.js', 'utf8').matchAll(/<Route path="([^"*]+)"\s+element=\{<(\w+)/g)]
      .filter(([, , element]) => element !== 'Navigate').map(([, path]) => path);
    expect(routes).toHaveLength(10);
    const expected = routes.flatMap(path =>
      path === '/currency/:code' ? Object.keys(currencyMapping).map(code => `/currency/${code}`)
        : path === '/blog/:slug' ? blogPosts.map(post => `/blog/${post.slug}`) : [path]);
    expect(pages.map(page => page.path).sort()).toEqual(expected.sort());
    pages.forEach(page => expect(page.url).toBe(`https://fxping.co${page.path}`));
  });

  test.each(['title', 'description'])('no two pages share a %s', key => {
    expect(new Set(pages.map(page => page[key])).size).toBe(pages.length);
  });

  test('lengths, for pages that search engines show', () => {
    const pages = shown;
    // A post may keep its own title, whatever its length
    const long = pages.filter(({ title }) => title.length > 65 && !blogPosts.some(post => post.title === title));
    const odd  = pages.filter(({ title, description, path }) =>
      title.length < 45 || description.length > 155 || (description.length < 120 && !path.startsWith('/blog/')));
    expect([...long, ...odd].map(page => page.path)).toEqual([]);
  });

  test('currency pages name the pair they show', () => {
    const title = (path, state) => metaFor(path, state).title;
    expect(title('/currency/GBP')).toBe('US dollar to pound sterling (USD/GBP) rate and chart | FX Ping');
    expect(title('/currency/USD')).toBe('Euro to US dollar (EUR/USD) rate and chart | FX Ping');
    expect(title('/currency/AED')).toBe('US dollar to UAE dirham (USD/AED) rate and chart | FX Ping');
    expect(title('/currency/CLF')).toBe('US dollar to Unidad de Fomento (USD/CLF) exchange rate | FX Ping');
    expect(title('/currency/GBP', { base: 'JPY' })).toBe('Japanese yen to pound sterling (JPY/GBP) rate and chart | FX Ping');
    expect(title('/currency/GBP', { base: 'CLF' })).toBe(title('/currency/GBP'));
    expect(title('/currency/GBP', { base: 'CLF', swapped: true })).toBe('Unidad de Fomento to pound sterling (CLF/GBP) rate | FX Ping');
    ['IRR', 'XCG', 'ZWG'].forEach(code => expect(title(`/currency/${code}`)).toMatch(/rate and chart/));
    // Retired: nothing about a rate
    expect(JSON.stringify(metaFor('/currency/HRK'))).not.toMatch(/rate |chart/);
  });

  test('every pair fits, whichever currency the visitor came with', () => {
    const long = CHARTED.flatMap(to => CHARTED.map(base => metaFor(`/currency/${to}`, { base })))
      .filter(({ title, description }) => title.length > 65 || description.length > 155);
    expect(long.map(({ title }) => title)).toEqual([]);
    expect(metaFor('/currency/BAM').title).toBe('USD to BAM: Bosnia and Herzegovina convertible mark chart');
  });

  test('search engines get every currency with a chart, and CLF, which only has a rate', () => {
    const listed = pages.filter(page => page.listed && page.path.startsWith('/currency/')).map(page => page.path.slice(10));
    expect(listed.sort()).toEqual([...CHARTED, 'CLF'].sort());
  });

  test('other ways to write an address lead to one', () => {
    expect(metaFor('/currency/gbp/').url).toBe('https://fxping.co/currency/GBP');
    expect(metaFor('/Rates/').url).toBe('https://fxping.co/rates');
    expect(metaFor('/no-such-page')).toEqual(metaFor('/'));
    expect(metaFor('/blog/no-such-post')).toEqual(metaFor('/'));
    expect(metaFor('/currency/%E0%A4%A').title).toBe('Currency not found | FX Ping');
  });

  test('only the owner’s dashboard is kept out of search results', () => {
    expect(pages.filter(page => page.noindex || page.path === '/stats').map(({ path, listed, title }) => [path, listed, title]))
      .toEqual([['/stats', false, 'Site stats | FX Ping']]);
    expect(metaFor('/Stats/').noindex).toBe(true);
  });

  test('the keywords are the ones in index.html', () => {
    expect(HEAD).toContain(`<meta name="keywords" content="${KEYWORDS}" />`);
  });
});

describe('in the app', () => {
  const realHead = document.head.innerHTML;
  beforeEach(() => {
    localStorage.clear();
    document.head.innerHTML = HEAD;
    global.fetch = jest.fn(() => new Promise(() => {}));
  });
  afterEach(() => { document.head.innerHTML = realHead; });

  const get = (selector, attribute = 'content') => document.head.querySelector(selector).getAttribute(attribute);
  const expectPage = (path, state) => {
    const { title, description, url, type, keywords, jsonLd } = metaFor(path, state);
    expect({
      title: document.title, description: get('meta[name="description"]'), keywords: get('meta[name="keywords"]'),
      url: get('link[rel="canonical"]', 'href'), type: get('meta[property="og:type"]'),
      og: ['url', 'title', 'description'].map(name => get(`meta[property="og:${name}"]`)),
      twitter: ['url', 'title', 'description'].map(name => get(`meta[name="twitter:${name}"]`)),
    }).toEqual({ title, description, keywords, url, type, og: [url, title, description], twitter: [url, title, description] });
    const data = [...document.head.querySelectorAll('script[type="application/ld+json"]')].slice(1).map(s => JSON.parse(s.text));
    expect(data).toEqual(jsonLd ? [jsonLd] : []); // after the one for the whole site
  };
  const follow = name => fireEvent.click(screen.getAllByRole('link', { name })[0]);
  const back = () => act(async () => {
    const moved = new Promise(done => window.addEventListener('popstate', done, { once: true }));
    window.history.back();
    await moved;
  });

  test('the head follows the visitor, also back', async () => {
    window.history.pushState(null, '', '/');
    render(<BrowserRouter><App /></BrowserRouter>);
    expectPage('/');
    follow('Rates');
    expectPage('/rates');
    follow('Fee checker');
    expectPage('/fee-checker');
    expect(get('meta[name="keywords"]')).toMatch(/^FX Fee Checker/);
    follow('Guides');
    expectPage('/blog');
    fireEvent.click(document.querySelector('a.guide'));
    expectPage(window.location.pathname);
    expect(get('meta[property="og:type"]')).toBe('article');
    await back();
    expectPage('/blog');
    await back();
    expectPage('/fee-checker');
  });

  test('a currency page follows the pair on screen', () => {
    window.history.pushState(null, '', '/currency/GBP?utm_source=x');
    render(<BrowserRouter><App /></BrowserRouter>);
    expectPage('/currency/GBP');
    fireEvent.click(screen.getByRole('button', { name: 'Swap currencies' }));
    expectPage('/currency/USD', { base: 'GBP' });
    expect(document.title).toBe('Pound sterling to US dollar (GBP/USD) rate and chart | FX Ping');
  });

  test('the dashboard asks search engines to stay away, and only the dashboard', async () => {
    const robots = () => document.head.querySelectorAll('meta[name="robots"][content="noindex, nofollow"]').length;
    document.head.insertAdjacentHTML('beforeend', '<meta name="robots" content="noindex, nofollow">');
    window.history.pushState(null, '', '/stats');
    render(<BrowserRouter><App /></BrowserRouter>);
    await screen.findByLabelText('Password');
    expectPage('/stats');
    expect(robots()).toBe(1);
    follow('Rates');
    expectPage('/rates');
    expect(robots()).toBe(0);
  });

  test('a page that arrives with its structured data does not get it twice', () => {
    document.head.insertAdjacentHTML('beforeend', '<script type="application/ld+json" id="page-ld">{}</script>');
    window.history.pushState(null, '', '/fee-checker');
    render(<BrowserRouter><App /></BrowserRouter>);
    expectPage('/fee-checker');
  });
});
