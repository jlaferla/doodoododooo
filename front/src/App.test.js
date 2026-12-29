import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { formatDate } from './fx';

// Units of each currency per 1 USD
const RATES = { USD: 1, EUR: 0.8, GBP: 0.75, JPY: 160, KWD: 0.3, VND: 25400, AED: 3.6725, CLF: 0.02, INR: 90 };
const LIVE  = { base_code: 'USD', time_last_update_utc: 'Tue, 29 Dec 2026 00:00:01 +0000', conversion_rates: RATES };
// Four days of USD → GBP: average (0.70 + 0.80 + 0.72 + 0.77) / 4 = 0.7475; change 0.77 / 0.70 = +10%
const day = ago => new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10);
const HISTORY = { rates: { [day(90)]: { GBP: 0.70 }, [day(60)]: { GBP: 0.80 }, [day(30)]: { GBP: 0.72 }, [day(1)]: { GBP: 0.77 } } };

const reply = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const badJSON = status => Promise.resolve({ ok: status < 400, status, json: () => Promise.reject(new SyntaxError('Unexpected token <')) });

let answers;
beforeEach(() => {
  localStorage.clear();
  answers = { rates: () => reply(LIVE), historical: () => reply(LIVE), chart: () => reply(HISTORY), news: () => reply({}, 404) };
  global.fetch = jest.fn(url =>
    url.includes('/rates/historical') ? answers.historical(url)
      : url.includes('/rates') ? answers.rates(url)
        : url.includes('frankfurter') ? answers.chart(url) : answers.news(url));
});

const open = path => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
const heading = () => screen.getByRole('heading', { level: 1 }).textContent;
const big = () => document.querySelector('p.big').textContent;
const type = (label, text) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });

describe('converter', () => {
  test('starts with 1,000 and no margin', async () => {
    open('/');
    expect(heading()).toBe('Currency converter');
    expect(big()).toBe('Loading rates…');
    // 1,000 × 0.8
    await waitFor(() => expect(big()).toBe('1,000 USD is 800.00 EUR'));
    expect(screen.queryByText(/margin:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Partner link/)).not.toBeInTheDocument();
    // 1,000 × 160, no decimals
    expect(within(screen.getByText('Japanese yen').closest('tr')).getByText('160,000')).toBeInTheDocument();
  });

  test('reads the link, adds the margin and shows the partner banner', async () => {
    open('/?from=EUR&to=KWD&amount=200&m=2');
    // 200 × 0.3 / 0.8 = 75; + 2% = 76.5; rate 0.375 → 0.3825
    await waitFor(() => expect(big()).toBe('200 EUR is 75.000 KWD'));
    expect(document.querySelector('.band-note')).toHaveTextContent(
      '1 EUR = 0.3750 KWD at the mid-market rate. With a 2% margin: 76.500 KWD (1 EUR = 0.3825 KWD).');
    expect(screen.getByAltText('Wise - mid-market exchange rate and fair fees').closest('a')).toHaveAttribute('href',
      'https://wise.prf.hn/click/camref:1011l5EJVV/creativeref:1101l102638/pubref:homepage-converter');
    expect(screen.getByText('Partner link. We may earn a commission.')).toBeInTheDocument();
  });

  test('a tiny rate is not shown as zero', async () => {
    open('/?from=VND&to=USD&amount=1000000');
    // 1,000,000 / 25,400 = 39.37
    await waitFor(() => expect(big()).toBe('1,000,000 VND is 39.37 USD'));
    expect(screen.getByText(/1 VND = 0\.000039 USD/)).toBeInTheDocument();
  });

  test('swap, amount limits and margin limits', async () => {
    open('/');
    await waitFor(() => expect(big()).toMatch(/800/));
    userEvent.click(screen.getByRole('button', { name: 'Swap currencies' }));
    // 1,000 / 0.8
    expect(big()).toBe('1,000 EUR is 1,250.00 USD');
    type('Amount', '1234567890123');
    expect(screen.getByLabelText('Amount')).toHaveValue('1,000');
    type('Amount', '');
    expect(big()).toBe('Enter an amount');
    type('Add a margin, %', '101');
    expect(screen.getByLabelText('Add a margin, %')).toHaveValue('');
  });
});

describe('currency picker by keyboard', () => {
  test('filter, choose, and get focus back', async () => {
    open('/');
    await waitFor(() => expect(big()).toMatch(/800/));
    const button = screen.getByLabelText('To', { selector: 'button' });
    userEvent.click(button);
    const input = screen.getByRole('combobox', { name: 'Search currencies' });
    expect(input).toHaveFocus();
    userEvent.type(input, 'yen');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(big()).toBe('1,000 USD is 160,000 JPY');
    expect(button).toHaveFocus();
  });

  test('arrows move, Escape closes without choosing', async () => {
    open('/');
    await waitFor(() => expect(big()).toMatch(/800/));
    const button = screen.getByLabelText('To', { selector: 'button' });
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    const input = screen.getByRole('combobox', { name: 'Search currencies' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    // USD, EUR (current), GBP
    expect(input.getAttribute('aria-activedescendant')).toMatch(/GBP$/);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(big()).toBe('1,000 USD is 800.00 EUR');
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    const again = screen.getByRole('combobox', { name: 'Search currencies' });
    fireEvent.keyDown(again, { key: 'ArrowDown' });
    fireEvent.keyDown(again, { key: 'Enter' });
    expect(big()).toBe('1,000 USD is 750.00 GBP');
  });
});

describe('rates', () => {
  const codes = () => screen.getAllByRole('rowheader').map(th => th.textContent);

  test('figures and search', async () => {
    open('/rates?base=USD&amount=200&margin=5');
    expect(heading()).toBe('Exchange rates');
    expect(screen.getAllByText('Loading rates…').length).toBeGreaterThan(0);
    await waitFor(() => expect(codes()).toEqual(['USD', 'EUR', 'GBP', 'AED', 'CLF', 'INR', 'JPY', 'KWD', 'VND']));
    expect(big()).toBe('200 USD in every currency');
    // 200 × 0.3 = 60; + 5% = 63
    const kwd = screen.getByText('Kuwaiti dinar').closest('tr');
    expect(within(kwd).getByText('60.000')).toBeInTheDocument();
    expect(within(kwd).getByText('63.000')).toBeInTheDocument();
    // 200 × 0.02 = 4, with 4 decimals
    expect(within(screen.getByText('Unidad de Fomento').closest('tr')).getByText('4.0000')).toBeInTheDocument();

    type('Find a currency', '392');
    expect(codes()).toEqual(['JPY']);
    type('Find a currency', 'zzz');
    expect(screen.getByText(/No currency matches “zzz”/)).toBeInTheDocument();
  });

  const loaded = async (path = '/rates') => { open(path); await screen.findByText('Kuwaiti dinar'); };
  const order = () => codes().join(' ');
  const MOST_USED = 'USD EUR GBP AED CLF INR JPY KWD VND';

  test('a heading sorts lowest first, highest first, then back to most used first', async () => {
    await loaded('/rates?margin=5');
    for (const [label, wording] of [['Rate', 'rate'], ['Mid-market', 'amount'], ['With margin', 'amount']]) {
      const button = screen.getByRole('button', { name: label });
      const th = button.closest('th');
      expect(th).toHaveAttribute('aria-sort', 'none');
      userEvent.click(button);
      expect(order()).toBe('CLF KWD GBP EUR USD AED INR JPY VND');
      expect(th).toHaveAttribute('aria-sort', 'ascending');
      expect(screen.getByText(`Sorted by ${wording}, lowest first`).closest('[aria-live]')).toHaveAttribute('aria-live', 'polite');
      userEvent.click(button);
      expect(order()).toBe('VND JPY INR AED USD EUR GBP KWD CLF');
      expect(th).toHaveAttribute('aria-sort', 'descending');
      expect(document.querySelectorAll('th[aria-sort="none"]')).toHaveLength(5);
      expect(screen.getByText(`Sorted by ${wording}, highest first`)).toBeInTheDocument();
      userEvent.click(button);
      expect(order()).toBe(MOST_USED);
      expect(screen.queryByText(/^Sorted by/)).not.toBeInTheDocument();
    }
  });

  test('sorting by code, reset, and changing column', async () => {
    await loaded();
    const code = screen.getByRole('button', { name: 'Code' });
    userEvent.click(code);
    expect(order()).toBe('AED CLF EUR GBP INR JPY KWD USD VND');
    expect(screen.getByText('Sorted by code, A to Z')).toBeInTheDocument();
    userEvent.click(screen.getByRole('button', { name: 'Reset sorting' }));
    expect(order()).toBe(MOST_USED);
    expect(code).toHaveFocus();
    userEvent.click(code);
    userEvent.click(code);
    // Another column starts at lowest first: 392 JPY, 414 KWD, 704 VND, 784 AED, 826 GBP, 840 USD, 978 EUR, 990 CLF; 356 INR
    userEvent.click(screen.getByRole('button', { name: 'Numeric' }));
    expect(order()).toBe('INR JPY KWD VND AED GBP USD EUR CLF');
  });

  test('reset with no matches puts focus in the search field', async () => {
    await loaded();
    userEvent.click(screen.getByRole('button', { name: 'Code' }));
    type('Find a currency', 'zzz');
    userEvent.click(screen.getByRole('button', { name: 'Reset sorting' }));
    expect(screen.getByLabelText('Find a currency')).toHaveFocus();
  });

  test('the sort stays when the margin column goes', async () => {
    await loaded('/rates?margin=5');
    userEvent.click(screen.getByRole('button', { name: 'With margin' }));
    type('Margin, %', '');
    expect(screen.queryByRole('button', { name: 'With margin' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mid-market' }).closest('th')).toHaveAttribute('aria-sort', 'ascending');
  });

  test('filter panel', async () => {
    await loaded();
    const button = screen.getByRole('button', { name: 'Filter' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const panel = within(screen.getByRole('dialog', { name: 'Filter by rate' }));
    const input = panel.getByLabelText('Rate');
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: '100' } });
    expect(codes()).toEqual(['JPY', 'VND']);
    expect(button).toHaveTextContent('Rate above 100');
    expect(button).toHaveClass('is-on');
    userEvent.click(panel.getByRole('button', { name: 'Below' }));
    expect(codes()).not.toContain('JPY');
    expect(button).toHaveTextContent('Rate below 100');
    fireEvent.change(input, { target: { value: '0.001' } });
    expect(screen.getByText('No currency has a rate in that range.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
    userEvent.click(panel.getByRole('button', { name: 'Clear' }));
    expect(order()).toBe(MOST_USED);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(button).toHaveTextContent('Filter');
    userEvent.click(button);
    userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    userEvent.click(button);
    // Handled, so the browser does not go on to click the button that gets focus
    expect(fireEvent.keyDown(screen.getByLabelText('Rate'), { key: 'Enter' })).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    userEvent.click(button);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('export by keyboard follows the search, filter and sort', async () => {
    const files = [];
    URL.createObjectURL = blob => { files.push(blob); return 'blob:x'; };
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { files.push(this.download); });
    const read = blob => new Promise(done => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsText(blob); });
    await loaded();
    type('Find a currency', 'd');
    userEvent.click(screen.getByRole('button', { name: 'Filter' }));
    fireEvent.change(screen.getByLabelText('Rate'), { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rate' }));
    const shown = codes();
    expect(shown).toEqual(['VND', 'INR', 'AED']);

    const button = screen.getByRole('button', { name: 'Export' });
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    const [csv, json] = screen.getAllByRole('menuitem');
    expect(csv).toHaveTextContent('CSV for Excel or Sheets');
    expect(json).toHaveTextContent('JSON for developers');
    expect(csv).toHaveFocus();
    fireEvent.keyDown(csv, { key: 'ArrowUp' });
    expect(json).toHaveFocus();
    fireEvent.keyDown(json, { key: 'ArrowDown' });
    expect(csv).toHaveFocus();
    fireEvent.keyDown(csv, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(files).toEqual([]);

    userEvent.click(button);
    userEvent.click(screen.getByRole('menuitem', { name: /JSON/ }));
    expect(files[1]).toBe('exchange_rates.json');
    expect(JSON.parse(await read(files[0])).rates.map(r => r.currency_code)).toEqual(shown);
    expect(button).toHaveFocus();
    userEvent.click(button);
    userEvent.click(screen.getByRole('menuitem', { name: /CSV/ }));
    expect(files[3]).toBe('exchange_rates.csv');
    expect((await read(files[2])).split('\r\n').slice(1).map(line => line.slice(0, 3))).toEqual(shown);
    click.mockRestore();
    delete URL.createObjectURL;
  });

  test('a saved cards view is ignored and cleared', async () => {
    localStorage.setItem('fxping_view', 'cards');
    await loaded();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cards' })).not.toBeInTheDocument();
    expect(localStorage.getItem('fxping_view')).toBeNull();
  });

  test('the controls are hidden when rates cannot be loaded', async () => {
    answers.rates = () => reply({}, 500);
    open('/rates');
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Filter' })).not.toBeInTheDocument();
  });
});

describe('fee checker', () => {
  test('shows the hidden fee', async () => {
    open('/fee-checker');
    expect(heading()).toBe('Fee checker');
    expect(await screen.findByText('Enter both amounts to see the fee.')).toBeInTheDocument();
    // 1,000 × 0.8 = 800; 768 arrived: 32 short, 4%, or 40 USD
    type('They received', '768');
    expect(document.querySelector('.fee-big')).toHaveTextContent('32.00 EUR');
    expect(document.querySelector('.fee-verdict')).toHaveTextContent('4.00%. Above average (≈ 40.00 USD)');
    expect(parseFloat(document.querySelector('.scale i').style.left)).toBeCloseTo(40, 6);
    const links = document.querySelectorAll('a[href*="prf.hn"]');
    expect(links).toHaveLength(2);
    links.forEach(a => expect(a).toHaveAttribute('href',
      'https://wise.prf.hn/click/camref:1011l5EJVV/creativeref:1101l102638/pubref:fee-checker'));
    // 816 arrived: 16 more, 2%
    type('They received', '816');
    expect(screen.getByText('Better than mid-market by')).toBeInTheDocument();
    expect(document.querySelector('.fee-verdict')).toHaveTextContent('2.00% in your favour');
  });

  test('ahead of mid-market by less than half a cent is still in your favour', async () => {
    open('/fee-checker');
    await screen.findByText('Enter both amounts to see the fee.');
    userEvent.click(screen.getByRole('button', { name: 'Swap currencies' }));
    type('You sent', '0.03');
    type('They received', '0.04');
    // 0.03 / 0.8 = 0.0375 USD at mid-market; 0.04 arrived: 0.0025 more, 6.67%
    expect(screen.getByText('No hidden fee')).toBeInTheDocument();
    expect(document.querySelector('.fee-big')).toHaveTextContent('0.00 USD');
    expect(document.querySelector('.fee-verdict')).toHaveTextContent('6.67% in your favour');
  });

  test('a past date without rates', async () => {
    answers.historical = url => (url.includes('2026-05-05') ? reply({ error: 'No data available' }, 404) : reply(LIVE));
    open('/fee-checker');
    await screen.findByText('Enter both amounts to see the fee.');
    type('Rate from', '2026-05-05');
    expect(await screen.findByText(/We don’t have rates for 5 May 2026/)).toBeInTheDocument();
    userEvent.click(screen.getByRole('button', { name: 'Use live rates' }));
    expect(screen.getByLabelText('Rate from')).toHaveFocus();
    expect(await screen.findByText('Enter both amounts to see the fee.')).toBeInTheDocument();
  });
});

describe('charts', () => {
  test('headline, readout, stats and slider', async () => {
    open('/currency/GBP');
    expect(heading()).toBe('US dollar to pound sterling');
    await waitFor(() => expect(big()).toBe('1 USD buys 0.7500 GBP'));
    expect(await screen.findByText('USD buys 10.0% more GBP than 3 months ago.')).toBeInTheDocument();
    expect(screen.getByText('+10.00%')).toBeInTheDocument();
    expect(screen.getByText('0.7475')).toBeInTheDocument();
    expect(screen.getByText('over 4 rates')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Line chart of USD to GBP, last 3 months/ })).toBeInTheDocument();
    expect(screen.getByText('1,000 USD = 770.00 GBP')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('slider', { name: 'Slide to any day' }), { target: { value: '1' } });
    // 1,000 × (0.80 − 0.77)
    expect(screen.getByText('1,000 USD = 800.00 GBP')).toBeInTheDocument();
    expect(screen.getByText(`30.00 GBP more than on ${formatDate(day(1))}`)).toBeInTheDocument();
    expect(screen.getByText('Bank of England')).toBeInTheDocument();
  });

  test('a late reply for another period is ignored', async () => {
    let sendYear;
    answers.chart = () => reply(HISTORY);
    open('/currency/GBP');
    await screen.findByText('over 4 rates');
    answers.chart = () => new Promise(resolve => { sendYear = () => resolve({ ok: true, status: 200, json: () => Promise.resolve(HISTORY) }); });
    userEvent.click(screen.getByRole('button', { name: 'Last year' }));
    expect(screen.queryByText('over 4 rates')).not.toBeInTheDocument();
    answers.chart = () => reply({ rates: { [day(2)]: { GBP: 0.5 }, [day(1)]: { GBP: 0.5 } } });
    userEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    expect(await screen.findByText('over 2 rates')).toBeInTheDocument();
    sendYear();
    await new Promise(r => setTimeout(r, 20));
    expect(screen.getByText('over 2 rates')).toBeInTheDocument();
    // Both days are the same, so there is no best or worst
    expect(screen.getAllByText('the same every day')).toHaveLength(2);
  });

  test('history that starts late, has one rate, has ended or is missing', async () => {
    const show = async rates => {
      answers.chart = rates ? () => reply({ rates }) : () => reply({ message: 'not found' }, 404);
      const page = open('/currency/GBP');
      await waitFor(() => expect(screen.queryByText('Loading chart…')).not.toBeInTheDocument());
      return page;
    };
    let page = await show({ [day(40)]: { GBP: 0.8 }, [day(1)]: { GBP: 0.76 } });
    expect(screen.getByText(`USD buys 5.0% less GBP since ${formatDate(day(40))}.`)).toBeInTheDocument();
    page.unmount();

    page = await show({ [day(1)]: { GBP: 0.8 } });
    expect(document.querySelector('.cd-story')).not.toBeInTheDocument();
    expect(screen.queryByText('Change')).not.toBeInTheDocument();
    page.unmount();

    page = await show({ [day(89)]: { GBP: 0.8 }, [day(50)]: { GBP: 0.8 } });
    expect(screen.getByText(`Past rates for USD to GBP end on ${formatDate(day(50))}.`)).toBeInTheDocument();
    page.unmount();

    await show(null);
    expect(screen.getByText(/There are no past rates for USD to GBP in the last 3 months/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  test('a currency without charts still shows its rate', async () => {
    open('/currency/AED');
    await waitFor(() => expect(big()).toBe('1 USD buys 3.6725 AED'));
    expect(screen.getByText('Historical data not available')).toBeInTheDocument();
  });

  test('old news is hidden, recent news is shown', async () => {
    const news = days => reply({ fetchedAt: new Date(Date.now() - days * 86400000).toISOString(),
      articles: [{ title: 'Sample headline', url: 'https://example.com', source: 'Sample', publishedAt: '2026-01-01' }] });
    answers.news = () => news(8);
    const first = open('/currency/GBP');
    await screen.findByText('over 4 rates');
    expect(screen.queryByText('Sample headline')).not.toBeInTheDocument();
    first.unmount();
    answers.news = () => news(6);
    open('/currency/GBP');
    expect(await screen.findByText('Sample headline')).toBeInTheDocument();
  });
});

describe('when rates cannot be loaded', () => {
  const failures = {
    'JSON 500': () => reply({ error: 'x' }, 500),
    'JSON 503': () => reply({ error: 'x' }, 503),
    'HTML 503': () => badJSON(503),
    'HTML 200': () => badJSON(200),
    'network failure': () => Promise.reject(new TypeError('Failed to fetch')),
    'missing conversion_rates': () => reply({ base_code: 'USD' }),
  };
  const cases = Object.keys(failures).flatMap(name => ['/', '/rates', '/fee-checker', '/currency/GBP'].map(path => [name, path]));

  test.each(cases)('%s on %s', async (name, path) => {
    const working = { ...answers };
    answers.rates = answers.historical = answers.chart = failures[name];
    open(path);
    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent(/We couldn’t load/);
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    Object.assign(answers, working);
    screen.getAllByRole('button', { name: 'Try again' }).forEach(button => userEvent.click(button));
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});

test.each([
  ['/blog', 'Exchange rates in plain English'],
  ['/blog/what-is-fx-margin', 'What is FX margin and how does it cost you money?'],
  ['/about', 'About FX Ping'],
  ['/privacy', 'Privacy Policy'],
  ['/terms', 'Terms of Use'],
  ['/currency/XXX', 'Currency not found'],
])('%s has one main heading', (path, text) => {
  open(path);
  expect(heading()).toBe(text);
});

test('dark mode is remembered, and the header marks the current page', () => {
  open('/about');
  userEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  expect(localStorage.getItem('fxping_theme')).toBe('dark');
  userEvent.click(screen.getByRole('link', { name: 'Guides' }));
  expect(screen.getByRole('link', { name: 'Guides' })).toHaveAttribute('aria-current', 'page');
});

test('blocked storage leaves every page working, with the defaults', async () => {
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
  Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('Access is denied'); } });
  try {
    for (const path of ['/', '/rates', '/fee-checker', '/currency/GBP', '/blog', '/about']) {
      const { unmount } = open(path);
      expect(heading()).toBeTruthy();
      unmount();
    }
    open('/rates');
    await waitFor(() => expect(big()).toBe('1,000 USD in every currency'));
    await screen.findByRole('link', { name: 'KWD' });
    userEvent.click(document.getElementById('base'));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'GBP' } });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(big()).toBe('1,000 GBP in every currency');
    userEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  } finally {
    Object.defineProperty(window, 'localStorage', original);
  }
});
