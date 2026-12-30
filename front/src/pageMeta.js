// src/pageMeta.js — the title, description, address and structured data of every page.
// The app uses it as visitors move around (Head.js). scripts/postbuild.js uses it to write each page's
// own head and the sitemap. Titles aim for 50 to 60 characters, 65 at most, and descriptions for 120 to 155.
import { blogPosts, getPost } from './blogPosts';
import currencyMapping from './currencyMapping.json';
import { CHARTED, EXCLUDED, currencyName, currencyNameInline, pairFrom } from './fx';

export const SITE = 'https://fxping.co';
const MAX_TITLE = 65;
const MAX_DESCRIPTION = 155;
const BRAND = ' | FX Ping';

// The same as in public/index.html
export const KEYWORDS = 'currency converter, daily exchange rates, FX margin calculator, foreign exchange, travel money, forex rates';

// The first option that is short enough, or else the last
const fit = (max, options) => options.find(text => text.length <= max) || options[options.length - 1];

const shorten = text => (text.length <= MAX_DESCRIPTION ? text : `${text.slice(0, MAX_DESCRIPTION - 1).replace(/[\s,;:.-]*\s\S*$/, '')}…`);

// ── Pages with a fixed address ──────────────────────────────────────────────
const FEE_CHECKER = {
  title: 'FX Fee Checker - Hidden Exchange Rate Fee Calculator | FX Ping',
  description: 'Check the hidden fee in an exchange rate. Enter what you sent and what arrived to see the markup against the mid-market rate, today or on a past date.',
  keywords:
    'FX Fee Checker, Hidden FX Fee Calculator, Hidden Exchange Fee Calculator, Exchange Rate Fee Checker, ' +
    'Currency Transfer Fee Calculator, FX Transparency Calculator, Exchange Rate Transparency Tool, ' +
    'FX Markup Detector, Exchange Rate Markup Checker, True Rate Calculator, Real Exchange Rate Checker, ' +
    "What's My Real FX Rate, Currency Cost Calculator, FXPing Fee Checker, FXPing True Rate Tool, " +
    'FXPing Hidden Fee Calculator',
  jsonLd: {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    'name': 'FX Fee Checker',
    'alternateName': [
      'Hidden FX Fee Calculator', 'Hidden Exchange Fee Calculator',
      'Exchange Rate Fee Checker', 'Currency Transfer Fee Calculator',
      'FX Markup Detector', 'True Rate Calculator',
      'Real Exchange Rate Checker', 'Exchange Rate Transparency Tool',
      'FXPing Fee Checker', 'FXPing Hidden Fee Calculator'
    ],
    'url': 'https://fxping.co/fee-checker',
    'description': 'Calculate the hidden fee and true markup in your exchange rate. Find out your real FX rate and how much you are being charged for your currency transfer.',
    'applicationCategory': 'FinanceApplication',
    'operatingSystem': 'All',
    'offers': { '@type': 'Offer', 'price': '0', 'priceCurrency': 'USD' }
  },
};

const FIXED = {
  '/': {
    title: 'FX Ping - Free Currency Converter | Daily Exchange Rates',
    description: 'Free currency converter for 150+ currencies. See the mid-market rate, updated once a day, add a margin and compare the result across currencies.',
  },
  '/rates': {
    title: 'Exchange rates for 150+ currencies, updated daily | FX Ping',
    description: 'Compare mid-market exchange rates for 150+ currencies against the base you choose. Add a margin, sort the table, and export it to CSV or JSON.',
  },
  '/fee-checker': FEE_CHECKER,
  '/blog': {
    title: 'Exchange rates in plain English: guides and news | FX Ping',
    description: 'Short, plain-English guides to what moves exchange rates, what the mid-market rate is and where transfer fees hide, plus currency market news.',
  },
  '/about': {
    title: 'About FX Ping: where our exchange rates come from',
    description: 'FX Ping is a free currency converter and fee checker. Read what it does, where its daily and historical rates come from, and how partner links work.',
  },
  '/privacy': {
    title: 'Privacy policy: what data FX Ping uses and why',
    description: 'How FX Ping handles your data: the analytics we use, the settings your browser remembers, the outside services that run the site, and partner links.',
  },
  '/terms': {
    title: 'Terms of use: rates are for reference only | FX Ping',
    description: 'Rates on FX Ping are indicative mid-market rates for reference, not transaction rates or financial advice. Read the terms on accuracy and availability.',
  },
};

// The owner's dashboard, kept out of search results
const STATS = {
  path: '/stats', noindex: true,
  title: 'Site stats | FX Ping',
  description: 'How FX Ping is used, for the owner of the site.',
};

// ── Posts ───────────────────────────────────────────────────────────────────
// Only for posts whose own title or excerpt is too long, or too short to say enough
const POSTS = {
  'how-to-check-what-your-bank-charged-international-transfer': {
    description: 'Find the FX spread and fees your bank charged on a completed international transfer: what to look for, a worked example and what counts as a lot.',
  },
  'dollar-sixth-weekly-gain-jobs-shock-yen-160-december-2026': {
    title: 'Dollar’s sixth weekly gain, yen past 160: 7 December 2026',
  },
  'why-do-exchange-rates-change': {
    title: 'Why do exchange rates change? Supply and demand | FX Ping',
    description: 'Exchange rates move with supply and demand, like any other price. A plain-English guide to what pushes a currency up or down from day to day.',
  },
  'what-causes-big-moves-in-exchange-rates': {
    description: 'Most days, exchange rates drift. Now and then they lurch. How interest rates, inflation, elections and crises cause the biggest currency moves.',
  },
  'what-is-fx-margin': {
    description: 'Even a transfer with no fee can cost you money, through a margin in the exchange rate. What FX margin is, how to work it out and how to compare offers.',
  },
  'why-are-weekend-exchange-rates-different': {
    description: 'Currency markets close at the weekend, so Saturday’s rate can look the same as Friday’s. Why banks may add extra margin, and what it means for you.',
  },
  'what-is-a-currency-peg': {
    description: 'Some currencies are fixed to another at a set rate. How currency pegs work, why countries use them, and what happens when a peg breaks.',
  },
  'how-to-read-an-exchange-rate-table': {
    description: 'Exchange rate tables look simple but often trip people up. How to read one: the base currency, which way round the rate is, decimals and margin.',
  },
};

function postMeta(post) {
  const path = `/blog/${post.slug}`;
  const url  = SITE + path;
  const own  = POSTS[post.slug] || {};
  const description = own.description || shorten(post.excerpt);
  const crumb = (position, name, item) => ({ '@type': 'ListItem', position, name, item });
  return {
    path, description, type: 'article',
    title: own.title || fit(MAX_TITLE, [post.title + BRAND, post.title]),
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'BlogPosting', headline: post.title, description, datePublished: post.date,
          ...(post.updated && { dateModified: post.updated }), url,
          mainEntityOfPage: url, image: `${SITE}/og-image.png`, author: { '@type': 'Organization', name: 'FX Ping', url: SITE },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [crumb(1, 'FX Ping', `${SITE}/`), crumb(2, 'Guides', `${SITE}/blog`), crumb(3, post.title, url)],
        },
      ],
    },
  };
}

// ── Currency pages ──────────────────────────────────────────────────────────
// Retired codes with no rate from any of our sources
const NO_RATE = ['CUC', 'MRO', 'STD', 'SVC', 'VEF'];
const hasRate = code => !EXCLUDED.includes(code) && !NO_RATE.includes(code);

const NAMES = { CNH: 'offshore Chinese renminbi', XCG: 'Caribbean guilder' };
const inline = code => NAMES[code] || currencyNameInline(code).replace(/ \(.*\)$/, '');
const atStart = text => text[0].toUpperCase() + text.slice(1);

function currencyMeta(code, from) {
  const path = `/currency/${code}`;
  const to   = inline(code);
  if (!hasRate(code)) {
    return {
      path,
      title: fit(MAX_TITLE, [`${atStart(to)} (${code}): currency code and details${BRAND}`, `${atStart(to)} (${code}): currency code and details`]),
      description: `${atStart(to)} (${code}): its currency code, region and other details on FX Ping, with links to the currency converter and the Fee Checker.`,
    };
  }
  const names  = `${NAMES[from] ? atStart(inline(from)) : currencyName(from)} to ${to}`;
  const pair   = `${names} (${from}/${code})`;
  const titles = CHARTED.includes(code) && CHARTED.includes(from) ? ['rate and chart'] : ['exchange rate', 'rate'];
  return {
    path,
    title: fit(MAX_TITLE, [
      ...titles.map(text => `${pair} ${text}${BRAND}`),
      ...titles.map(text => `${pair} ${text}`),
      `${from} to ${code}: ${to} ${titles[0]}`,
      `${from} to ${code}: ${to} ${titles[0].split(' ').pop()}`,
    ]),
    description: titles.length === 1
      ? fit(MAX_DESCRIPTION, [
        `${pair}: the mid-market rate, updated once a day, with charts from 7 days to 1 year and the best and worst days to send.`,
        `${pair}: the mid-market rate, updated once a day, with charts from 7 days to 1 year.`,
        `${from} to ${code}: the mid-market rate, updated once a day, with charts from 7 days to 1 year and the best and worst days to send.`,
      ])
      : fit(MAX_DESCRIPTION, [
        `${pair}: see the mid-market rate, updated once a day, then convert an amount or check the fee in a quote you were given.`,
        `${pair}: see the mid-market rate, updated once a day, then convert an amount or check a fee.`,
      ]),
  };
}

// ── Any address ─────────────────────────────────────────────────────────────
// `state` is what the link to a currency page passed on: the base the visitor was using.
// Unknown addresses get the home page's details, as that is where they lead.
export function metaFor(pathname, state) {
  const path = pathname.replace(/(?!^)\/+$/, '');
  const [, section, rest] = path.match(/^\/(currency|blog)\/([^/]+)$/i) || [];
  let page;
  if (section?.toLowerCase() === 'currency') {
    const code = rest.toUpperCase();
    page = currencyMapping[code] ? currencyMeta(code, pairFrom(code, state)) : {
      path, title: 'Currency not found | FX Ping',
      description: 'FX Ping doesn’t know this currency code. Go to the rates page to find a currency by its name, its code or the country that uses it.',
    };
  } else if (section) {
    const post = getPost(rest);
    page = post && postMeta(post);
  }
  const fixed = path.toLowerCase();
  if (fixed === STATS.path) page = STATS;
  page = page || (FIXED[fixed] ? { path: fixed, ...FIXED[fixed] } : { path: '/', ...FIXED['/'] });
  return { type: 'website', keywords: KEYWORDS, ...page, url: SITE + page.path };
}

// Every address with its own page. `listed` ones go in the sitemap. `updated` is 'daily' for pages that show
// the day's rates, or the date the page last changed, where we know it.
export function allPages() {
  const newest = blogPosts.map(post => post.updated || post.date).sort().pop();
  const updated = { '/': 'daily', '/rates': 'daily', '/blog': newest };
  return [
    ...Object.keys(FIXED).map(path => ({ path, listed: true, updated: updated[path] })),
    { path: STATS.path, listed: false },
    ...blogPosts.map(post => ({ path: `/blog/${post.slug}`, listed: true, updated: post.updated || post.date })),
    ...Object.keys(currencyMapping).sort().map(code => ({ path: `/currency/${code}`, listed: hasRate(code), updated: 'daily' })),
  ];
}
