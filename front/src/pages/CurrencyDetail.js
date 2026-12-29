// src/pages/CurrencyDetail.js — rate history for a pair, and facts about the currency
import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import CurrencyDropdown from '../CurrencyDropdown';
import RateChart, { chartShape } from '../RateChart';
import currencyMapping from '../currencyMapping.json';
import {
  CHARTED, clipDecimals, crossRate, currencyName, currencyNameInline, formatAmount, formatDate, formatInputAmount, formatRate,
  minorUnits,
} from '../fx';
import { AmountInput, Band, BigLine, Field, LoadError, SwapButton } from '../ui';
import { getJSON, useLoad, useRates } from '../useLoad';
import './CurrencyDetail.css';

const PERIODS = [
  { label: '7D', days: 7,   title: 'Last 7 days',   ago: 'a week ago' },
  { label: '1M', days: 30,  title: 'Last month',    ago: 'a month ago' },
  { label: '3M', days: 90,  title: 'Last 3 months', ago: '3 months ago' },
  { label: '6M', days: 180, title: 'Last 6 months', ago: '6 months ago' },
  { label: '1Y', days: 365, title: 'Last year',     ago: 'a year ago' },
];
const NEWS_MAX_AGE = 7 * 24 * 3600 * 1000;

const isoDay = daysAgo => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);

async function getHistory(from, to, days) {
  const json = await getJSON(`https://api.frankfurter.dev/v1/${isoDay(days)}..${isoDay(0)}?base=${from}&symbols=${to}`);
  const points = Object.entries(json?.rates || {})
    .map(([date, rates]) => ({ date, rate: rates?.[to] }))
    .filter(p => typeof p.rate === 'number' && p.rate > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!points.length) throw new Error('No history in the reply');
  return points;
}

function timeAgo(iso) {
  const diff = (Date.now() - new Date(iso)) / 1000;
  if (diff < 3600)  return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function News({ code }) {
  const { data } = useLoad(`news-${code}`, () =>
    getJSON(`https://raw.githubusercontent.com/jlaferla/doodoododooo/master/front/public/news/${code}.json`));
  // Old news is worse than none
  if (!data?.articles?.length || !(Date.now() - new Date(data.fetchedAt) < NEWS_MAX_AGE)) return null;
  return (
    <section className="cd-news">
      <h2>Latest news</h2>
      <p className="muted small">Updated {formatDate(data.fetchedAt)}</p>
      <ul>
        {data.articles.map((article, i) => (
          <li key={i}>
            <a href={article.url} target="_blank" rel="noopener noreferrer">{article.title}</a>
            <span className="muted small">{article.source} · {timeAgo(article.publishedAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const Stat = ({ label, value, note }) => (
  <div className="cd-stat"><dt>{label}</dt><dd className="cd-stat-value" style={{ '--len': value.length }}>{value}</dd><dd className="cd-stat-note">{note}</dd></div>
);

function Glance({ points, period }) {
  const { high, low, highAt, lowAt, moves } = points ? chartShape(points) : {};
  const day = i => formatDate(points[i].date);
  const change  = points && (points[points.length - 1].rate / points[0].rate - 1) * 100;
  const average = points && points.reduce((sum, p) => sum + p.rate, 0) / points.length;
  return (
    <section className="cd-glance">
      <h2>{period.title} at a glance</h2>
      <dl className="cd-stats">
        <Stat label="Change" value={points ? `${change >= 0.005 ? '+' : ''}${change.toFixed(2).replace(/^-0\.00$/, '0.00')}%` : '—'} note={points ? `since ${day(0)}` : '\u00a0'} />
        <Stat label="Best day to send" value={formatRate(high)} note={points ? (moves ? day(highAt) : 'the same every day') : '\u00a0'} />
        <Stat label="Worst day to send" value={formatRate(low)} note={points ? (moves ? day(lowAt) : 'the same every day') : '\u00a0'} />
        <Stat label="Average" value={formatRate(average)} note={points ? `over ${points.length} ${points.length === 1 ? 'rate' : 'rates'}` : '\u00a0'} />
      </dl>
    </section>
  );
}

function Facts({ code, meta }) {
  const facts = [
    ['Currency', meta.currency],
    ['Letter code', code],
    ['Numeric code', meta.numericCode],
    ['Minor unit', meta.minorUnits === undefined ? '' : ['No decimals', '1 decimal'][meta.minorUnits] || `${meta.minorUnits} decimals`],
    ['Region', meta.location],
    ['Symbol', meta.symbol],
    ['Central bank', meta.centralBank],
  ].filter(([, value]) => value);
  return (
    <section>
      <h2>About {code}</h2>
      <dl className="cd-facts">
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  );
}

function History({ history, period, onPeriod, from, to, amount, picked, onPick }) {
  const [hover, setHover] = useState(null);
  const points = history.data;
  const num    = parseFloat(amount) || 0;

  const blank = history.status === 'error' ? '' : '\u00a0';
  let readout = { day: history.status === 'error' ? 'Rate history' : 'Loading rates…', value: blank, note: blank };
  let index = 0;
  if (points) {
    const last  = points.length - 1;
    index       = Math.min(hover ?? picked ?? last, last);
    const day   = formatDate(points[index].date);
    const value = num * points[index].rate;
    const gap   = value - num * points[last].rate;
    const latest = points[last].date === isoDay(0) ? 'today' : `on ${formatDate(points[last].date)}`;
    readout = {
      day: index === last ? `${latest === 'today' ? 'Today' : 'Latest'}, ${day}` : day,
      value: `${formatInputAmount(num)} ${from} = ${formatAmount(value, to)} ${to}`,
      note: index === last ? 'Move along the chart to compare another day'
        : Math.abs(gap) < 0.5 / 10 ** minorUnits(to) ? `The same as ${latest}`
        : `${formatAmount(Math.abs(gap), to)} ${to} ${gap > 0 ? 'more' : 'less'} than ${latest}`,
    };
  }

  return (
    <section className="cd-history" aria-label="Rate history">
      <div className="cd-history-top">
        <div className="cd-readout">
          <p className="muted">{readout.day}</p>
          <p className="cd-readout-value" style={{ '--len': readout.value.length }}>{readout.value}</p>
          <p>{readout.note}</p>
        </div>
        <div className="cd-periods" role="group" aria-label="Chart period">
          {PERIODS.map(p => (
            <button key={p.label} type="button" aria-pressed={p === period} aria-label={p.title} onClick={() => onPeriod(p)}>{p.label}</button>
          ))}
        </div>
      </div>
      <div className="cd-chart">
        {points && (
          <RateChart points={points} index={index} onHover={setHover} onPick={onPick}
            dayText={`${readout.day}: ${readout.value}`}
            summary={`Line chart of ${from} to ${to}, ${period.title.toLowerCase()}. From ${formatRate(points[0].rate)} on ${formatDate(points[0].date)} to ${formatRate(points[points.length - 1].rate)} on ${formatDate(points[points.length - 1].date)}.`} />
        )}
        {history.status === 'loading' && <div className="chart-plot is-empty" role="status">Loading chart…</div>}
        {history.status === 'error' && (
          <LoadError onRetry={history.retry}>We couldn’t load past rates for {from} to {to}. Please try again in a moment.</LoadError>
        )}
      </div>
    </section>
  );
}

function Pair({ to, from, meta, supported }) {
  const navigate = useNavigate();
  const [period, setPeriod] = useState(PERIODS[2]);
  const [amount, setAmount] = useState('1000');
  const [picked, setPicked] = useState(null);

  const live    = useRates();
  const history = useLoad(supported ? `${from}-${to}-${period.label}` : null, () => getHistory(from, to, period.days));
  const points  = history.data;

  // A chosen day belongs to one pair and period
  useEffect(() => { setPicked(null); }, [from, to, period]);
  useEffect(() => { setAmount(a => clipDecimals(a, minorUnits(from))); }, [from]);

  // Today's rate from the main source; the last charted rate if that can't be reached
  const now     = crossRate(live.data?.conversion_rates, from, to) ?? (live.status !== 'loading' && points ? points[points.length - 1].rate : null);
  const waiting = live.status === 'loading' || (history.status === 'loading' && supported);
  const change  = points ? (points[points.length - 1].rate / points[0].rate - 1) * 100 : null;

  const nothing = live.status === 'error' && (!supported || history.status === 'error');

  const story = () => {
    if (!supported) return `We have today’s rate for ${currencyNameInline(from)} to ${currencyNameInline(to)}, but no chart.`;
    if (change === null) return history.status === 'error' ? '' : '\u00a0';
    if (Math.abs(change) < 0.05) return `About the same as ${period.ago}.`;
    return `${from} buys ${Math.abs(change).toFixed(1)}% ${change > 0 ? 'more' : 'less'} ${to} than ${period.ago}.`;
  };

  const chartedTo   = CHARTED.filter(c => c !== from).sort();
  const chartedFrom = CHARTED.filter(c => c !== to).sort();
  const uncharted   = CHARTED.includes(to) ? from : to;

  return (
    <>
      <Band title={`${currencyName(from)} to ${currencyNameInline(to)}`}
        big={<BigLine parts={now !== null ? [`1 ${from}`, 'buys', `${formatRate(now)} ${to}`] : waiting ? ['Loading rates…'] : [from, `to ${to}`]} loading={now === null && waiting} />}>
        {story() && <p className="band-lead cd-story">{story()}</p>}
        <div className="fields">
          <Field id="from" label="From" className="cd-pick">
            <CurrencyDropdown id="from" value={from} codes={chartedFrom}
              onChange={c => navigate(`/currency/${to}`, { replace: true, state: { base: c } })} />
          </Field>
          <SwapButton onClick={() => navigate(`/currency/${from}`, { state: { base: to, swapped: true } })} />
          <Field id="to" label="To" className="cd-pick">
            <CurrencyDropdown id="to" value={to} codes={chartedTo}
              onChange={c => navigate(`/currency/${c}`, { state: { base: from } })} />
          </Field>
          <Field id="amount" label="Amount to compare" className="cd-amount">
            <AmountInput id="amount" value={amount} onChange={setAmount} dp={minorUnits(from)} />
          </Field>
        </div>
      </Band>

      <main className="page">
        {nothing && (
          <LoadError onRetry={() => { live.retry(); history.retry(); }}>We couldn’t load the rates for {from} to {to}. Check your connection, or try again in a moment.</LoadError>
        )}
        {supported ? !nothing && (
          <>
            <History history={history} period={period} onPeriod={setPeriod} from={from} to={to} amount={amount} picked={picked} onPick={setPicked} />
            {history.status !== 'error' && <Glance points={points} period={period} />}
          </>
        ) : (
          <section className="card cd-unsupported">
            <h2>Historical data not available</h2>
            <p>{currencyName(uncharted)} ({uncharted}) is not covered by our historical data source.</p>
            <p>We're working on expanding coverage.</p>
          </section>
        )}
        <Facts code={to} meta={meta} />
        <News code={to} />
        <div className="cd-actions">
          <Link className="btn" to={`/?from=${from}&to=${to}&amount=${amount || 1000}`}>Convert an amount</Link>
          <Link className="btn-line" to="/fee-checker">Check a fee</Link>
        </div>
        <p className="muted small cd-source">
          Historical data via{' '}
          <a href="https://frankfurter.dev" target="_blank" rel="noopener noreferrer">Frankfurter</a>
          {' '}·{' '}
          <a href="https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html" target="_blank" rel="noopener noreferrer">ECB reference rates</a>.
          {' '}ECB reference rates are official mid-market rates published by the European Central Bank on each business day at ~16:00 CET. They cover ~32 currencies and are intended for reference purposes, not transaction pricing.
        </p>
      </main>
    </>
  );
}

export default function CurrencyDetail() {
  const { code } = useParams();
  const { state } = useLocation();
  const to   = code.toUpperCase();
  const meta = currencyMapping[to];

  if (!meta) {
    return (
      <>
        <Band title="Currency not found" big={<BigLine parts={['We don’t', 'know', 'that', 'currency']} />} />
        <main className="page"><p><Link className="btn" to="/rates">Back to rates</Link></p></main>
      </>
    );
  }

  // The base comes from the page the visitor was on. One we can't chart falls back to US dollars
  // (or euros), unless they asked for it with the swap button.
  const base   = state?.base;
  const usable = base !== to && (CHARTED.includes(base) || (state?.swapped && currencyMapping[base]));
  const from   = usable ? base : to === 'USD' ? 'EUR' : 'USD';

  return <Pair to={to} from={from} meta={meta} supported={CHARTED.includes(to) && CHARTED.includes(from)} />;
}
