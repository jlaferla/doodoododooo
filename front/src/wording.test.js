// Two rules for anything a visitor, search engine or link preview sees. Plain hyphens only: no em or en dash. And our
// rates are updated once a day, so nothing calls them live or real-time. Comments in the code don't count.
import { readFileSync, readdirSync } from 'fs';
import path from 'path';
import { blogPosts } from './blogPosts';
import { formatAmount, formatRate, plainDashes } from './fx';
import { allPages, metaFor } from './pageMeta';
import { formatShare, formatTime } from './statsMaths';

const babel = require('@babel/core'); // comes with react-scripts

const LONG = /[\u2012-\u2015]|&[mn]dash;|&#(?:821[0-3]|x201[2-5]);/i;
const withDash = texts => texts.filter(text => LONG.test(text));
// Not about our rates: a class name, what moves markets, and what banks offer on weekdays
const NOT_OURS = /^fee-live$|reacting to information in real time|weekday transactions give you a live rate/g;
const LIVE = /\blive\b|\breal[- ]?time\b|\bup[- ]to[- ]the[- ](minute|second)\b/i;
const callsLive = texts => texts.filter(text => LIVE.test(text.replace(NOT_OURS, '')));
const files = folder => readdirSync(folder, { withFileTypes: true }).flatMap(item =>
  item.isDirectory() ? files(path.join(folder, item.name)) : path.join(folder, item.name));

// Every string, template and piece of text in a file, as it reads on the page
function textsIn(file) {
  const texts = [];
  const add = ({ node }) => { texts.push(node.value.cooked ?? node.value); };
  babel.traverse(babel.parseSync(readFileSync(file, 'utf8'), { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } }),
    { StringLiteral: add, JSXText: add, TemplateElement: add });
  return texts;
}

test('the check itself finds long dashes', () => {
  expect(withDash(['a — b', '1–2', 'a &mdash; b', '&#8211;', 'a - b', 'mid-market', '−50%'])).toHaveLength(4);
});

test('the check itself finds claims of live rates', () => {
  expect(callsLive(['Live rates', 'live\n rates', 'in real time', 'real-time', 'weekday transactions give you a live rate', 'fee-live', 'delivery']))
    .toHaveLength(4);
});

test('posts', () => {
  const texts = blogPosts.flatMap(post => Object.values(post).map(String));
  expect(withDash(texts)).toEqual([]);
  expect(callsLive(texts)).toEqual([]);
  expect(texts.join()).not.toMatch(/set up alerts/i); // the site has none
});

test('the title, description and other details of every page', () => {
  const texts = allPages().map(page => JSON.stringify(metaFor(page.path)));
  expect(withDash(texts)).toEqual([]);
  expect(callsLive(texts)).toEqual([]);
});

test('index.html and 404.html', () => {
  ['public/index.html', 'public/404.html'].forEach(file => {
    const page = new DOMParser().parseFromString(readFileSync(file, 'utf8'), 'text/html');
    const data = [...page.querySelectorAll('script[type="application/ld+json"]')].map(node => node.textContent);
    page.querySelectorAll('script:not([type="application/ld+json"]), style').forEach(node => node.remove());
    const texts = [...page.querySelectorAll('*')].flatMap(node => [...node.attributes].map(({ value }) => value));
    expect(page.title).not.toBe('');
    expect(withDash([page.documentElement.textContent, ...texts])).toEqual([]);
    expect(callsLive([page.documentElement.textContent, ...data, ...texts])).toEqual([]);
  });
});

test('all text in the app', () => {
  const code = files('src').filter(file => file.endsWith('.js') && !/\.test\.js$|setupTests/.test(file));
  expect(textsIn('src/pages/Terms.js').join(' ')).toContain('reference'); // text between tags is read too
  expect(code.length).toBeGreaterThan(20);
  expect(code.flatMap(file => withDash(textsIn(file)).map(text => `${file}: ${text}`))).toEqual([]);
  expect(code.flatMap(file => callsLive(textsIn(file)).map(text => `${file}: ${text}`))).toEqual([]);
  const others = [...files('src').filter(file => /\.(css|json)$/.test(file)), 'public/manifest.json'];
  expect(others.filter(file => LONG.test(readFileSync(file, 'utf8').replace(/\/\*[^]*?\*\//g, '')))).toEqual([]);
});

test('a missing value is a hyphen', () => {
  expect([formatRate(null), formatAmount(null, 'USD'), formatTime(null), formatShare(null)]).toEqual(['-', '-', '-', '-']);
});

test('headlines from elsewhere', () => {
  expect(plainDashes('Pound rises – as it happened')).toBe('Pound rises - as it happened');
  expect(plainDashes('The 2026–27 year—explained')).toBe('The 2026-27 year - explained');
  expect(plainDashes('Rates — and fees')).toBe('Rates - and fees');
  expect(plainDashes(undefined)).toBe(undefined);
});
