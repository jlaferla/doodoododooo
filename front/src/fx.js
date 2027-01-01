// src/fx.js — currency maths, sorting and number formatting shared by every page
import currencyMapping from './currencyMapping.json';

// Codes the API returns but the tables leave out
export const EXCLUDED = ['ANG','BGN','FOK','GGP','HRK','IMP','JEP','KID','SLL','TVD','XDR','ZWL'];
export const POPULAR  = ['USD','EUR','GBP','AED','INR','JPY','ZAR','AUD','CAD','CHF'];

// Short everyday names where the full one is long; the full names stay in currencyMapping.json
const SHORT_NAMES = { USD: 'US dollar', AED: 'UAE dirham' };
export const currencyName = code => SHORT_NAMES[code] || currencyMapping[code]?.currency || code;
// For use inside a sentence: "euro" and "pound sterling", but still "Japanese yen"
export const currencyNameInline = code =>
  ['EUR', 'GBP'].includes(code) ? currencyName(code).toLowerCase() : currencyName(code);

export const minorUnits = code => currencyMapping[code]?.minorUnits ?? 2;

// ── Formatting ──────────────────────────────────────────────────────────────
const LOCALE = 'en-US'; // matches the amount fields, which use "," for thousands and "." for decimals

const fixed = (value, dp) =>
  value.toLocaleString(LOCALE, { minimumFractionDigits: dp, maximumFractionDigits: dp });

const isNumber = v => typeof v === 'number' && Number.isFinite(v);

// 4 decimals from 0.01 up, 6 below; a rate too small for 6 decimals is never shown as zero
export function formatRate(rate) {
  if (!isNumber(rate)) return '-';
  if (rate >= 0.01 || rate === 0) return fixed(rate, 4);
  return rate < 0.0000005 ? '<0.000001' : fixed(rate, 6);
}

// The same rule as a plain number for exports. Tiny rates get enough decimals to be non-zero.
export function plainRate(rate) {
  if (rate >= 0.01 || !(rate > 0)) return (rate || 0).toFixed(4);
  if (rate >= 0.000001) return rate.toFixed(6);
  return rate.toFixed(Math.min(100, 2 - Math.floor(Math.log10(rate))));
}

export const formatAmount = (value, code) => (isNumber(value) ? fixed(value, minorUnits(code)) : '-');

// An amount as the visitor typed it, without padding zeros
export const formatInputAmount = value => value.toLocaleString(LOCALE, { maximumFractionDigits: 4 });

export const formatDate = value => {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

// Other people's headlines, with the same plain hyphens as our own text. An unspaced long dash gets spaces.
export const plainDashes = text => text?.replace(/\s*\u2014\s*/g, ' - ').replace(/\u2013/g, '-').trim();

// ── Amount fields ───────────────────────────────────────────────────────────
export const MAX_DIGITS = 12;

export const withCommas = raw => {
  if (!raw) return raw;
  const [int, dec] = raw.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return dec !== undefined ? `${grouped}.${dec}` : grouped;
};

// Width of a number in the field's bold type, in em, rounded up. The CSS shrinks the text to fit from this.
export const inputWidth = text =>
  Math.ceil([...(text || '')].reduce((sum, ch) => sum + (ch === ',' || ch === '.' ? 0.32 : 0.68), 0) * 100) / 100;

export const clipDecimals = (raw, dp) => {
  if (!raw.includes('.')) return raw;
  const [int, dec] = raw.split('.');
  return dp === 0 ? int : `${int}.${dec.slice(0, dp)}`;
};

export const isAmount = (raw, dp) =>
  (dp === 0 ? /^[0-9]*$/ : new RegExp(`^[0-9]*(\\.[0-9]{0,${dp}})?$`)).test(raw)
  && raw.replace(/\D/g, '').length <= MAX_DIGITS;

// A number in a page address, as the fields let people type it: "5", "0.5", ".5" or "250."
export const isTypedNumber = (text, dp = '') =>
  new RegExp(`^(?=\\.?[0-9])[0-9]*(\\.[0-9]{0,${dp}})?$`).test(text);

// Pasted text such as "$1,234.50" → "1234.50". Returns null when there is nothing usable.
export const cleanPastedAmount = (text, dp) => {
  const [int, ...rest] = text.replace(/[^0-9.]/g, '').split('.');
  const raw = clipDecimals(rest.length ? `${int}.${rest.join('')}` : int, dp);
  return raw && isAmount(raw, dp) ? raw : null;
};

// ── Maths ───────────────────────────────────────────────────────────────────
// `rates` holds units of each currency per one unit of the API's own base
export const crossRate = (rates, from, to) => {
  if (!rates?.[from] || !rates?.[to]) return null;
  return from === to ? 1 : rates[to] / rates[from];
};

// The margin is added to the rate
export const withMargin = (value, marginPct) => value * (1 + marginPct / 100);

// What a transfer really cost against the mid-market rate. Null until both amounts are above zero.
export function checkFee({ midRate, sent, received }) {
  if (!midRate || !(sent > 0) || !(received > 0)) return null;
  const yourRate = received / sent;
  const midReceived = sent * midRate;
  const costReceived = midReceived - received;
  return {
    midRate, yourRate, midReceived, costReceived,
    costSent: costReceived / midRate,
    marginPct: (1 - yourRate / midRate) * 100, // above zero: the provider kept this much
  };
}

// Less than this shows as 0
const smallest = code => 0.5 / 10 ** minorUnits(code);

// The heading and verdict for a result. `code` is the currency received.
export function describeFee({ marginPct, costReceived }, code) {
  const pct = Math.abs(marginPct).toFixed(2);
  if (marginPct < -1e-9) { // above mid-market; anything closer is a rounding error in the sum
    const shows = costReceived < -smallest(code);
    return {
      heading: shows ? 'Better than mid-market by' : 'No hidden fee',
      verdict: pct === '0.00' ? 'Slightly in your favour' : `${pct}% in your favour`,
      amount: shows ? -costReceived : 0,
      isCost: false,
    };
  }
  const isCost = costReceived > smallest(code);
  return { heading: 'Hidden fee', verdict: `${pct}%. ${feeBand(Math.max(0, marginPct))}`, amount: isCost ? costReceived : 0, isCost };
}

// An amount as it is on screen, so that parts shown always add up to the total shown
const shown = (value, code) => Number(formatAmount(value, code).replace(/,/g, ''));

// The rate and the fees paid on top of `sent`, in the currency sent. Below zero, the visitor came out ahead.
// `from` and `to` are the currency codes. Null without a fee.
export function totalCost({ costReceived, costSent }, { sent, transferFee, from, to }) {
  if (!(transferFee > 0)) return null;
  const rateCost = Math.abs(costReceived) > smallest(to) ? shown(costSent, from) : 0; // as in describeFee
  const total = shown(rateCost + transferFee, from);
  const paid = sent + transferFee;
  return { rateCost, total, paid, pct: (total / paid) * 100 };
}

// What we call a fee of at least `min` percent
export const FEE_BANDS = [
  { min: 0, name: 'Excellent' }, { min: 1, name: 'Typical retail' }, { min: 3, name: 'Above average' }, { min: 5, name: 'Expensive' },
];
export const feeBand = pct => FEE_BANDS.filter(({ min }) => pct >= min).pop()?.name || 'Favourable';

// ── Lists ───────────────────────────────────────────────────────────────────
export const priorityFirst = (codes, priority) => [
  ...priority.filter(c => codes.includes(c)),
  ...codes.filter(c => !priority.includes(c)).sort(),
];

export function matchesCurrency(code, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const meta = currencyMapping[code] || {};
  return [code, meta.currency, SHORT_NAMES[code], meta.location, meta.numericCode, ...(meta.aliases || [])]
    .some(text => (text || '').toLowerCase().includes(q));
}

const MOST_USED = ['USD','EUR','GBP','AUD','CAD','AED','ZAR'];

// sortBy: popular | code | numericCode | currency | rate
export function sortCodes(codes, { sortBy, order, rates }) {
  if (sortBy === 'popular') return priorityFirst(codes, MOST_USED);
  const meta = (c, key) => currencyMapping[c]?.[key] || '';
  const compare = {
    code:        (a, b) => a.localeCompare(b),
    numericCode: (a, b) => (parseInt(meta(a, 'numericCode'), 10) || 0) - (parseInt(meta(b, 'numericCode'), 10) || 0),
    currency:    (a, b) => currencyName(a).localeCompare(currencyName(b)),
    rate:        (a, b) => rates[a] - rates[b],
  }[sortBy];
  const dir = order === 'desc' ? -1 : 1;
  return [...codes].sort((a, b) => dir * compare(a, b));
}

// ── Charts ──────────────────────────────────────────────────────────────────
// Frankfurter covers nearly every currency. These are the exceptions, apart from SVC, which it has but which
// the US dollar replaced.
const UNCHARTED = ['CLF','CUC','MRO','STD','SVC','VEF'];
export const CHARTED = Object.keys(currencyMapping).filter(c => !EXCLUDED.includes(c) && !UNCHARTED.includes(c));

// Older rates are in a different unit: Syria dropped two zeros from the pound in January 2026, and Venezuela six
// from the bolívar in October 2021
const HISTORY_FROM = { SYP: '2026-01-07', VES: '2021-10-08' };

const isDay = text => {
  const d = new Date(text);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
};

// Frankfurter's rows as points to draw: usable ones from `start` to `end` only, oldest first, one a day
export function historyPoints(rows, { from, to, start, end }) {
  if (!Array.isArray(rows)) throw new Error('No history in the reply');
  const good = rows.filter(r => r?.quote === to && isDay(r.date) && isNumber(r.rate) && r.rate > 0);
  if (rows.length && !good.length) throw new Error('No usable history in the reply');
  const byDay = new Map(good.map(({ date, rate }) => [date, { date, rate }]));
  // When `start` has no rate, the reply also has the last one before it
  return [...byDay.values()]
    .filter(p => p.date >= start && p.date <= end && [from, to].every(c => p.date >= (HISTORY_FROM[c] || '')))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// Frankfurter's rows for one day, all against the US dollar, as { rates, days }. A currency without a new rate that day
// comes with its last one, up to two weeks older, so `days` says which day each rate is from.
export function ratesOn(rows, date) {
  if (!Array.isArray(rows)) throw new Error('No rates in the reply');
  const good = rows
    .filter(r => r?.base === 'USD' && CHARTED.includes(r.quote) && isNumber(r.rate) && r.rate > 0
      && isDay(r.date) && r.date <= date && daysBetween(r.date, date) <= 14 && r.date >= (HISTORY_FROM[r.quote] || ''))
    .sort((a, b) => a.date.localeCompare(b.date)); // the newest one counts
  if (rows.length && !good.length) throw new Error('No usable rates in the reply');
  const pick = value => Object.fromEntries(good.map(r => [r.quote, value(r)]));
  return { rates: { ...pick(r => r.rate), USD: 1 }, days: { ...pick(r => r.date), USD: date } };
}

// Where the "Charts" link goes: the visitor's currency against the first common one that differs
export const chartLink = base => {
  const from = CHARTED.includes(base) ? base : 'USD';
  return { to: `/currency/${['USD', 'EUR'].find(c => c !== from)}`, state: { base: from } };
};

// The base on a currency page. It comes from the page the visitor was on. One we can't chart falls back to
// US dollars (or euros), unless they asked for it with the swap button.
export const pairFrom = (to, state) => {
  const { base, swapped } = state || {};
  const usable = base !== to && (CHARTED.includes(base) || (swapped && currencyMapping[base]));
  return usable ? base : to === 'USD' ? 'EUR' : 'USD';
};

const DAY = 86400000;
const daysBetween = (from, to) => (new Date(to) - new Date(from)) / DAY;

const hasEnded = (points, end) => daysBetween(points[points.length - 1].date, end) > 10;

// Charts and today's rates have different sources. True when they are too far apart to pass as the same rate,
// whichever way round the pair is.
export function sourcesDiffer(points, liveRate, end) {
  if (!liveRate || hasEnded(points, end)) return false;
  const ratio = points[points.length - 1].rate / liveRate;
  return Math.max(ratio, 1 / ratio) > 1.05;
}

// What the charted points say about the change. Some currencies have no rates at weekends and on holidays,
// so only gaps longer than that count as history that starts late or has ended.
export function describeChange({ points, from, to, start, end, ago }) {
  const first = points[0];
  const last  = points[points.length - 1];
  if (hasEnded(points, end)) return `Past rates for ${from} to ${to} end on ${formatDate(last.date)}.`;
  if (points.length < 2) return '';
  const change = (last.rate / first.rate - 1) * 100;
  const late   = daysBetween(start, first.date) > 5;
  if (Math.abs(change) < 0.05) return late ? `About the same since ${formatDate(first.date)}.` : `About the same as ${ago}.`;
  const moved = `${from} buys ${Math.abs(change).toFixed(1)}% ${change > 0 ? 'more' : 'less'} ${to}`;
  return late ? `${moved} since ${formatDate(first.date)}.` : `${moved} than ${ago}.`;
}
