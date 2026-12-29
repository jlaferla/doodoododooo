// src/exportData.js — builds the rows and file contents for the /rates exports
import currencyMapping from './currencyMapping.json';
import { plainRate } from './fx';

const COLUMNS = [
  { header: 'Alpha Code',       key: 'currency_code' }, // key kept as is for existing readers of the JSON
  { header: 'Numeric Code',     key: 'numeric_code' },
  { header: 'Minor Unit',       key: 'minor_unit' },
  { header: 'Currency',         key: 'currency' },
  { header: 'Location',         key: 'location' },
  { header: 'Rate',             key: 'rate' },
  { header: 'Converted Amount', key: 'converted_amount' },
  { header: 'Margined Rate',    key: 'margined_rate' },
  { header: 'Margined Amount',  key: 'margined_amount' },
];

export const EXPORT_HEADERS = COLUMNS.map(c => c.header);

// One row per code, in the order given. A missing numeric code or minor unit is null.
export function buildExportRows({ codes, rates, base, amount, margin }) {
  const numAmount = parseFloat(amount) || 0;
  const factor    = 1 + (parseFloat(margin) || 0) / 100;
  return codes.map(code => {
    const meta      = currencyMapping[code] || {};
    const rate      = code === base ? 1 : (rates[code] || 0) / rates[base];
    const converted = rate * numAmount;
    const minorUnit = meta.minorUnits ?? null;
    const decimals  = minorUnit ?? 2;
    return [
      code, meta.numericCode || null, minorUnit, meta.currency || '', meta.location || '',
      plainRate(rate), converted.toFixed(decimals), plainRate(rate * factor), (converted * factor).toFixed(decimals),
    ];
  });
}

// RFC 4180: quote a field that holds a comma, quote or line break, and double its quotes
const csvField = value => {
  const s = String(value ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// The leading byte order mark makes Excel read the file as UTF-8
export const toCSV = rows =>
  '\uFEFF' + [EXPORT_HEADERS, ...rows].map(r => r.map(csvField).join(',')).join('\r\n');

export const toJSONRates = rows =>
  rows.map(r => Object.fromEntries(COLUMNS.map((c, i) => [c.key, r[i]])));

export function download(name, type, text) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
