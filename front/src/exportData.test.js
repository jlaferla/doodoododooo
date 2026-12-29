import currencyMapping from './currencyMapping.json';
import { EXPORT_HEADERS, buildExportRows, toCSV, toJSONRates } from './exportData';

// Units of each currency per 1 USD
const rates = { USD: 1, EUR: 0.8, JPY: 160, KWD: 0.3, CLF: 0.02, ALL: 90, AUD: 1.5, ANG: 1.79, CNH: 7.2 };
const build = (codes, opts = {}) => buildExportRows({ codes, rates, base: 'USD', amount: '100', margin: '0', ...opts });

test('headers are in the agreed order', () => {
  expect(EXPORT_HEADERS).toEqual([
    'Alpha Code', 'Numeric Code', 'Minor Unit', 'Currency', 'Location',
    'Rate', 'Converted Amount', 'Margined Rate', 'Margined Amount',
  ]);
});

test('amounts use the minor unit of each currency, with a margin', () => {
  // amount 1234.5, margin 2%
  expect(build(['USD', 'JPY', 'KWD', 'CLF'], { amount: '1234.5', margin: '2' })).toEqual([
    // 1234.5 * 1.02 = 1259.19
    ['USD', '840', 2, 'United States dollar', 'United States', '1.0000', '1234.50', '1.0200', '1259.19'],
    // 1234.5 * 160 = 197520; * 1.02 = 201470.4 → 201470
    ['JPY', '392', 0, 'Japanese yen', 'Japan', '160.0000', '197520', '163.2000', '201470'],
    // 1234.5 * 0.3 = 370.35; * 1.02 = 377.757
    ['KWD', '414', 3, 'Kuwaiti dinar', 'Kuwait', '0.3000', '370.350', '0.3060', '377.757'],
    // 1234.5 * 0.02 = 24.69; * 1.02 = 25.1838
    ['CLF', '990', 4, 'Unidad de Fomento', 'Chile', '0.0200', '24.6900', '0.0204', '25.1838'],
  ]);
});

test('cross rate from a base other than USD', () => {
  // EUR → JPY: 160 / 0.8 = 200; 10 * 200 = 2000; 5% margin: 210 and 2100
  // EUR → EUR: 1; 10; 5% margin: 1.05 and 10.50
  const rows = build(['EUR', 'JPY'], { base: 'EUR', amount: '10', margin: '5' });
  expect(rows.map(r => r.slice(5))).toEqual([
    ['1.0000', '10.00', '1.0500', '10.50'],
    ['200.0000', '2000', '210.0000', '2100'],
  ]);
});

test('row order follows the codes given', () => {
  expect(build(['JPY', 'AUD', 'EUR']).map(r => r[0])).toEqual(['JPY', 'AUD', 'EUR']);
});

test('numeric codes keep their leading zeros in every format', () => {
  const rows = build(['ALL', 'AUD']);
  expect(toCSV(rows)).toContain('ALL,008,2,');
  expect(toCSV(rows)).toContain('AUD,036,2,');
  expect(toJSONRates(rows).map(r => r.numeric_code)).toEqual(['008', '036']);
});

test('every numeric code is three digits, or null where ISO has none', () => {
  const rows = build(Object.keys(currencyMapping));
  expect(rows.filter(r => r[1] === null).map(r => r[0]).sort())
    .toEqual(['CNH', 'FOK', 'GGP', 'IMP', 'JEP', 'KID', 'TVD']);
  rows.filter(r => r[1] !== null).forEach(r => expect(r[1]).toMatch(/^\d{3}$/));
});

test('a missing numeric code is blank in CSV, null in JSON', () => {
  const rows = build(['CNH']);
  expect(toCSV(rows)).toContain('CNH,,2,Chinese renminbi (offshore),');
  expect(toJSONRates(rows)[0].numeric_code).toBeNull();
});

test('a currency missing from the mapping gets no invented details', () => {
  const rows = buildExportRows({ codes: ['QQQ'], rates: { USD: 1, QQQ: 2 }, base: 'USD', amount: '3', margin: '0' });
  expect(rows).toEqual([['QQQ', null, null, '', '', '2.0000', '6.00', '2.0000', '6.00']]);
});

test('CSV quotes fields with commas, quotes and line breaks', () => {
  // 100 * 1.79 = 179
  expect(toCSV(build(['ANG']))).toBe(
    '\uFEFFAlpha Code,Numeric Code,Minor Unit,Currency,Location,Rate,Converted Amount,Margined Rate,Margined Amount\r\n' +
    'ANG,532,2,Netherlands Antillean guilder,"Curaçao, Sint Maarten",1.7900,179.00,1.7900,179.00'
  );
  expect(toCSV([['a "b"', 'c\nd', 'e']])).toMatch(/\r\n"a ""b""","c\nd",e$/);
});

test('JSON keeps the existing keys and adds numeric_code and minor_unit', () => {
  expect(toJSONRates(build(['JPY']))).toEqual([{
    currency_code: 'JPY', numeric_code: '392', minor_unit: 0, currency: 'Japanese yen', location: 'Japan',
    rate: '160.0000', converted_amount: '16000', margined_rate: '160.0000', margined_amount: '16000',
  }]);
});

test('small rates get 6 decimals, and are never written as zero', () => {
  // 1 / 25,400 = 0.00003937; 1 / 1,400,000 = 0.000000714; margin 10%
  const rows = buildExportRows({ codes: ['USD', 'EUR'], rates: { USD: 1, EUR: 25400 }, base: 'EUR', amount: '1000000', margin: '10' });
  expect(rows.map(r => r.slice(5))).toEqual([
    ['0.000039', '39.37', '0.000043', '43.31'],
    ['1.0000', '1000000.00', '1.1000', '1100000.00'],
  ]);
  const tiny = buildExportRows({ codes: ['USD'], rates: { USD: 1, IRR: 1400000 }, base: 'IRR', amount: '1', margin: '0' });
  expect(tiny[0][5]).toBe('0.000000714');
});
