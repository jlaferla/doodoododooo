// Our own visit counts: what is sent, and when
const realLocation = window.location;
const MINUTE = 60 * 1000;
let beacon, usage, visibility, listeners;

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  beacon = jest.fn(() => true);
  visibility = 'visible';
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: beacon });
  Object.defineProperty(navigator, 'webdriver', { configurable: true, value: false });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  listeners = [];
  [window, document].forEach(target => {
    const listen = target.addEventListener;
    jest.spyOn(target, 'addEventListener').mockImplementation((...args) => { listeners.push([target, args]); listen.apply(target, args); });
  });
  visitFrom({});
});

afterEach(() => {
  jest.restoreAllMocks();
  listeners.forEach(([target, args]) => target.removeEventListener(...args));
  jest.useRealTimers();
  delete window.location;
  window.location = realLocation;
  delete window.fxpingPage;
  delete performance.getEntriesByType;
  delete global.fetch;
});

// A fresh load of the site
function visitFrom({ host = 'fxping.co', referrer = '', type = 'navigate', landing = '/', width = 1280, discarded }) {
  delete window.location;
  window.location = { hostname: host, href: `https://${host}${landing}` };
  window.fxpingPage = { page_location: `https://${host}${landing}`, page_referrer: referrer };
  window.innerWidth = width;
  Object.defineProperty(document, 'wasDiscarded', { configurable: true, value: discarded });
  Object.defineProperty(document, 'referrer', { configurable: true, value: referrer });
  performance.getEntriesByType = () => [{ type }];
  jest.resetModules();
  usage = require('./usage');
}

const setVisible = value => { visibility = value ? 'visible' : 'hidden'; document.dispatchEvent(new Event('visibilitychange')); };
const leave = () => { setVisible(false); window.dispatchEvent(new Event('pagehide')); };
const wait  = ms => jest.advanceTimersByTime(ms);
const touch = () => window.dispatchEvent(new Event('pointerdown'));
const sent  = () => beacon.mock.calls.flatMap(([, body]) => JSON.parse(body).events);
const only  = metric => sent().filter(([name]) => name === metric).map(([, ...rest]) => rest);
const timeOn = page => only('time').filter(([key]) => key === page).reduce((all, [, s]) => all + s, 0);

test('a visit: where from, device, time zone, first page', () => {
  visitFrom({ referrer: 'https://www.Google.com/search?q=1000+usd', landing: '/rates?utm_source=News_Dec&gclid=1', width: 390 });
  usage.countPage('/rates');
  leave();
  expect(beacon.mock.calls[0][0]).toBe('https://fxping-d496a549fbaa.herokuapp.com/usage');
  expect(typeof beacon.mock.calls[0][1]).toBe('string'); // plain text, so the browser asks no permission first
  expect(sent()).toEqual([
    ['visit', 'all'], ['device', 'phone'], ['site', 'google.com'], ['campaign', 'news_dec'],
    ['zone', Intl.DateTimeFormat().resolvedOptions().timeZone], ['entry', 'rates'], ['page', 'rates'], ['visit_page', 'rates'],
  ]);
});

test.each([[639, 'phone'], [640, 'tablet'], [1023, 'tablet'], [1024, 'computer']])('%d px wide is a %s', (width, device) => {
  visitFrom({ width });
  usage.countPage('/');
  leave();
  expect(only('device')).toEqual([[device]]);
});

test.each(['a b', '1000', '%3Cb%3E', 'x'.repeat(31), ''])('utm_source %s is left out', value => {
  visitFrom({ landing: `/?utm_source=${value}` });
  usage.countPage('/');
  leave();
  expect(only('campaign')).toEqual([]);
  expect(only('visit')).toHaveLength(1);
});

test.each([
  ['a reload', { type: 'reload', referrer: 'https://google.com/' }],
  ['the back button, or a restored tab,', { type: 'back_forward', referrer: 'https://google.com/' }],
  ['a tab the browser had put away', { discarded: true, referrer: 'https://google.com/' }],
  ['a new tab from our own site', { referrer: 'https://www.fxping.co/rates' }],
])('%s is not a visit, but its pages count', (_, load) => {
  visitFrom(load);
  usage.countPage('/rates');
  usage.countAction('convert', { from: 'USD', to: 'EUR' });
  leave();
  expect(sent()).toEqual([['page', 'rates'], ['convert', 'USD-EUR']]);
});

test('pages, steps between them, and each kind of page once per visit', () => {
  ['/', '/Currency/gbp', '/currency/JPY', '/blog', '/blog/what-is-fx-margin', '/stats', '/about/', '/currency/1000', '/']
    .forEach(path => usage.countPage(path));
  leave();
  expect(only('page').flat()).toEqual(['convert', 'chart:GBP', 'chart:JPY', 'guides', 'post:what-is-fx-margin', 'about', 'notfound', 'convert']);
  expect(only('step').flat()).toEqual(['convert>chart', 'chart>chart', 'chart>guides', 'guides>post', 'about>notfound', 'notfound>convert']);
  expect(only('visit_page').flat()).toEqual(['convert', 'chart', 'guides', 'post', 'about', 'notfound']);
  expect(only('entry')).toEqual([['convert']]);
});

describe('time on a page', () => {
  test('follows the page, and is never sent twice', () => {
    usage.countPage('/');
    wait(25 * 1000);
    usage.countPage('/rates');
    wait(95 * 1000);
    leave();
    window.dispatchEvent(new Event('pagehide'));
    expect(timeOn('convert')).toBe(25);
    expect(timeOn('rates')).toBe(95);
    expect(only('time').length).toBeGreaterThan(2); // sent in parts
  });

  test('stops while the tab is hidden', () => {
    usage.countPage('/');
    wait(10 * 1000);
    setVisible(false);
    wait(20 * MINUTE);
    setVisible(true);
    wait(5 * 1000);
    leave();
    expect(timeOn('convert')).toBe(15);
  });

  test('a tab opened in the background counts from when it is seen', () => {
    visibility = 'hidden';
    usage.countPage('/');
    wait(MINUTE);
    setVisible(true);
    wait(7 * 1000);
    leave();
    expect(timeOn('convert')).toBe(7);
  });

  test('stops 5 minutes after the last input, and goes on with the next', () => {
    usage.countPage('/');
    wait(2 * MINUTE);
    touch();
    wait(60 * MINUTE);
    expect(timeOn('convert')).toBe(7 * 60);
    touch();
    wait(30 * 1000);
    leave();
    expect(timeOn('convert')).toBe(7 * 60 + 30);
  });

  test('stops at 30 minutes for one view', () => {
    usage.countPage('/');
    for (let i = 0; i < 50; i++) { touch(); wait(MINUTE); }
    usage.countPage('/rates');
    wait(MINUTE);
    leave();
    expect(timeOn('convert')).toBe(30 * 60);
    expect(timeOn('rates')).toBe(60);
  });

  test('short stays are not lost to rounding', () => {
    usage.countPage('/');
    for (let i = 0; i < 100; i++) { wait(400); setVisible(false); setVisible(true); }
    leave();
    expect(timeOn('convert')).toBe(40);
  });
});

test('actions, with only their own details', () => {
  usage.countPage('/fee-checker');
  usage.countAction('fee_check', { from: 'USD', to: 'EUR', fee_band: 'Typical retail', past_date: true, amount: 98765 });
  usage.countAction('convert', { from: 'GBP', to: 'KWD' });
  usage.countAction('convert', { from: 'GBP', to: 'JPY' });
  usage.countAction('export_rates', { format: 'csv' });
  usage.countAction('chart_view', { from: 'USD', to: 'GBP' });
  usage.countAction('chart_period', { period: '1Y' });
  usage.countAction('partner_click', { placement: 'converter' });
  usage.countAction('page_view', { page_location: 'https://fxping.co/?amount=98765' });
  usage.countTool('theme', false);
  leave();
  const tools = only('visit_tool').flat();
  expect(tools).toEqual(['fee_check', 'any', 'convert', 'export', 'period', 'theme']);
  expect(sent().filter(([name]) => !['visit', 'device', 'site', 'zone', 'entry', 'page', 'visit_page', 'visit_tool'].includes(name))).toEqual([
    ['check', 'USD-EUR'], ['fee_band', 'Typical retail'], ['convert', 'GBP-KWD'], ['convert', 'GBP-JPY'], ['export', 'csv'],
    ['chart', 'USD-GBP'], ['period', '1Y'], ['partner', 'converter'],
  ]);
  expect(JSON.stringify(sent())).not.toMatch(/98765|past|https/);
});

test('changing the theme or opening a chart is not using a tool', () => {
  usage.countPage('/currency/GBP');
  usage.countAction('chart_view', { from: 'USD', to: 'GBP' });
  usage.countTool('theme', false);
  leave();
  expect(only('visit_tool')).toEqual([['theme']]);
});

describe('sending', () => {
  test('soon after arriving, then once a minute, and nothing when there is nothing', () => {
    usage.countPage('/');
    expect(beacon).not.toHaveBeenCalled();
    wait(10 * 1000);
    expect(beacon).toHaveBeenCalledTimes(1);
    wait(5 * MINUTE);
    const calls = beacon.mock.calls.length;
    expect(calls).toBeLessThanOrEqual(7);
    wait(60 * MINUTE); // nobody there
    expect(beacon).toHaveBeenCalledTimes(calls);
  });

  test('a long list is sent in parts the server accepts', () => {
    usage.countPage('/');
    for (let i = 0; i < 200; i++) usage.countAction('chart_view', { from: 'USD', to: 'GBP' });
    leave();
    expect(only('chart')).toHaveLength(200);
    beacon.mock.calls.forEach(([, body]) => {
      expect(JSON.parse(body).events.length).toBeLessThanOrEqual(60);
      expect(body.length).toBeLessThan(8192);
    });
  });

  test('without sendBeacon it uses fetch, once, and hides failures', async () => {
    beacon.mockReturnValue(false);
    global.fetch = jest.fn(() => Promise.reject(new Error('offline')));
    usage.countPage('/');
    leave();
    await Promise.resolve();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch.mock.calls[0][1]).toMatchObject({ method: 'POST', keepalive: true, credentials: 'omit', mode: 'no-cors' });
    wait(10 * 1000); // time went on hidden: nothing new to send
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test('a browser that refuses everything does no harm', () => {
    beacon.mockImplementation(() => { throw new Error('blocked'); });
    performance.getEntriesByType = () => { throw new Error('blocked'); };
    expect(() => { usage.countPage('/'); usage.countAction('convert', { from: 'USD', to: 'EUR' }); usage.countAction('convert'); leave(); }).not.toThrow();
  });
});

describe('silence', () => {
  const everything = () => {
    usage.countPage('/');
    usage.countAction('convert', { from: 'USD', to: 'EUR' });
    wait(2 * MINUTE);
    leave();
  };

  test.each(['localhost', 'deploy-preview-9--fxping.netlify.app', 'fxping.co.example'])('on %s', host => {
    visitFrom({ host });
    everything();
    expect(beacon).not.toHaveBeenCalled();
  });

  test('for automated browsers', () => {
    Object.defineProperty(navigator, 'webdriver', { configurable: true, value: true });
    everything();
    expect(beacon).not.toHaveBeenCalled();
  });

  test('for the owner, from the moment the choice is made', () => {
    localStorage.setItem(usage.DONT_COUNT, '1');
    everything();
    expect(beacon).not.toHaveBeenCalled();
    localStorage.clear();
    visitFrom({});
    usage.countPage('/');
    localStorage.setItem(usage.DONT_COUNT, '1');
    leave();
    expect(beacon).not.toHaveBeenCalled();
  });

  test.each(['/stats', '/stats/', '/Stats'])('on the dashboard, at %s', path => {
    visitFrom({ landing: path });
    expect(usage.isStats(path)).toBe(true);
    usage.countPage(path);
    wait(5 * MINUTE);
    leave();
    expect(beacon).not.toHaveBeenCalled();
  });
});
