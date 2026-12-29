// src/statsMaths.js — turns the daily totals from our API into what the dashboard shows.
// `totals` is { metric: { item: [count, seconds] } }.

export const PAGE_NAMES = {
  convert: 'Convert', rates: 'Rates', fees: 'Fee checker', chart: 'Charts', guides: 'Guides list', post: 'Articles',
  about: 'About', privacy: 'Privacy', terms: 'Terms', notfound: 'Currency not found', other: 'Other',
};
export const TOOL_NAMES = {
  convert: 'Converted a currency', fee_check: 'Checked a fee', table: 'Used the rates table', sort: 'Sorted the rates', filter: 'Filtered the rates',
  export: 'Exported the rates', period: 'Changed a chart’s period', theme: 'Switched light or dark mode',
};
export const SOURCE_NAMES = { search: 'Search engines', social: 'Social sites', direct: 'Direct or unknown', other: 'Other sites' };
export const PARTNER_NAMES = { converter: 'Converter banner', fee_checker_banner: 'Fee checker banner', fee_checker_button: 'Fee checker button' };
export const PERIOD_NAMES = { '7D': '7 days', '1M': '1 month', '3M': '3 months', '6M': '6 months', '1Y': '1 year' };
export const DEVICE_NAMES = { phone: 'Phone', tablet: 'Tablet', computer: 'Computer' };

const ENOUGH_VISITS = 20; // fewer than this and a sentence would say more than the numbers do
const ENOUGH_COUNTS = 10;

export const share = (part, whole) => (whole > 0 ? part / whole : null);

export const count   = (totals, metric, item) => totals[metric]?.[item]?.[0] || 0;
export const sum     = (totals, metric) => Object.values(totals[metric] || {}).reduce((all, [n]) => all + n, 0);
export const seconds = (totals, metric) => Object.values(totals[metric] || {}).reduce((all, [, s]) => all + s, 0);

// Highest first. "other" holds what was over the daily limit, so it always comes last.
export const ranked = (totals, metric) => Object.entries(totals[metric] || {})
  .map(([item, [n]]) => ({ item, count: n }))
  .filter(row => row.count > 0)
  .sort((a, b) => (a.item === 'other') - (b.item === 'other') || b.count - a.count || a.item.localeCompare(b.item));

const typeOf = page => page.split(':')[0];

// Views and time for each kind of page, most time first
export function pageTypes(totals) {
  const types = {};
  Object.entries(totals.page || {}).forEach(([page, [views, time]]) => {
    const row = types[typeOf(page)] ||= { item: typeOf(page), views: 0, time: 0 };
    row.views += views;
    row.time += time;
  });
  return Object.values(types).sort((a, b) => b.time - a.time || b.views - a.views);
}

// The charts and articles people spend most time on
export const singlePages = totals => Object.entries(totals.page || {})
  .filter(([page]) => page.includes(':'))
  .map(([item, [views, time]]) => ({ item, views, time }))
  .sort((a, b) => b.time - a.time || b.views - a.views);

const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|ecosia|yandex|baidu|startpage|qwant|naver|kagi)\./;
const BRAVE  = /^search\.brave\.com$|^com\.google\.android\.googlequicksearchbox$/;
const SOCIAL = /(^|\.)(facebook|instagram|reddit|linkedin|twitter|pinterest|tiktok|youtube|threads|whatsapp|telegram|quora)\.(com|net|org)$|^(t\.co|x\.com|lnkd\.in|t\.me|bsky\.app|com\.linkedin\.android|com\.reddit\.frontpage)$/;
export const sourceKind = site =>
  site === 'direct' ? 'direct' : SEARCH.test(site) || BRAVE.test(site) ? 'search' : SOCIAL.test(site) ? 'social' : 'other';

export function sources(totals) {
  const kinds = {};
  ranked(totals, 'site').forEach(({ item, count: n }) => { kinds[sourceKind(item)] = (kinds[sourceKind(item)] || 0) + n; });
  return Object.entries(kinds).map(([item, n]) => ({ item, count: n })).sort((a, b) => b.count - a.count);
}

export function headlines(totals) {
  const visits  = count(totals, 'visit', 'all');
  const partner = sum(totals, 'partner');
  return {
    visits,
    pagesPerVisit: share(sum(totals, 'page'), visits),
    timePerVisit:  share(seconds(totals, 'page'), visits),
    toolShare:     share(count(totals, 'visit_tool', 'any'), visits),
    partner,
    partnerPer100: visits > 0 ? (partner / visits) * 100 : null,
  };
}

const addDays = (iso, days) => new Date(Date.parse(iso) + days * 86400000).toISOString().slice(0, 10);

// One entry per day of the period. Visits are null for days before counting began.
export const dailyVisits = ({ from, days, since, visits_by_day: byDay }) =>
  Array.from({ length: days }, (_, i) => addDays(from, i))
    .map(day => ({ day, visits: since && day >= since ? byDay[day] || 0 : null }));

// Full days are compared with as many full days before them, and only when all of those were counted
export const canCompare = ({ since, compare }) => Boolean(since) && since <= compare.from;

// '+25%', or null when there are too few to say
export function change(now, before) {
  if (!(before >= ENOUGH_VISITS) || now === null) return null;
  const pct = Math.round((now / before - 1) * 100);
  return pct > 0 ? `+${pct}%` : pct < 0 ? `−${-pct}%` : 'the same';
}

export function formatTime(value) {
  if (value === null) return '—';
  const s = Math.round(value);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600).toLocaleString('en-US')}h ${Math.floor((s % 3600) / 60)}m`;
}

export function formatShare(value) {
  if (value === null) return '—';
  if (value > 0 && value < 0.005) return '<1%';
  if (value < 1 && value >= 0.995) return '>99%';
  return `${Math.round(value * 100)}%`;
}

// '09' → '13'. Dubai has no summer time.
export const dubaiHour = hour => String((Number(hour) + 4) % 24).padStart(2, '0');

const CHANGES = [
  ['visits', totals => count(totals, 'visit', 'all')],
  ...['convert', 'rates', 'fees', 'chart', 'post'].map(type =>
    [`visits that opened ${PAGE_NAMES[type]}`, totals => count(totals, 'visit_page', type)]),
  ['partner link clicks', totals => sum(totals, 'partner')],
];

// The biggest rise or fall for its size, or null when nothing moved by half or more
function bigChange(stats) {
  if (!canCompare(stats)) return null;
  const moves = CHANGES
    .map(([name, get]) => ({ name, now: get(stats.compare.full), before: get(stats.compare.before) }))
    .filter(({ now, before }) => Math.max(now, before) >= ENOUGH_COUNTS && Math.min(now, before) > 0)
    .map(move => ({ ...move, ratio: Math.max(move.now / move.before, move.before / move.now) }))
    .sort((a, b) => b.ratio - a.ratio);
  const top = moves[0];
  if (!top || top.ratio < 1.5) return null;
  return `A big change: ${top.name} went from ${top.before} to ${top.now} (without today).`;
}

// Says "most" only for more than half, and nothing when there is no clear answer
function timeSentence(totals) {
  const allTime = seconds(totals, 'page');
  const [first, second, third] = pageTypes(totals).map(row => ({ ...row, share: share(row.time, allTime) || 0 }));
  if (!allTime || first.item === 'other') return null;
  const same = (a, b) => b !== undefined && formatShare(a.share) === formatShare(b.share);
  const name = PAGE_NAMES[first.item];
  if (!same(first, second)) {
    return Math.round(first.share * 100) > 50 ? `People spend most of their time on ${name}: ${formatShare(first.share)}.`
      : `${name} gets the most time: ${formatShare(first.share)}.`;
  }
  if (same(second, third) || second.item === 'other') return null;
  return `${name} and ${PAGE_NAMES[second.item]} get the most time, about equal at ${formatShare(first.share)} each.`;
}

// Plain sentences, or an empty list when there have been too few visits
export function sentences(stats) {
  const { current } = stats;
  const visits = count(current, 'visit', 'all');
  if (visits < ENOUGH_VISITS) return [];
  const result = [];

  const time = timeSentence(current);
  if (time) result.push(time);

  const used = count(current, 'visit_tool', 'any');
  if (used <= visits) result.push(`${used} of ${visits} visits used a tool.`);

  const opened  = count(current, 'visit_page', 'fees');
  const checked = count(current, 'visit_tool', 'fee_check');
  if (opened > 0 && checked <= opened) result.push(`Fee checker: ${checked} of the ${opened} visits that opened it finished a check.`);

  const [source, second] = sources(current);
  if (source && source.count !== second?.count) {
    const where = { search: 'came from search engines', social: 'came from social sites', direct: 'came directly, or we can’t tell from where', other: 'came from other sites' }[source.item];
    result.push(`The largest group, ${source.count} of ${visits} visits, ${where}.`);
  }

  const moved = bigChange(stats);
  if (moved) result.push(moved);
  return result;
}

export function toCSV({ current, compare }) {
  const parts = [current, compare.full, compare.before];
  const keys  = get => [...new Set(parts.flatMap(part => Object.keys(get(part) || {})))].sort();
  const lines = ['what,item,count,seconds,count in full days,seconds in full days,count before,seconds before'];
  keys(part => part).forEach(metric => keys(part => part[metric]).forEach(item =>
    lines.push([metric, item, ...parts.flatMap(part => part[metric]?.[item] || [0, 0])].join(','))));
  return lines.join('\r\n');
}
