// Runs scripts/postbuild.js on a copy of index.html, as the build does
import { execFileSync } from 'child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { allPages, metaFor } from './pageMeta';

const { withHead } = require('../scripts/head');

const TEMPLATE = readFileSync('public/index.html', 'utf8');
const pages = allPages();
let dir;
const run  = () => execFileSync(process.execPath, ['scripts/postbuild.js', dir], { encoding: 'utf8', stdio: 'pipe' });
const read = file => readFileSync(path.join(dir, file), 'utf8');
const files = folder => readdirSync(folder, { withFileTypes: true }).flatMap(item =>
  item.isDirectory() ? files(path.join(folder, item.name)) : path.relative(dir, path.join(folder, item.name)));

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'postbuild-'));
  copyFileSync('public/index.html', path.join(dir, 'index.html'));
  run();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const rules = () => read('_redirects').trim().split('\n').map(line => line.split(' '));
// What Netlify serves: a file for the address, or else the first rule that matches
const serve = address => {
  if (address === '/') return 'index.html';
  const file = `${address.slice(1)}.html`;
  if (files(dir).some(name => name.toLowerCase() === file.toLowerCase())) {
    if (address !== address.toLowerCase()) throw new Error(`${address} would be redirected to small letters`);
    return file;
  }
  return rules().find(([from]) => from === address || from === '/*')[1].slice(1);
};

const unescape = text => text.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
const only = (html, pattern) => {
  const found = [...html.matchAll(pattern)];
  expect(found).toHaveLength(1);
  return unescape(found[0][1]);
};

test('every page is served with its own head, and the rest unchanged', () => {
  const body = TEMPLATE.slice(TEMPLATE.indexOf('</head>'));
  for (const { path: address } of pages) {
    const html = read(serve(address));
    const { title, description, keywords, url, type, jsonLd } = metaFor(address);
    const meta = name => only(html, new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`, 'g'));
    expect(only(html, /<title>([^<]*)<\/title>/g)).toBe(title);
    expect(only(html, /<link rel="canonical" href="([^"]*)"/g)).toBe(url);
    expect([meta('description'), meta('keywords'), meta('og:type')]).toEqual([description, keywords, type]);
    ['og', 'twitter'].forEach(kind =>
      expect(['url', 'title', 'description'].map(name => meta(`${kind}:${name}`))).toEqual([url, title, description]));
    const data = [...html.matchAll(/<script type="application\/ld\+json" id="page-ld">([^<]*)<\/script>/g)].map(match => JSON.parse(match[1]));
    expect(data).toEqual(jsonLd ? [jsonLd] : []);
    expect(html.includes('<meta name="robots" content="noindex, nofollow">')).toBe(address === '/stats');
    expect(html.slice(html.indexOf('</head>'))).toBe(body);
  }
});

test('awkward characters cannot break out of a tag', () => {
  const awkward = `</title></script> "a" & 'b' $1 $& <b>`;
  const html = withHead(TEMPLATE, { ...metaFor('/'), title: awkward, description: awkward, jsonLd: { name: awkward } });
  const escaped = `&lt;/title&gt;&lt;/script&gt; &quot;a&quot; &amp; 'b' $1 $&amp; &lt;b&gt;`;
  expect(html.split(escaped)).toHaveLength(7); // title and description, each also for the two kinds of share tags
  const page = new DOMParser().parseFromString(html, 'text/html');
  expect(page.title).toBe(awkward);
  expect(page.querySelector('meta[name="description"]').content).toBe(awkward);
  expect(JSON.parse(page.getElementById('page-ld').textContent)).toEqual({ name: awkward });
});

test('one file per page, currency addresses in both cases, and the site-wide rule last', () => {
  expect(files(dir).filter(name => name.endsWith('.html'))).toHaveLength(pages.length);
  expect(serve('/currency/GBP')).toBe('currency-pages/gbp.html');
  expect(serve('/currency/gbp')).toBe('currency-pages/gbp.html');
  expect(serve('/currency/XXX')).toBe('index.html');
  expect(serve('/no-such-page')).toBe('index.html');
  expect(existsSync(path.join(dir, 'currency'))).toBe(false);
  expect(rules().pop()).toEqual(['/*', '/index.html', '200']);
  rules().forEach(([, file]) => expect(existsSync(path.join(dir, file))).toBe(true));
});

test('the sitemap lists real pages with real dates', () => {
  const entries = [...read('sitemap.xml').matchAll(/<url><loc>https:\/\/fxping\.co([^<]*)<\/loc>(?:<lastmod>([\d-]+)<\/lastmod>)?<\/url>/g)];
  const dates = Object.fromEntries(entries.map(([, address, date]) => [address, date]));
  expect(Object.keys(dates)).toEqual(pages.filter(page => page.listed).map(page => page.path));
  Object.keys(dates).forEach(address => expect(only(read(serve(address)), /rel="canonical" href="([^"]*)"/g)).toBe(`https://fxping.co${address}`));
  expect(dates['/blog/what-is-a-currency-peg']).toBe('2027-01-02'); // updated since
  expect(dates['/blog/why-do-exchange-rates-change']).toBe('2026-03-16');
  expect(dates['/blog/what-is-fx-margin']).toBe('2026-12-30'); // updated since
  expect(dates['/rates']).toMatch(/^\d{4}-\d\d-\d\d$/);
  expect(dates['/currency/GBP']).toBe(dates['/rates']);
  expect(dates['/about']).toBeUndefined();
  expect(dates).not.toHaveProperty('/stats');
  ['HRK', 'BGN', 'VEF'].forEach(code => expect(dates).not.toHaveProperty(`/currency/${code}`));
  expect(readFileSync('public/robots.txt', 'utf8')).toContain('Sitemap: https://fxping.co/sitemap.xml');
});

test('running it again changes nothing', () => {
  const before = files(dir).map(name => [name, read(name)]);
  run();
  expect(files(dir).map(name => [name, read(name)])).toEqual(before);
});

test('it stops the build when index.html has lost a tag', () => {
  const html = read('index.html');
  writeFileSync(path.join(dir, 'index.html'), html.replace(/<link rel="canonical"[^>]*>/, ''));
  expect(run).toThrow(/canonical/);
  writeFileSync(path.join(dir, 'index.html'), html);
});
