// src/usage.js — our own visit counts, sent to our API. No cookies and no ids: only what is listed here is
// sent, already as things to count, and never amounts, margins, rates, dates or anything typed.
import currencyMapping from './currencyMapping.json';
import { load } from './storage';
import { API } from './useLoad';

export const isStats = pathname => /^\/stats\/*$/i.test(pathname); // the owner's dashboard, never counted
export const DONT_COUNT = 'fxping_dont_count'; // '1' in the owner's browsers, set on /stats

const FIRST_SEND = 10 * 1000;
const SEND_EVERY = 60 * 1000;
const IDLE_AFTER = 5 * 60 * 1000; // time only counts this long after the last sign of life
const MAX_TIME   = 30 * 60 * 1000; // for one page view
const MAX_QUEUE  = 40;

let queue = [];
let started = false;
let isVisit = false;
let seen = new Set();  // what this visit has already done
let page = null;       // { key, type } of the page on screen
let time = 0;          // time on it that hasn't been sent, in ms
let total = 0;         // all time on it
let mark = 0;          // when time was last added up
let lastInput = 0;
let visible = true;

const isCounting = () =>
  /^(www\.)?fxping\.co$/.test(window.location.hostname) && !navigator.webdriver && load(DONT_COUNT) !== '1';

const quietly = fn => (...args) => {
  try { fn(...args); } catch { /* counting must never break the page */ }
};

const STATIC = { '/': 'convert', '/rates': 'rates', '/fee-checker': 'fees', '/blog': 'guides', '/about': 'about', '/privacy': 'privacy', '/terms': 'terms' };

// '/currency/gbp' → { key: 'chart:GBP', type: 'chart' }. Null for pages that aren't counted.
export function pageOf(pathname) {
  const path = pathname.toLowerCase().replace(/(.)\/+$/, '$1');
  const [, folder, name = ''] = path.split('/');
  if (folder === 'currency') {
    const code = name.toUpperCase();
    return currencyMapping[code] ? { key: `chart:${code}`, type: 'chart' } : { key: 'notfound', type: 'notfound' };
  }
  if (folder === 'blog' && name) return { key: `post:${name}`, type: 'post' };
  return STATIC[path] ? { key: STATIC[path], type: STATIC[path] } : null;
}

function add(...event) {
  if (!isCounting()) return;
  queue.push(event);
  if (queue.length >= MAX_QUEUE) send();
}

// Adds what has passed since `mark`, up to the moment the visitor went quiet
function addTime() {
  const now = Date.now();
  if (page && visible) {
    const passed = Math.max(0, Math.min(now, lastInput + IDLE_AFTER) - mark);
    const counted = Math.min(passed, MAX_TIME - total);
    time += counted;
    total += counted;
  }
  mark = now;
}

function queueTime() {
  addTime();
  const seconds = Math.round(time / 1000);
  if (seconds > 0) {
    time -= seconds * 1000; // the rounding carries over to the next one
    add('time', page.key, seconds);
  }
}

function send() {
  const events = queue;
  queue = [];
  if (!events.length || !isCounting()) return;
  const url = `${API}/usage`;
  const body = JSON.stringify({ events });
  // Plain text needs no extra request to ask for permission. A batch that fails is not sent again.
  if (navigator.sendBeacon?.(url, body)) return;
  fetch(url, { method: 'POST', body, mode: 'no-cors', keepalive: true, credentials: 'omit' }).catch(() => {});
}

const sendAll = quietly(() => { queueTime(); send(); });

const hostOf = url => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };

const describeVisit = quietly(() => {
  add('visit', 'all');
  const width = window.innerWidth;
  add('device', width < 640 ? 'phone' : width < 1024 ? 'tablet' : 'computer');
  add('site', hostOf(document.referrer) || 'direct');
  // The address as it was on arrival, set by public/index.html
  const campaign = new URL(window.fxpingPage?.page_location || window.location.href).searchParams.get('utm_source');
  if (/^[a-z][a-z0-9_.-]{0,29}$/i.test(campaign || '')) add('campaign', campaign.toLowerCase());
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (zone) add('zone', zone);
});

function start(first) {
  started = true;
  // Coming back with the back button or in a restored tab goes on with an earlier visit, as a reload does
  const again = document.wasDiscarded || ['reload', 'back_forward'].includes(performance.getEntriesByType?.('navigation')[0]?.type);
  isVisit = !again && hostOf(document.referrer) !== 'fxping.co';
  if (isVisit) {
    describeVisit();
    add('entry', first.type);
  }
  visible = document.visibilityState !== 'hidden';
  setTimeout(sendAll, FIRST_SEND);
  setInterval(sendAll, SEND_EVERY);
  const input = quietly(() => { addTime(); lastInput = Date.now(); });
  ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart'].forEach(name =>
    window.addEventListener(name, input, { passive: true, capture: true }));
  const back = () => { visible = true; mark = lastInput = Date.now(); };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return back();
    sendAll();
    visible = false;
  });
  window.addEventListener('pagehide', sendAll);
  window.addEventListener('pageshow', event => { if (event.persisted) back(); });
}

// Counts something at most once per visit, for "3 of 10 visits did this"
function addOnce(metric, item) {
  if (!isVisit || seen.has(`${metric} ${item}`)) return;
  seen.add(`${metric} ${item}`);
  add(metric, item);
}

// Called for each page on screen. Pages that aren't counted only end the one before.
export const countPage = quietly(pathname => {
  const next = pageOf(pathname);
  if (page) queueTime();
  if (next) {
    if (!started) start(next);
    if (page) add('step', `${page.type}>${next.type}`);
    add('page', next.key);
    addOnce('visit_page', next.type);
  }
  page = next;
  time = total = 0;
  mark = lastInput = Date.now();
});

// Tools for which a visit counts as having used the site. Opening a chart is already a page view.
export const countTool = quietly((tool, isMain = true) => {
  addOnce('visit_tool', tool);
  if (isMain) addOnce('visit_tool', 'any');
});

const pair = ({ from, to }) => `${from}-${to}`;
const ACTIONS = {
  convert:       p => { add('convert', pair(p)); countTool('convert'); },
  fee_check:     p => { add('check', pair(p)); add('fee_band', p.fee_band); countTool('fee_check'); },
  export_rates:  p => { add('export', p.format); countTool('export'); },
  chart_period:  p => { add('period', p.period); countTool('period'); },
  chart_view:    p => add('chart', pair(p)),
  partner_click: p => add('partner', p.placement),
};

// The actions that Google Analytics counts too, under the same names
export const countAction = quietly((event, params) => ACTIONS[event]?.(params));
