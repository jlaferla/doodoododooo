import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import {
  canCompare, change, dailyVisits, dubaiHour, formatShare, formatTime, headlines, pageTypes, ranked, sentences, sourceKind,
  sources, toCSV,
} from './statsMaths';
import * as usage from './usage';

const PASSWORD = 'dummy-stats-password';
const CURRENT = {
  visit: { all: [40, 0] }, visit_page: { fees: [30, 0], rates: [25, 0] }, visit_tool: { any: [18, 0], fee_check: [12, 0], theme: [3, 0] },
  page: { rates: [50, 4100], fees: [30, 2400], convert: [10, 1500], 'chart:GBP': [6, 1200], 'chart:JPY': [4, 800] },
  convert: { 'USD-EUR': [9, 0], other: [20, 0], 'GBP-KWD': [2, 0] }, partner: { converter: [3, 0] }, fee_band: { Expensive: [5, 0] },
  entry: { rates: [22, 0] }, step: { 'rates>chart': [7, 0] }, zone: { 'America/New_York': [4, 0] }, hour: { '09': [11, 0], 21: [4, 0] },
  site: { direct: [10, 0], 'google.com': [14, 0], 'duckduckgo.com': [6, 0], 'reddit.com': [4, 0], 'example.com': [6, 0] },
};
const FULL = { ...CURRENT, visit: { all: [38, 0] }, page: { rates: [57, 3800] }, partner: { converter: [2, 0] } };
const BEFORE = { visit: { all: [32, 0] }, visit_page: { fees: [12, 0], rates: [24, 0] }, page: { rates: [40, 3200] } };
const STATS = {
  days: 7, from: '2026-12-23', to: '2026-12-29', since: '2026-12-01', visits_by_day: { '2026-12-23': 15, '2026-12-29': 25 },
  current: CURRENT, compare: { from: '2026-12-15', full: FULL, before: BEFORE },
};
const EMPTY = { days: 30, from: '2026-11-30', to: '2026-12-29', since: null, visits_by_day: {}, current: {}, compare: { from: '2026-10-30', full: {}, before: {} } };

describe('the numbers', () => {
  test('headlines', () => {
    expect(headlines(CURRENT)).toEqual({ visits: 40, pagesPerVisit: 2.5, timePerVisit: 250, toolShare: 0.45, partner: 3, partnerPer100: 7.5 });
  });

  test('nothing is divided by zero', () => {
    expect(headlines({})).toEqual({ visits: 0, pagesPerVisit: null, timePerVisit: null, toolShare: null, partner: 0, partnerPer100: null });
    expect(headlines({ page: { rates: [5, 50] }, partner: { converter: [1, 0] } }).partnerPer100).toBe(null);
    expect([formatTime(null), formatShare(null)]).toEqual(['-', '-']);
  });

  test('pages of one kind are added up, most time first', () => {
    expect(pageTypes(CURRENT)).toEqual([
      { item: 'rates', views: 50, time: 4100 }, { item: 'fees', views: 30, time: 2400 },
      { item: 'chart', views: 10, time: 2000 }, { item: 'convert', views: 10, time: 1500 },
    ]);
  });

  test('ranked lists end with "other"', () => {
    expect(ranked(CURRENT, 'convert').map(r => r.item)).toEqual(['USD-EUR', 'GBP-KWD', 'other']);
    expect(ranked(CURRENT, 'nothing')).toEqual([]);
  });

  test.each([
    ['google.co.uk', 'search'], ['bing.com', 'search'], ['uk.search.yahoo.com', 'search'], ['search.brave.com', 'search'],
    ['com.google.android.googlequicksearchbox', 'search'], ['t.co', 'social'], ['l.facebook.com', 'social'], ['out.reddit.com', 'social'],
    ['direct', 'direct'], ['wise.com', 'other'], ['notgoogle.com', 'other'], ['pinterest.example.com', 'other'], ['at.co', 'other'],
  ])('%s is %s', (site, kind) => expect(sourceKind(site)).toBe(kind));

  test('kinds of site', () => {
    expect(sources(CURRENT)).toEqual([{ item: 'search', count: 20 }, { item: 'direct', count: 10 }, { item: 'other', count: 6 }, { item: 'social', count: 4 }]);
  });

  test('days before counting began are not zero', () => {
    const days = dailyVisits({ ...STATS, since: '2026-12-25' });
    expect(days.map(d => d.visits)).toEqual([null, null, 0, 0, 0, 0, 25]);
    expect([days[0].day, days[6].day]).toEqual(['2026-12-23', '2026-12-29']);
  });

  test('two periods are compared only when both were counted in full', () => {
    expect(canCompare({ ...STATS, since: '2026-12-15' })).toBe(true);
    expect(canCompare({ ...STATS, since: '2026-12-16' })).toBe(false);
    expect(canCompare(EMPTY)).toBe(false);
    expect([change(40, 32), change(16, 32), change(32, 32), change(5, 4), change(5, 0)]).toEqual(['+25%', '−50%', 'the same', null, null]);
  });

  test('times, shares and Dubai hours', () => {
    expect([0, 59.4, 59.6, 125, 3600, 90061].map(formatTime)).toEqual(['0s', '59s', '1m 0s', '2m 5s', '1h 0m', '25h 1m']);
    expect([0, 0.004, 0.41, 1].map(formatShare)).toEqual(['0%', '<1%', '41%', '100%']);
    expect(['00', '09', '20', '23'].map(dubaiHour)).toEqual(['04', '13', '00', '03']);
  });

  test('sentences', () => {
    expect(sentences(STATS)).toEqual([
      'Rates gets the most time: 41%.',
      '18 of 40 visits used a tool.',
      'Fee checker: 12 of the 30 visits that opened it finished a check.',
      'The largest group, 20 of 40 visits, came from search engines.',
      'A big change: visits that opened Fee checker went from 12 to 30 (without today).',
    ]);
    expect(sentences({ ...STATS, since: '2026-12-20' })).toHaveLength(4);
    expect(sentences({ ...STATS, compare: { ...STATS.compare, before: FULL } })).toHaveLength(4);
    expect(sentences({ ...STATS, current: { ...CURRENT, visit: { all: [19, 0] } } })).toEqual([]);
    expect(sentences({ ...STATS, current: { visit: { all: [20, 0] } }, compare: EMPTY.compare })).toEqual(['0 of 20 visits used a tool.']);
    expect(sentences(EMPTY)).toEqual([]);
  });

  // [page, seconds] of 100 seconds
  test.each([
    ['more than half', [['rates', 62], ['fees', 38]], 'People spend most of their time on Rates: 62%.'],
    ['less than half', [['rates', 34], ['fees', 33], ['convert', 33]], 'Rates gets the most time: 34%.'],
    ['half, rounded', [['rates', 50.4], ['fees', 49.6]], 'Rates and Fee checker get the most time, about equal at 50% each.'],
    ['just half', [['rates', 50], ['fees', 30], ['convert', 20]], 'Rates gets the most time: 50%.'],
    ['two equal', [['fees', 40], ['rates', 40], ['convert', 20]], 'Fee checker and Rates get the most time, about equal at 40% each.'],
    ['three equal', [['fees', 30], ['rates', 30], ['convert', 30], ['about', 10]], null],
    ['nearly all', [['rates', 99.8], ['fees', 0.2]], 'People spend most of their time on Rates: >99%.'],
    ['one page', [['rates', 100]], 'People spend most of their time on Rates: 100%.'],
    ['unnamed pages', [['other', 60], ['rates', 40]], null],
    ['no time', [['rates', 0], ['fees', 0]], null],
  ])('time: %s', (_, times, expected) => {
    const current = { visit: { all: [20, 0] }, page: Object.fromEntries(times.map(([page, s]) => [page, [1, s * 10]])) };
    const found = sentences({ ...EMPTY, current }).filter(text => /time/.test(text));
    expect(found).toEqual(expected ? [expected] : []);
  });

  test('no sentence claims more than the numbers show', () => {
    const with_ = extra => sentences({ ...EMPTY, current: { visit: { all: [20, 0] }, ...extra } });
    expect(with_({ site: { direct: [10, 0], 'google.com': [10, 0] } })).toEqual(['0 of 20 visits used a tool.']);
    // Counts saved on different days can cross the edge of a period
    expect(with_({ visit_tool: { any: [21, 0], fee_check: [3, 0] }, visit_page: { fees: [2, 0] } })).toEqual([]);
  });

  test('CSV', () => {
    const compare = { full: { page: { rates: [4, 50] } }, before: { page: { fees: [1, 2], rates: [3, 4] }, visit: { all: [2, 0] } } };
    expect(toCSV({ current: { page: { rates: [5, 60] } }, compare }).split('\r\n')).toEqual([
      'what,item,count,seconds,count in full days,seconds in full days,count before,seconds before',
      'page,fees,0,0,0,0,1,2', 'page,rates,5,60,4,50,3,4', 'visit,all,0,0,0,0,2,0',
    ]);
  });
});

describe('the dashboard', () => {
  let answer;
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    answer = { status: 200, body: STATS };
    global.fetch = jest.fn(() => Promise.resolve({ ok: answer.status < 400, status: answer.status, json: () => Promise.resolve(answer.body) }));
  });

  const open = async () => {
    const view = render(<MemoryRouter initialEntries={['/stats']}><App /></MemoryRouter>);
    await screen.findByRole('heading', { level: 1, name: 'Site stats' });
    return view;
  };
  const signIn = (password = PASSWORD) => {
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  };
  const dontCount = () => screen.getByLabelText('Don’t count my visits from this browser');

  test('asks for the password once, then shows the numbers', async () => {
    const { unmount } = await open();
    expect(fetch).not.toHaveBeenCalled();
    signIn();
    expect(await screen.findByText('18 of 40 visits used a tool.')).toBeInTheDocument();
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('https://fxping-d496a549fbaa.herokuapp.com/stats?days=30');
    expect(options.headers).toEqual({ Authorization: `Bearer ${PASSWORD}` });
    expect(JSON.stringify(localStorage)).not.toContain(PASSWORD);
    expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual([
      'In short', 'The main numbers', 'Visits per day', 'Where time goes', 'What people do', 'How they move', 'Where they come from']);
    const visits = screen.getByText('Visits', { selector: 'dt' }).parentElement;
    expect(visits).toHaveTextContent('Visits4038, was 32 (+19%)');
    const table = screen.getAllByRole('table').find(t => within(t).queryByText('Charts'));
    expect(within(table).getAllByRole('row')[3]).toHaveTextContent('Charts20%33m 20s103m 20s');
    expect(screen.getByRole('img', { name: /^Column chart. 40 visits from 23 Dec 2026 to 29 Dec 2026. Most in one day: 25, on 29 Dec 2026./ })).toBeInTheDocument();
    expect(screen.getByText('Most visits in one hour of the day: 11, from 09:00 UTC, 13:00 in Dubai.')).toBeInTheDocument();
    expect(screen.getByText(/The small figures leave out today: the last 7 full days, and the 7 before them./)).toBeInTheDocument();
    expect(screen.getByText('Each pair counts once per visit.')).toBeInTheDocument();
    expect(screen.getByText('USD → EUR')).toBeInTheDocument();
    expect(screen.getByText('Rates → Charts')).toBeInTheDocument();
    expect(screen.getByText('America/New York')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '90 days' }));
    await waitFor(() => expect(fetch.mock.calls[1][0]).toMatch(/days=90$/));
    await screen.findByText('18 of 40 visits used a tool.');
    unmount();
    await open(); // the same tab, later
    await screen.findByText('18 of 40 visits used a tool.');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(sessionStorage).toHaveLength(0);
  });

  test('"don’t count my visits" is on after signing in, and stays as chosen', async () => {
    const { unmount } = await open();
    expect(localStorage.getItem(usage.DONT_COUNT)).toBe(null);
    signIn();
    await screen.findByText('In short');
    expect(dontCount()).toBeChecked();
    expect(localStorage.getItem(usage.DONT_COUNT)).toBe('1');
    fireEvent.click(dontCount());
    expect(localStorage.getItem(usage.DONT_COUNT)).toBe('0');
    unmount();
    await open();
    await screen.findByText('In short');
    expect(dontCount()).not.toBeChecked();
    expect(localStorage.getItem(usage.DONT_COUNT)).toBe('0');
  });

  test('a wrong password is not kept', async () => {
    answer.status = 401;
    await open();
    signIn('not-the-password');
    expect(await screen.findByRole('alert')).toHaveTextContent('That password isn’t right.');
    expect(sessionStorage).toHaveLength(0);
    expect(localStorage.getItem(usage.DONT_COUNT)).toBe(null);
    signIn('pässword-long-enough'); // can't be sent at all
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    answer.status = 200;
    signIn();
    expect(await screen.findByText('In short')).toBeInTheDocument();
  });

  test.each([
    [503, /isn’t set up yet/], [429, /wait 15 minutes/], [500, /couldn’t load the numbers/],
  ])('status %d', async (status, text) => {
    answer.status = status;
    await open();
    signIn();
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByText('In short')).not.toBeInTheDocument();
    if (status !== 500) return;
    answer.status = 200;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('In short')).toBeInTheDocument();
  });

  test('before anything is counted, and with very little', async () => {
    answer.body = EMPTY;
    const { unmount } = await open();
    signIn();
    expect(await screen.findByText(/Nothing has been counted yet/)).toBeInTheDocument();
    unmount();
    answer.body = { ...EMPTY, since: '2026-12-28', visits_by_day: { '2026-12-29': 1 }, current: { visit: { all: [1, 0] } } };
    await open();
    expect(await screen.findByText(/too few visits in this period/)).toBeInTheDocument();
    expect(screen.getByText(/Counting began on 28 Dec 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Changes appear once 60 full days have been counted/)).toBeInTheDocument();
    expect(document.querySelector('main').textContent).not.toMatch(/NaN|Infinity|undefined|null/);
  });

  test('a period without visits has no empty charts or tables', async () => {
    answer.body = { ...STATS, visits_by_day: {}, current: {}, compare: EMPTY.compare };
    await open();
    signIn();
    expect(await screen.findAllByText('No visits in this period.')).toHaveLength(2);
    expect(screen.getByText('No pages were opened in this period.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('Show as a table')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /chart/ })).not.toBeInTheDocument();
  });

  test('is not counted by Google Analytics, and not linked', async () => {
    window.history.pushState(null, '', '/stats');
    window.fxpingPage = { page_location: 'https://fxping.co/stats', page_referrer: '' };
    const { unmount } = await open();
    expect(window['ga-disable-G-5RN2X8MD4P']).toBe(true);
    expect(document.querySelector('a[href*="stats"]')).toBe(null);
    await act(() => new Promise(done => setTimeout(done, 20)));
    expect(window.fxpingPage.page_location).toBe('https://fxping.co/stats'); // unchanged: no page view was made
    unmount();
    expect(window['ga-disable-G-5RN2X8MD4P']).toBeUndefined();
    delete window.fxpingPage;
    window.history.pushState(null, '', '/');
  });
});
