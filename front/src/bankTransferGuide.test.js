// The bank transfer guide: it renders, and the numbers in its example are what the Fee Checker gives
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { getPost } from './blogPosts';
import { checkFee, describeFee, feeBand, formatAmount, formatRate } from './fx';
import { allPages, metaFor } from './pageMeta';

const SLUG  = 'how-to-check-what-your-bank-charged-international-transfer';
const PATH  = `/blog/${SLUG}`;
const post  = getPost(SLUG);
const RATES = { USD: 1, GBP: 0.75, EUR: 0.87 }; // 0.87 / 0.75 = 1.16, the guide's example rate

beforeEach(() => {
  localStorage.clear();
  global.fetch = jest.fn(() => Promise.resolve({
    ok: true, status: 200, json: () => Promise.resolve({ base_code: 'USD', conversion_rates: RATES }),
  }));
});

const open = path => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
const type = (label, text) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
const pick = (id, code) => {
  fireEvent.click(document.getElementById(id));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: code } });
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
};

test('renders, with working links and no leftover markup', () => {
  open(PATH);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(post.title);
  const article = document.querySelector('article');
  expect(within(article).getAllByRole('link', { name: 'Fee Checker' })[0]).toHaveAttribute('href', '/fee-checker');
  const links = [...article.querySelectorAll('a')].map(a => a.getAttribute('href'));
  const known = allPages().map(page => page.path);
  expect(links).toHaveLength(9);
  links.forEach(href => expect(href.startsWith('https://') || known.includes(href)).toBe(true));
  expect(article.textContent).not.toMatch(/\*|\]\(|## /);
  expect(JSON.stringify([post, metaFor(PATH)])).not.toMatch(/[\u2013\u2014]/); // no long dashes
});

test('is in the list of guides, the sitemap and the structured data', () => {
  open('/blog');
  expect(screen.getByRole('link', { name: new RegExp(post.title) })).toHaveAttribute('href', PATH);
  expect(allPages()).toContainEqual({ path: PATH, listed: true, updated: '2026-12-30' });
  expect(metaFor(PATH).jsonLd['@graph'][0]).toMatchObject({ '@type': 'BlogPosting', headline: post.title, datePublished: '2026-12-30' });
});

test('the numbers in the example are right', () => {
  const result  = checkFee({ midRate: 1.16, sent: 2000, received: 2262 });
  const verdict = describeFee(result, 'EUR').verdict;
  expect([formatAmount(result.costReceived, 'EUR'), verdict, formatAmount(result.costSent, 'GBP'), formatRate(result.yourRate), formatAmount(result.midReceived, 'EUR')])
    .toEqual(['58.00', '2.50%. Typical retail', '50.00', '1.1310', '2,320.00']);
  expect(post.content).toContain(`- **Hidden fee:** ${formatAmount(result.costReceived, 'EUR')} EUR
- **Under that amount:** ${verdict} (≈ ${formatAmount(result.costSent, 'GBP')} GBP)
- **Rate you got:** ${formatRate(result.yourRate)}
- **Should have been:** ${formatAmount(result.midReceived, 'EUR')} EUR`);

  const total = result.costSent + 15;
  expect(post.content).toContain(`**${total.toFixed(0)} GBP in total**`);
  expect(post.content).toContain(`about ${(total / 2015 * 100).toFixed(1)}%`);

  const less = checkFee({ midRate: 1.16, sent: 2000, received: 2242 });
  expect(post.content).toContain(
    `${formatAmount(less.costReceived, 'EUR')} EUR, or ${less.marginPct.toFixed(2)}%, and call it "${feeBand(less.marginPct)}"`);
});

test('the bands in the guide are the Fee Checker\'s', () => {
  const bands = [['Under 1%', 0, 0.99], ['1% to just under 3%', 1, 2.99], ['3% to just under 5%', 3, 4.99], ['5% or more', 5, 50]];
  bands.forEach(([text, low, high]) => {
    expect(feeBand(low)).toBe(feeBand(high));
    expect(post.content).toContain(`- **${text}:** ${feeBand(low)}`);
  });
});

test('the example works in the Fee Checker, which links to the guide', async () => {
  open('/fee-checker');
  await screen.findByText('Enter both amounts to see the fee.');
  pick('sent-currency', 'GBP');
  type('You sent', '2000');
  type('They received', '2262');
  await waitFor(() => expect(document.querySelector('.fee-main')).toHaveTextContent('Hidden fee58.00 EUR2.50%. Typical retail (≈ 50.00 GBP)'));
  expect(document.querySelector('.fee-card')).toHaveTextContent('Mid-market rate1.1600Rate you got1.1310Should have been2,320.00 EURArrived2,262.00 EUR');
  fireEvent.click(screen.getByRole('link', { name: post.title }));
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(post.title);
});
