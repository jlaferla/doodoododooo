import { readFileSync } from 'fs';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import App from './App';
import { CHARTED, formatDate } from './fx';

// Units of each currency per 1 USD
const RATES = { USD: 1, EUR: 0.8, GBP: 0.75, JPY: 160, KWD: 0.3, VND: 25400, AED: 3.6725, CLF: 0.02, INR: 90, ZWG: 2 };
const LIVE  = { base_code: 'USD', time_last_update_utc: 'Tue, 29 Dec 2026 00:00:01 +0000', conversion_rates: RATES };
const PAST  = { base_code: 'USD', conversion_rates: RATES }; // a past day's reply doesn't say which day it is
const liveFrom = time => () => reply({ ...LIVE, time_last_update_utc: new Date(time).toUTCString() });
// Four days of USD → GBP: average (0.70 + 0.80 + 0.72 + 0.77) / 4 = 0.7475; change 0.77 / 0.70 = +10%
const day = ago => new Date(Date.now() - ago * 86400000).toISOString().slice(0, 10);
const rows = (quote, rates, base = 'USD') => Object.entries(rates).map(([date, rate]) => ({ date, base, quote, rate }));
const HISTORY = rows('GBP', { [day(90)]: 0.70, [day(60)]: 0.80, [day(30)]: 0.72, [day(1)]: 0.77 });

const reply = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const badJSON = status => Promise.resolve({ ok: status < 400, status, json: () => Promise.reject(new SyntaxError('Unexpected token <')) });

let answers;
beforeEach(() => {
  localStorage.clear();
  answers = { rates: () => reply(LIVE), historical: () => reply(PAST), chart: () => reply(HISTORY), news: () => reply({}, 404) };
  global.fetch = jest.fn(url =>
    url.includes('frankfurter') ? answers.chart(url)
      : url.includes('/rates/historical') ? answers.historical(url)
        : url.includes('/rates') ? answers.rates(url) : answers.news(url));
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
    // No picture, as with an ad blocker: no gap and no label on its own
    fireEvent.error(screen.getByAltText('Wise - mid-market exchange rate and fair fees'));
    expect(document.querySelector('.wise')).toBe(null);
    expect(screen.queryByText(/Partner link/)).not.toBeInTheDocument();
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

describe('amounts and margins in the page address', () => {
  let address, goBack;
  function Browser() {
    const { pathname, search } = useLocation();
    const navigate = useNavigate();
    address = pathname + search;
    goBack = () => navigate(-1);
    return null;
  }
  const visit = path => render(<MemoryRouter initialEntries={[path]}><App /><Browser /></MemoryRouter>);
  const box = label => screen.getByLabelText(label).value;
  const MARGIN = { '/': 'Add a margin, %', '/rates': 'Margin, %' };
  const euros = () => within(screen.getByRole('rowheader', { name: 'EUR' }).closest('tr'));

  test('a margin of .5 goes along to the rates page, and is still there after Back', async () => {
    answers.rates = () => reply({ ...LIVE, conversion_rates: { ...RATES, EUR: 0.9 } });
    visit('/');
    await waitFor(() => expect(big()).toBe('1,000 USD is 900.00 EUR'));
    type('Add a margin, %', '.5');
    userEvent.click(screen.getByRole('link', { name: 'See all rates and export them' }));
    await screen.findByText('Kuwaiti dinar');
    expect(box('Margin, %')).toBe('0.5');
    // 1,000 × 0.9 = 900; + 0.5% = 904.50
    expect(euros().getByText('904.50')).toBeInTheDocument();
    act(() => goBack());
    expect(heading()).toBe('Currency converter');
    expect(box('Add a margin, %')).toBe('.5');
    await waitFor(() => expect(document.querySelector('.band-note')).toHaveTextContent('With a 0.5% margin: 904.50 EUR'));
  });

  test.each([
    ['/', '.5', '.5', '.5'], ['/', '250.', '2.', '2.'],
    ['/rates', '.5', '.5', '0.5'], ['/rates', '250.', '2.', '2'],
  ])('on %s, amount %s and margin %s stay as typed, and survive a reload', async (path, amount, margin, reloaded) => {
    const page = visit(path);
    for (const [label, text] of [['Amount', amount], [MARGIN[path], margin]]) {
      for (let i = 0; i <= text.length; i++) {
        type(label, text.slice(0, i));
        expect(box(label)).toBe(text.slice(0, i));
      }
    }
    page.unmount();
    visit(address);
    expect(box('Amount')).toBe(amount);
    expect(box(MARGIN[path])).toBe(reloaded);
    await waitFor(() => expect(big()).toMatch(`${parseFloat(amount)} USD `));
  });

  test.each(['.5', '250.'])('an amount of %s goes along from a currency page to the converter', async amount => {
    visit('/currency/GBP');
    await waitFor(() => expect(big()).toBe('1 USD buys 0.7500 GBP'));
    type('Amount to compare', amount);
    userEvent.click(screen.getByRole('link', { name: 'Convert an amount' }));
    expect(box('Amount')).toBe(amount);
    await waitFor(() => expect(big()).toMatch(`${parseFloat(amount)} USD is`));
  });

  test.each([
    // address, amount, margin on the converter, margin on the rates page
    ...['abc', '.', '', '-5', '1e5', '1.2.3'].map(junk => [junk, '1,000', '', '']),
    ['12345678901234567', '1,000', '', '100'],
    ['100.01', '100.01', '', '100'],
    ['100', '100', '100', '100'],
    ['2.5', '2.5', '2.5', '2.5'],
    ['0', '0', '0', ''],
  ])('reads "%s" as before', async (text, amount, onConverter, onRates) => {
    const value = encodeURIComponent(text);
    const page = visit(`/?amount=${value}&m=${value}`);
    expect([box('Amount'), box(MARGIN['/'])]).toEqual([amount, onConverter]);
    await waitFor(() => expect(big()).not.toMatch(/Loading/));
    page.unmount();
    visit(`/rates?amount=${value}&margin=${value}`);
    expect([box('Amount'), box(MARGIN['/rates'])]).toEqual([amount, onRates]);
    await screen.findByText('Kuwaiti dinar');
  });

  test('the converter keeps to the decimals of the currency, the rates page to four', async () => {
    for (const [path, amount] of [
      ['/?from=JPY&amount=250.75', '250'], ['/?from=JPY&amount=250.', '250'], ['/?from=JPY&amount=.5', '1,000'],
      ['/?amount=1.23456', '1.23'], ['/rates?amount=1.2345', '1.2345'], ['/rates?amount=1.23456', '1,000'],
    ]) {
      const page = visit(path);
      expect([path, box('Amount')]).toEqual([path, amount]);
      await waitFor(() => expect(document.body).not.toHaveTextContent('Loading rates'));
      page.unmount();
    }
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
    // One label for both links, in the breakdown, and it stays for the button when the banner can't load
    const label = () => screen.getByText('Partner link. We may earn a commission.');
    expect(document.querySelector('.fee-card')).toContainElement(label());
    fireEvent.error(screen.getByAltText('Wise'));
    expect(document.querySelector('.wise')).toBe(null);
    expect(label().previousElementSibling).toHaveTextContent('Compare with Wise');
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

  const result = () => document.querySelector('.fee').innerHTML;
  const total  = () => document.querySelector('.fee-total')?.textContent;

  test('transfer fee: nothing changes while the box is blank or zero', async () => {
    open('/fee-checker');
    await screen.findByText('Enter both amounts to see the fee.');
    type(/^Transfer fee/, '20');
    expect(screen.getByText('Enter both amounts to see the fee.')).toBeInTheDocument();
    type(/^Transfer fee/, '');
    type('They received', '768');
    const before = result();
    expect(total()).toBeUndefined();
    ['0', '0.00', '.'].forEach(text => { type(/^Transfer fee/, text); expect(result()).toBe(before); });
    type(/^Transfer fee/, '20');
    // 40 + 20 = 60 of 1,020
    expect(total()).toBe('Transfer fee20.00 USDTotal cost60.00 USD5.88% of the 1,020.00 USD you paid');
    // The rest is about the rate, so it stays
    document.querySelector('.fee-total').remove();
    expect(result()).toBe(before);
  });

  test('transfer fee: a gain on the rate is taken off', async () => {
    open('/fee-checker');
    await screen.findByText('Enter both amounts to see the fee.');
    type('They received', '816'); // 16 EUR more, or 20 USD
    type(/^Transfer fee/, '25');
    expect(total()).toBe('Gained on the rate20.00 USDTransfer fee25.00 USDTotal cost5.00 USD0.49% of the 1,025.00 USD you paid');
    type(/^Transfer fee/, '5');
    expect(total()).toBe('Gained on the rate20.00 USDTransfer fee5.00 USDTotal in your favour15.00 USD1.49% of the 1,005.00 USD you paid');
    type(/^Transfer fee/, '20');
    expect(total()).toMatch(/Total cost0.00 USD0.00% of the 1,020.00 USD you paid$/);
  });

  test('transfer fee: the box follows the currency sent, and empties on a swap', async () => {
    open('/fee-checker');
    await screen.findByText('Enter both amounts to see the fee.');
    const box = screen.getByRole('textbox', { name: 'Transfer fee (optional) in USD' });
    expect(document.querySelector('.number-code')).toHaveTextContent('USD');
    type(/^Transfer fee/, '12.34');
    type(/^Transfer fee/, '12.345');
    type(/^Transfer fee/, '1234567890123');
    expect(box).toHaveValue('12.34');
    userEvent.click(document.getElementById('sent-currency'));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'JPY' } });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(box).toHaveValue('12');
    expect(box).toHaveAccessibleName('Transfer fee (optional) in JPY');
    userEvent.click(screen.getByRole('button', { name: 'Swap currencies' }));
    expect(box).toHaveValue('');
    expect(document.querySelector('.number-code')).toHaveTextContent('EUR');
    expect(box).toHaveAccessibleName('Transfer fee (optional) in EUR');
  });

  test('says which day the rate is from', async () => {
    answers.rates = liveFrom(day(0));
    open('/fee-checker');
    await screen.findByText('Enter both amounts to see the fee.');
    type('They received', '768');
    const line = () => document.querySelector('.fee-main .fee-day').textContent;
    expect(line()).toBe(`Based on one rate for ${formatDate(day(0))}, so small fees are approximate.`);
    type('Rate from', '2026-05-05');
    await waitFor(() => expect(line()).toBe('Based on one rate for 5 May 2026, so small fees are approximate.'));
    // An empty date uses the newest rates, which come with their own
    answers.rates = () => reply(LIVE);
    type('Rate from', '');
    await waitFor(() => expect(line()).toBe('Based on one rate for 29 Dec 2026, so small fees are approximate.'));
    expect(screen.getByText(/Using the mid-market rate from 29 Dec 2026/)).toBeInTheDocument();
  });

  test('a past date without rates', async () => {
    answers.historical = url => (url.includes('2026-05-05') ? reply({ error: 'No data available' }, 404) : reply(PAST));
    open('/fee-checker');
    await screen.findByText('Enter both amounts to see the fee.');
    type('Rate from', '2026-05-05');
    expect(await screen.findByText(/We don’t have rates for 5 May 2026/)).toBeInTheDocument();
    userEvent.click(screen.getByRole('button', { name: 'Use today’s rate' }));
    expect(screen.getByLabelText('Rate from')).toHaveFocus();
    expect(await screen.findByText('Enter both amounts to see the fee.')).toBeInTheDocument();
  });
});

describe('fee checker around midnight UTC', () => {
  const NEWEST = { ...LIVE, time_last_update_utc: 'Thu, 31 Dec 2026 00:00:01 +0000', conversion_rates: { ...RATES, EUR: 0.9 } };
  const line  = () => document.querySelector('.fee-day')?.textContent;
  const note  = () => document.querySelector('.fee-past')?.textContent;
  const asked = () => global.fetch.mock.calls.map(([url]) => url.replace(/^.*(?=\/rates)/, '')).filter(url => url.startsWith('/rates'));
  const start = async time => {
    jest.setSystemTime(new Date(time));
    open('/fee-checker');
    await screen.findByText('Enter both amounts to see the fee.');
    type('They received', '873');
  };
  beforeEach(() => {
    jest.useFakeTimers('modern');
    answers.rates = () => reply(NEWEST);
    answers.historical = url => (url.includes('2027-01-01') ? reply({ error: 'No data available for 2027-01-01' }, 404) : reply(PAST));
  });
  afterEach(() => jest.useRealTimers());

  test('today works before its rates are saved, and names the day they are really from', async () => {
    await start('2027-01-01T00:02:00Z');
    expect(screen.getByLabelText('Rate from')).toHaveValue('2027-01-01');
    // 1,000 × 0.9 = 900; 873 arrived: 27 short, 3%, or 30 USD
    expect(document.querySelector('.fee-big')).toHaveTextContent('27.00 EUR');
    expect(document.querySelector('.fee-verdict')).toHaveTextContent(/^3\.00%.*30\.00 USD/);
    expect(line()).toBe('Based on one rate for 31 Dec 2026, so small fees are approximate.');
    expect(document.body).not.toHaveTextContent('1 Jan 2027');
    expect(asked()).toEqual(['/rates']);
    // The day before is a past day now, also right after midnight
    type('Rate from', '2026-12-31');
    // 1,000 × 0.8 = 800; 873 arrived: 73 more
    await waitFor(() => expect(document.querySelector('.fee-big')).toHaveTextContent('73.00 EUR'));
    expect(line()).toContain('one rate for 31 Dec 2026,');
    expect(asked()).toEqual(['/rates', '/rates/historical?date=2026-12-31']);
  });

  test('a page left open past midnight keeps the day of its rates, until asked for today’s', async () => {
    answers.rates = () => reply({ ...NEWEST, time_last_update_utc: 'Wed, 30 Dec 2026 00:00:01 +0000' });
    await start('2026-12-31T23:58:00Z');
    expect(line()).toContain('one rate for 30 Dec 2026,');
    expect(note()).toBeUndefined();
    jest.setSystemTime(new Date('2027-01-01T00:02:00Z'));
    type('They received', '891');
    // 900 - 891
    expect(document.querySelector('.fee-big')).toHaveTextContent('9.00 EUR');
    expect(line()).toContain('one rate for 30 Dec 2026,');
    expect(note()).toContain('Using the mid-market rate from 30 Dec 2026.');
    expect(asked()).toEqual(['/rates']);
    answers.rates = () => reply(NEWEST);
    userEvent.click(screen.getByRole('button', { name: 'Use today’s rate' }));
    await waitFor(() => expect(line()).toContain('one rate for 31 Dec 2026,'));
    expect(screen.getByLabelText('Rate from')).toHaveValue('2027-01-01');
    expect(asked()).toEqual(['/rates', '/rates']);
  });

  test.each([undefined, null, '', 'not a date'])('a reply with %p as its day still gives a result', async time => {
    answers.rates = () => reply({ ...NEWEST, time_last_update_utc: time });
    await start('2027-01-01T12:00:00Z');
    expect(document.querySelector('.fee-big')).toHaveTextContent('27.00 EUR');
    expect(line()).toBe('Based on one rate for 1 Jan 2027, so small fees are approximate.');
    type('Rate from', '');
    await waitFor(() => expect(line()).toBe('Based on one rate for the day, so small fees are approximate.'));
    expect(note()).toContain('Using the mid-market rate from today.');
  });

  test('when today’s rates fail, another try asks for the same ones', async () => {
    answers.rates = () => reply({ error: 'Exchange rate data is not yet available.' }, 503);
    jest.setSystemTime(new Date('2027-01-01T00:02:00Z'));
    open('/fee-checker');
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t load the exchange rates.');
    answers.rates = () => reply(NEWEST);
    userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Enter both amounts to see the fee.')).toBeInTheDocument();
    expect(asked()).toEqual(['/rates', '/rates']);
  });
});

describe('fee checker on dates before our own history', () => {
  const OLD = { USD: 1, EUR: 0.89216, GBP: 0.755, JPY: 108.84, KWD: 0.3029 };
  const old = (date, rates = OLD, days = {}) => Object.entries(rates).map(([quote, rate]) => ({ date: days[quote] || date, base: 'USD', quote, rate }));
  const dateIn = url => new URL(url).searchParams.get('date');
  const calls  = part => global.fetch.mock.calls.map(([url]) => url).filter(url => url.includes(part));
  const line   = () => document.querySelector('.fee-day')?.textContent;
  const note   = () => document.querySelector('.fee-past').textContent;
  const shown  = () => ['.fee-big', '.fee-verdict'].map(part => document.querySelector(part).textContent);
  const pick   = (label, code) => {
    userEvent.click(screen.getByLabelText(label, { selector: 'button' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: code } });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  };
  const start = async (date, received = '870') => {
    open('/fee-checker');
    await screen.findByText('Enter both amounts to see the fee.');
    type('They received', received);
    type('Rate from', date);
  };
  beforeEach(() => { answers.chart = url => reply(old(dateIn(url))); });

  test('USD to EUR, USD to JPY and GBP to KWD on 1 January 2020', async () => {
    await start('2020-01-01');
    // 1,000 × 0.89216 = 892.16; 870 arrived: 22.16 short, 2.48%, or 24.84 USD
    await waitFor(() => expect(line()).toBe('Based on Frankfurter’s rate for 1 Jan 2020, so small fees are approximate.'));
    expect(shown()).toEqual(['22.16 EUR', '2.48%. Typical retail (≈ 24.84 USD)']);
    expect(note()).toContain('Using the mid-market rate from 1 Jan 2020.');
    // 1,000 × 108.84 = 108,840; 105,000 arrived: 3,840 short, 3.53%, or 35.28 USD
    pick('Currency received', 'JPY');
    type('They received', '105000');
    expect(shown()).toEqual(['3,840 JPY', '3.53%. Above average (≈ 35.28 USD)']);
    // 1,000 × 0.3029 / 0.755 = 401.192; 390 arrived: 11.192 short, 2.79%, or 27.90 GBP
    pick('Currency sent', 'GBP');
    pick('Currency received', 'KWD');
    type('They received', '390');
    expect(shown()).toEqual(['11.192 KWD', '2.79%. Typical retail (≈ 27.90 GBP)']);
    expect(calls('frankfurter')).toEqual(['https://api.frankfurter.dev/v2/rates?base=USD&date=2020-01-01']);
    expect(calls('date=2020')).toHaveLength(1); // so our own API was not asked
  });

  test('7 March 2026 comes from Frankfurter, 8 March from our own history', async () => {
    await start('2026-03-07');
    await waitFor(() => expect(line()).toBe('Based on Frankfurter’s rate for 7 Mar 2026, so small fees are approximate.'));
    expect(calls('/rates/historical?date=2026-03')).toEqual([]);
    type('Rate from', '2026-03-08');
    await waitFor(() => expect(line()).toBe('Based on one rate for 8 Mar 2026, so small fees are approximate.'));
    expect(calls('/rates/historical?date=2026-03')).toHaveLength(1);
    expect(calls('frankfurter')).toHaveLength(1);
  });

  test('says when a rate is from before the chosen day', async () => {
    answers.chart = url => reply(old(dateIn(url), OLD, { EUR: '2024-05-10', JPY: '2024-05-10' }));
    await start('2024-05-12');
    await waitFor(() => expect(line()).toBe('Based on Frankfurter’s rate for 10 May 2024, the last one before your date, so small fees are approximate.'));
    expect(note()).toContain('Using the mid-market rate from 10 May 2024.');
    pick('Currency sent', 'JPY'); // both from the same earlier day
    expect(line()).toBe('Based on Frankfurter’s rate for 10 May 2024, the last one before your date, so small fees are approximate.');
    pick('Currency sent', 'GBP');
    expect(line()).toBe('Based on Frankfurter’s rates for 10 May 2024 and 12 May 2024, so small fees are approximate.');
    expect(note()).toContain('Using the mid-market rates from 10 May 2024 and 12 May 2024.');
  });

  test('a currency without a rate that day, or only one in its old unit, has no result', async () => {
    answers.chart = url => reply(old(dateIn(url), { EUR: 0.86, VES: 4070263, SYP: 2512, ZWG: 26, BTC: 0.00002 }));
    await start('2021-09-30');
    await waitFor(() => expect(line()).toBeTruthy());
    userEvent.click(screen.getByLabelText('Currency sent', { selector: 'button' }));
    expect(screen.getAllByRole('option').map(option => option.id.slice(-3))).toEqual(['USD', 'EUR']);
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    type('Rate from', '2026-05-05');
    await waitFor(() => expect(line()).toContain('5 May 2026'));
    pick('Currency received', 'KWD');
    type('Rate from', '2021-09-30');
    expect(await screen.findByText('We don’t have a rate for Kuwaiti dinar on this date. Please choose another currency or date.')).toBeInTheDocument();
    expect(note()).toBe('Use today’s rate');
    expect(document.querySelector('.fee')).toBeNull();
  });

  test.each([
    ['no rows', () => reply([]), /^We don’t have rates for 12 May 2024\./],
    ['not found', () => reply({}, 404), /^We don’t have rates for 12 May 2024\./],
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch')), /^We couldn’t load the exchange rates\./],
    ['a server error', () => badJSON(500), /^We couldn’t load the exchange rates\./],
    ['not JSON', () => badJSON(200), /^We couldn’t load the exchange rates\./],
    ['another shape', () => reply({ rates: { EUR: 0.9 } }), /^We couldn’t load the exchange rates\./],
    ['no usable rows', () => reply([{ date: '2024-05-12', base: 'USD', quote: 'EUR', rate: null }]), /^We couldn’t load the exchange rates\./],
  ])('%s: a message and another try, never another day’s rates', async (_, answer, message) => {
    answers.chart = answer;
    await start('2024-05-12');
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(document.querySelector('.fee')).toBeNull();
    expect(note()).toBe('Use today’s rate');
    answers.chart = url => reply(old(dateIn(url)));
    userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(line()).toContain('12 May 2024'));
  });

  test('a late reply for another day is ignored', async () => {
    const waiting = {};
    answers.chart = url => new Promise(resolve => { waiting[dateIn(url)] = rate => resolve(reply(old(dateIn(url), { EUR: rate }))); });
    await start('2024-05-12');
    type('Rate from', '2023-05-12');
    await act(async () => { waiting['2024-05-12'](0.5); });
    expect(document.querySelector('.fee')).toBeNull();
    await act(async () => { waiting['2023-05-12'](0.9); });
    expect(line()).toContain('12 May 2023');
    expect(shown()[0]).toBe('30.00 EUR'); // 900 - 870
  });

  test('a day outside the limits, or one that does not exist, asks for another and loads nothing', async () => {
    answers.rates = liveFrom(day(0));
    await start(day(0));
    await waitFor(() => expect(line()).toBeTruthy());
    const before = global.fetch.mock.calls.length;
    const message = `Please choose a date from 1 Jan 2020 to ${formatDate(day(0))}.`;
    const box = screen.getByLabelText('Rate from');
    expect([box.min, box.max]).toEqual(['2020-01-01', day(0)]);
    ['2019-12-31', '0002-05-12', day(-1)].forEach(date => {
      type('Rate from', date);
      expect(screen.getByText(message)).toBeInTheDocument();
      expect(note()).toBe('Use today’s rate');
      expect(document.querySelector('.fee')).toBeNull();
    });
    // The browser gives an empty value for 31 February, as it does for an empty box, but marks it as bad input
    Object.defineProperty(box, 'validity', { configurable: true, value: { badInput: true } });
    type('Rate from', '');
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(document.querySelector('.fee')).toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(before);
    delete box.validity;
    userEvent.click(screen.getByRole('button', { name: 'Use today’s rate' }));
    await waitFor(() => expect(line()).toContain(formatDate(day(0))));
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
    answers.chart = () => reply(rows('GBP', { [day(2)]: 0.5, [day(1)]: 0.5 }));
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
      answers.chart = rates ? () => reply(rows('GBP', rates)) : () => reply({ message: 'not found' }, 404);
      const page = open('/currency/GBP');
      await waitFor(() => expect(screen.queryByText('Loading chart…')).not.toBeInTheDocument());
      return page;
    };
    let page = await show({ [day(40)]: 0.8, [day(1)]: 0.76 });
    expect(screen.getByText(`USD buys 5.0% less GBP since ${formatDate(day(40))}.`)).toBeInTheDocument();
    page.unmount();

    page = await show({ [day(1)]: 0.8 });
    expect(document.querySelector('.cd-story')).not.toBeInTheDocument();
    expect(screen.queryByText('Change')).not.toBeInTheDocument();
    page.unmount();

    page = await show({ [day(89)]: 0.8, [day(50)]: 0.8 });
    expect(screen.getByText(`Past rates for USD to GBP end on ${formatDate(day(50))}.`)).toBeInTheDocument();
    page.unmount();

    await show(null);
    expect(screen.getByText(/There are no past rates for USD to GBP in the last 3 months/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  test('says where the rate is from when today’s rates cannot be loaded', async () => {
    answers.rates = () => reply({}, 500);
    open('/currency/GBP');
    await waitFor(() => expect(big()).toBe('1 USD buys 0.7700 GBP'));
    expect(document.querySelector('.cd-story')).toHaveTextContent(/This rate comes from the chart source\.$/);
    expect(screen.queryByRole('link', { name: 'Convert an amount' })).not.toBeInTheDocument();
  });

  test('a currency without charts still shows its rate', async () => {
    open('/currency/CLF');
    await waitFor(() => expect(big()).toBe('1 USD buys 0.0200 CLF'));
    expect(screen.getByText('Historical data not available')).toBeInTheDocument();
    expect(screen.getByText('We don’t have a chart for Unidad de Fomento (CLF).')).toBeInTheDocument();
    expect(global.fetch.mock.calls.filter(([url]) => url.includes('frankfurter'))).toEqual([]);
    expect(screen.queryByText(/Charts use/)).not.toBeInTheDocument();
  });

  test('a retired currency has neither a chart nor a claim about today’s rate', async () => {
    open('/currency/BGN');
    await waitFor(() => expect(big()).toBe('USD to BGN'));
    expect(screen.getByText('We don’t have a chart for Bulgarian lev (BGN).')).toBeInTheDocument();
    expect(screen.queryByText(/We have today’s rate/)).not.toBeInTheDocument();
  });

  test('a peg draws a flat chart with one point a day', async () => {
    answers.chart = () => reply(rows('AED', Object.fromEntries([...Array(91)].map((_, i) => [day(i), 3.6725]))));
    open('/currency/AED');
    expect(await screen.findByText('About the same as 3 months ago.')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith(`https://api.frankfurter.dev/v2/rates?base=USD&quotes=AED&from=${day(90)}&to=${day(0)}`);
    expect(screen.getByRole('img', { name: /Line chart of USD to AED/ })).toBeInTheDocument();
    expect(screen.getByText('over 91 rates')).toBeInTheDocument();
    expect(screen.getByText(`Today, ${formatDate(day(0))}`)).toBeInTheDocument();
    expect(document.querySelectorAll('.chart-tick')).toHaveLength(1);
    expect(screen.queryByText(/different sources/)).not.toBeInTheDocument();
  });

  test('says so when the chart and today’s rate are far apart', async () => {
    answers.chart = () => reply(rows('INR', { [day(90)]: 98, [day(1)]: 100 })); // today's rate is 90
    const page = open('/currency/INR');
    expect(await screen.findByText(/different sources/)).toHaveTextContent(
      'The chart and the rate at the top come from different sources, and they disagree. The chart’s latest rate is 1 USD = 100.0000 INR. Use the chart for the trend, not the exact rate.');
    page.unmount();
    answers.chart = () => reply(rows('INR', { [day(90)]: 98, [day(40)]: 100 }));
    open('/currency/INR');
    expect(await screen.findByText(/Past rates for USD to INR end on/)).toBeInTheDocument();
    expect(screen.queryByText(/different sources/)).not.toBeInTheDocument();
  });

  test('nothing for the pair is not an error, a busy source is', async () => {
    for (const none of [() => reply([]), () => reply(rows('GBP', { [day(95)]: 0.8 })), () => reply({ message: 'unknown' }, 422)]) {
      answers.chart = none;
      const page = open('/currency/GBP');
      expect(await screen.findByText(/There are no past rates for USD to GBP/)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      page.unmount();
    }
    answers.chart = () => reply({ message: 'busy' }, 503);
    open('/currency/GBP');
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t load past rates for USD to GBP.');
    answers.chart = () => reply(HISTORY);
    userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('over 4 rates')).toBeInTheDocument();
  });

  test('the pickers list every charted currency, common ones first', async () => {
    open('/currency/GBP');
    await screen.findByText('over 4 rates');
    userEvent.click(screen.getByLabelText('To', { selector: 'button' }));
    const codes = screen.getAllByRole('option').map(option => option.querySelector('.cdd-code').textContent);
    expect(codes).toHaveLength(CHARTED.length - 1); // all but USD, the other half of the pair
    expect(codes.slice(0, 4)).toEqual(['EUR', 'GBP', 'AED', 'INR']);
    expect(codes).toContain('ZWG');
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

  test('news headlines are shown with plain hyphens', async () => {
    answers.news = () => reply({ fetchedAt: new Date().toISOString(),
      articles: [{ title: 'Pound rises – as it happened', url: 'https://example.com', source: 'Sample—News', publishedAt: '2026-01-01' }] });
    open('/currency/GBP');
    expect(await screen.findByRole('link', { name: 'Pound rises - as it happened' })).toBeInTheDocument();
    expect(screen.getByText(/^Sample - News · /)).toBeInTheDocument();
  });
});

describe('Zimbabwe Gold, which our rates source has wrong', () => {
  test('the converter, rates table and fee checker leave it out, also for past dates', async () => {
    let page = open('/?to=ZWG');
    expect(await screen.findByText('We don’t have a rate for Zimbabwe Gold today. Please choose another currency.')).toBeInTheDocument();
    expect(big()).toBe('1,000 USD to ZWG');
    userEvent.click(screen.getByLabelText('From', { selector: 'button' }));
    expect(screen.getAllByRole('option')).toHaveLength(Object.keys(RATES).length - 1);
    page.unmount();

    page = open('/rates?base=ZWG');
    await screen.findByText('Kuwaiti dinar');
    expect(big()).toBe('1,000 USD in every currency');
    expect(screen.queryByText('Zimbabwe Gold')).not.toBeInTheDocument();
    page.unmount();

    open('/fee-checker');
    await screen.findByText('Enter both amounts to see the fee.');
    type('Rate from', '2026-05-05');
    await screen.findByText('Enter both amounts to see the fee.');
    userEvent.click(screen.getByLabelText('Currency sent', { selector: 'button' }));
    expect(screen.getAllByRole('option').map(option => option.textContent).join()).not.toMatch(/ZWG/);
  });

  test('its page uses the charted rate, and does not link to tools without it', async () => {
    answers.chart = () => reply(rows('ZWG', { [day(90)]: 26, [day(1)]: 26.3 }));
    open('/currency/ZWG');
    await waitFor(() => expect(big()).toBe('1 USD buys 26.3000 ZWG'));
    expect(screen.getByRole('img', { name: /Line chart of USD to ZWG/ })).toBeInTheDocument();
    expect(screen.queryByText(/different sources/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Convert an amount' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Check a fee' })).not.toBeInTheDocument();
    expect(document.querySelector('.cd-story')).toHaveTextContent('USD buys 1.2% more ZWG than 3 months ago. This rate comes from the chart source.');
  });

  test('as the saved currency, the converter starts with another one', async () => {
    localStorage.setItem('fxping_base', 'ZWG');
    const page = open('/');
    await waitFor(() => expect(big()).toBe('1,000 USD is 800.00 EUR'));
    page.unmount();
    open('/?to=USD');
    await waitFor(() => expect(big()).toBe('1,000 EUR is 1,250.00 USD'));
  });
});

test('rates from the backup, without some currencies', async () => {
  const { CLF, KWD, ...fewer } = RATES;
  answers.rates = () => reply({
    ...LIVE, result: 'success', source: 'Frankfurter', time_last_update_unix: 1798416000,
    time_last_update_utc: 'Mon, 28 Dec 2026 00:00:00 +0000', conversion_rates: fewer,
  });
  let page = open('/?from=KWD&to=EUR');
  expect(await screen.findByText('We don’t have a rate for Kuwaiti dinar today. Please choose another currency.')).toBeInTheDocument();
  expect(document.querySelector('.footer-sources')).toHaveTextContent(
    'Rates: ExchangeRate-API, with Frankfurter as backup · Charts and older rates: Frankfurter (central banks and other official sources)');
  page.unmount();
  page = open('/rates');
  await screen.findByText('Japanese yen');
  expect(screen.queryByText('Kuwaiti dinar')).not.toBeInTheDocument();
  expect(document.body).toHaveTextContent('28 Dec 2026');
  page.unmount();
  open('/currency/KWD');
  await waitFor(() => expect(heading()).toMatch(/Kuwaiti dinar/));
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

// iPhones add a date box's padding to its width unless their own style is off, and no browser here shows that
test('the date box keeps the styles that hold it inside the form on iPhones', () => {
  const css = readFileSync('src/App.css', 'utf8');
  expect(css).toMatch(/\.input\[type="date"\] \{ -webkit-appearance: none; appearance: none; min-width: 0; max-width: 100%; \}/);
  expect(css).toMatch(/\.band \{\s+overflow-x: clip;/);
});
