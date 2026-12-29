import {
  checkFee, cleanPastedAmount, crossRate, describeChange, describeFee, feeBand, formatAmount, formatDate, formatRate, inputWidth, matchesCurrency, plainRate,
  sortCodes, withCommas, withMargin,
} from './fx';

// Units of each currency per 1 USD
const rates = { USD: 1, EUR: 0.8, GBP: 0.75, JPY: 160, KWD: 0.3, CLF: 0.02, VND: 25400, AED: 3.6725 };

describe('formatRate', () => {
  test.each([
    [0.92, '0.9200'],
    [156.3, '156.3000'],
    [17750.5, '17,750.5000'],
    [1, '1.0000'],
    [0.01, '0.0100'],
    [0.0099, '0.009900'],
    [1 / 25400, '0.000039'],          // 0.00003937…
    [0.000001, '0.000001'],
    [0.0000005, '0.000001'],          // rounds up
    [0.00000049, '<0.000001'],        // would round to zero
    [7.1e-9, '<0.000001'],
    [0, '0.0000'],
    [null, '—'], [undefined, '—'], [NaN, '—'], [Infinity, '—'],
  ])('%p shows as %p', (rate, text) => expect(formatRate(rate)).toBe(text));
});

describe('plainRate, for exports', () => {
  test.each([
    [17750.5, '17750.5000'],
    [0.01, '0.0100'],
    [1 / 25400, '0.000039'],
    [0.000000714, '0.000000714'],     // below 6 decimals: still not zero, no exponent
    [7.1e-9, '0.00000000710'],
    [0, '0.0000'],
  ])('%p is written as %p', (rate, text) => expect(plainRate(rate)).toBe(text));
});

test('amounts use the minor unit of their currency', () => {
  expect(formatAmount(1234.567, 'USD')).toBe('1,234.57');
  expect(formatAmount(1234.567, 'JPY')).toBe('1,235');
  expect(formatAmount(1234.5678, 'KWD')).toBe('1,234.568');
  expect(formatAmount(1.23456, 'CLF')).toBe('1.2346');
  expect(formatAmount(null, 'USD')).toBe('—');
});

test('dates are shown in UTC', () => {
  expect(formatDate('Tue, 29 Dec 2026 00:00:01 +0000')).toBe('29 Dec 2026');
  expect(formatDate('rubbish')).toBe('');
});

test('conversion, cross rate and margin', () => {
  expect(crossRate(rates, 'USD', 'JPY')).toBe(160);
  // EUR → JPY: 160 / 0.8
  expect(crossRate(rates, 'EUR', 'JPY')).toBeCloseTo(200, 10);
  // JPY → KWD: 0.3 / 160
  expect(crossRate(rates, 'JPY', 'KWD')).toBeCloseTo(0.001875, 12);
  expect(crossRate(rates, 'VND', 'VND')).toBe(1);
  expect(crossRate(rates, 'USD', 'XXX')).toBeNull();
  expect(crossRate(undefined, 'USD', 'EUR')).toBeNull();
  // The margin is added: 1,000 USD → 160,000 JPY → + 2.5% = 164,000
  expect(withMargin(1000 * 160, 2.5)).toBeCloseTo(164000, 6);
});

describe('checkFee', () => {
  test('USD to EUR', () => {
    // 1,000 × 0.8 = 800 at mid-market; 776 arrived: 24 EUR short, 3%, or 30 USD
    const fee = checkFee({ midRate: 0.8, sent: 1000, received: 776 });
    expect(fee.midReceived).toBeCloseTo(800, 10);
    expect(fee.yourRate).toBeCloseTo(0.776, 10);
    expect(fee.costReceived).toBeCloseTo(24, 10);
    expect(fee.costSent).toBeCloseTo(30, 10);
    expect(fee.marginPct).toBeCloseTo(3, 10);
  });
  test('cross rate, EUR to JPY', () => {
    // 50 × 200 = 10,000; 9,500 arrived: 500 JPY short, 5%, or 2.50 EUR
    const fee = checkFee({ midRate: crossRate(rates, 'EUR', 'JPY'), sent: 50, received: 9500 });
    expect(fee.costReceived).toBeCloseTo(500, 8);
    expect(fee.costSent).toBeCloseTo(2.5, 8);
    expect(fee.marginPct).toBeCloseTo(5, 8);
  });
  test('better than mid-market, USD to KWD', () => {
    // 100 × 0.3 = 30; 30.3 arrived: 0.300 KWD ahead, 1%
    const fee = checkFee({ midRate: 0.3, sent: 100, received: 30.3 });
    expect(fee.costReceived).toBeCloseTo(-0.3, 10);
    expect(fee.marginPct).toBeCloseTo(-1, 10);
  });
  test('nothing until both amounts are above zero', () => {
    [[NaN, 5], [5, NaN], [0, 5], [5, 0]].forEach(([sent, received]) =>
      expect(checkFee({ midRate: 1, sent, received })).toBeNull());
    expect(checkFee({ midRate: null, sent: 1, received: 1 })).toBeNull();
  });
  test('bands', () => {
    expect([-0.1, 0, 0.99, 1, 2.99, 3, 4.99, 5, 50].map(feeBand)).toEqual([
      'Favourable', 'Excellent', 'Excellent', 'Typical retail', 'Typical retail',
      'Above average', 'Above average', 'Expensive', 'Expensive',
    ]);
  });
});

describe('sortCodes', () => {
  const codes = ['JPY', 'CLF', 'EUR', 'GBP', 'USD', 'AED'];
  const by = (sortBy, order = 'asc') => sortCodes(codes, { sortBy, order, rates }).join(' ');
  test('most used first, then A to Z', () => expect(by('popular')).toBe('USD EUR GBP AED CLF JPY'));
  test('code', () => {
    expect(by('code')).toBe('AED CLF EUR GBP JPY USD');
    expect(by('code', 'desc')).toBe('USD JPY GBP EUR CLF AED');
  });
  // 392 JPY, 784 AED, 826 GBP, 840 USD, 978 EUR, 990 CLF
  test('numeric code', () => expect(by('numericCode')).toBe('JPY AED GBP USD EUR CLF'));
  // Euro, Japanese yen, Pound sterling, UAE dirham, Unidad de Fomento, US dollar
  test('name', () => expect(by('currency')).toBe('EUR JPY GBP AED CLF USD'));
  // Chile, European Union, Japan, United Arab Emirates, United Kingdom, United States
  test('location', () => expect(by('location')).toBe('CLF EUR JPY AED GBP USD'));
  test('rate', () => {
    expect(by('rate')).toBe('CLF GBP EUR USD AED JPY');
    expect(by('rate', 'desc')).toBe('JPY AED USD EUR GBP CLF');
  });
});

test('search covers code, name, place, number and aliases', () => {
  expect(matchesCurrency('AED', 'dirham')).toBe(true);
  expect(matchesCurrency('AED', '784')).toBe(true);
  expect(matchesCurrency('USD', 'us dollar')).toBe(true);
  expect(matchesCurrency('USD', 'United States')).toBe(true);
  expect(matchesCurrency('EUR', 'Germany')).toBe(true);
  expect(matchesCurrency('GBP', 'yen')).toBe(false);
});

test('pasted and typed amounts', () => {
  expect(cleanPastedAmount('$1,234.50', 2)).toBe('1234.50');
  expect(cleanPastedAmount('USD 1 000.999', 2)).toBe('1000.99');
  expect(cleanPastedAmount('99.9', 0)).toBe('99');
  expect(cleanPastedAmount('1234567890123', 2)).toBeNull(); // over 12 digits
  expect(cleanPastedAmount('abc', 2)).toBeNull();
  expect(withCommas('1234567.5')).toBe('1,234,567.5');
});

test('describeFee words the result', () => {
  const about = (sent, received, code = 'EUR') => describeFee(checkFee({ midRate: 0.8, sent, received }), code);
  // 1,000 × 0.8 = 800
  expect(about(1000, 776)).toMatchObject({ heading: 'Hidden fee', verdict: '3.00%. Above average', isCost: true });
  expect(about(1000, 800)).toEqual({ heading: 'Hidden fee', verdict: '0.00%. Excellent', amount: 0, isCost: false });
  expect(about(1000, 808)).toMatchObject({ heading: 'Better than mid-market by', verdict: '1.00% in your favour' });
  // 0.03 × 0.8 = 0.024; 0.028 arrived: 0.004 ahead shows as 0.00
  expect(about(0.03, 0.028)).toEqual({ heading: 'No hidden fee', verdict: '16.67% in your favour', amount: 0, isCost: false });
  // 100,000 × 0.8 = 80,000; a tenth of a cent more is 0.00%
  expect(about(100000, 80000.001)).toMatchObject({ heading: 'No hidden fee', verdict: 'Slightly in your favour' });
  // The same half-unit rule in yen, which has no decimals
  expect(about(1000, 800.4, 'JPY').heading).toBe('No hidden fee');
  expect(about(1000, 801, 'JPY').heading).toBe('Better than mid-market by');
});

describe('describeChange', () => {
  const say = points => describeChange({
    points: points.map(([date, rate]) => ({ date, rate })),
    from: 'USD', to: 'GBP', start: '2026-09-01', end: '2026-12-01', ago: '3 months ago',
  });
  test.each([
    ['full period', [['2026-09-01', 0.8], ['2026-12-01', 0.84]], 'USD buys 5.0% more GBP than 3 months ago.'],
    ['starts after a long weekend', [['2026-09-05', 0.8], ['2026-11-30', 0.76]], 'USD buys 5.0% less GBP than 3 months ago.'],
    ['starts late', [['2026-10-20', 0.8], ['2026-12-01', 0.84]], 'USD buys 5.0% more GBP since 20 Oct 2026.'],
    ['flat', [['2026-09-01', 0.8], ['2026-12-01', 0.8]], 'About the same as 3 months ago.'],
    ['flat and late', [['2026-10-20', 0.8], ['2026-12-01', 0.8]], 'About the same since 20 Oct 2026.'],
    ['one point', [['2026-12-01', 0.8]], ''],
    ['ended', [['2026-09-01', 0.8], ['2026-10-30', 0.9]], 'Past rates for USD to GBP end on 30 Oct 2026.'],
  ])('%s', (name, points, text) => expect(say(points)).toBe(text));
});

test('inputWidth grows with the digits, less so for separators', () => {
  // 12 × 0.68 + 3 × 0.32
  expect(inputWidth('999,999,999,999')).toBeCloseTo(9.12, 2);
  expect(inputWidth('')).toBe(0);
});
