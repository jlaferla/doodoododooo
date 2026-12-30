// src/pages/CurrencyDetail.js — rate history for a pair, and facts about the currency
import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import CurrencyDropdown from '../CurrencyDropdown';
import { later, track } from '../analytics';
import RateChart, { chartShape } from '../RateChart';
import currencyMapping from '../currencyMapping.json';
import {
  CHARTED, POPULAR, clipDecimals, crossRate, currencyName, currencyNameInline, describeChange, formatAmount, formatDate, formatInputAmount, formatRate,
  historyPoints, minorUnits, pairFrom, plainDashes, priorityFirst, sourcesDiffer,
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
  const start = isoDay(days);
  const end   = isoDay(0);
  let rows;
  try {
    rows = await getJSON(`https://api.frankfurter.dev/v2/rates?base=${from}&quotes=${to}&from=${start}&to=${end}`);
  } catch (error) {
    // The source has nothing for this pair and period, or no longer knows one of the currencies
    if (error.status === 404 || error.status === 422) return [];
    throw error;
  }
  return historyPoints(rows, { from, to, start, end });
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
            <a href={article.url} target="_blank" rel="noopener noreferrer">{plainDashes(article.title)}</a>
            <span className="muted small">{plainDashes(article.source)} · {timeAgo(article.publishedAt)}</span>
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
        {points?.length !== 1 && <Stat label="Change" value={points ? `${change >= 0.005 ? '+' : ''}${change.toFixed(2).replace(/^-0\.00$/, '0.00')}%` : '-'} note={points ? `since ${day(0)}` : '\u00a0'} />}
        <Stat label="Best day to send" value={formatRate(high)} note={points ? (moves || points.length === 1 ? day(highAt) : 'the same every day') : '\u00a0'} />
        <Stat label="Worst day to send" value={formatRate(low)} note={points ? (moves || points.length === 1 ? day(lowAt) : 'the same every day') : '\u00a0'} />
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

function History({ history, period, onPeriod, from, to, amount, picked, onPick, liveRate }) {
  const [hover, setHover] = useState(null);
  const points = history.data?.length ? history.data : null;
  const none   = history.status === 'ready' && !points;
  const num    = parseFloat(amount) || 0;

  const blank = history.status === 'loading' ? '\u00a0' : '';
  let readout = { day: history.status === 'loading' ? 'Loading rates…' : 'Rate history', value: blank, note: blank };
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
      hint: index === last && last > 0,
      note: index === last ? (last > 0 ? 'Move along the chart to compare another day' : 'This is the only rate in this period')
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
          <p className={readout.hint ? 'cd-hint' : undefined}>{readout.note}</p>
        </div>
        <div className="cd-periods" role="group" aria-label="Chart period">
          {PERIODS.map(p => (
            <button key={p.label} type="button" aria-pressed={p === period} aria-label={p.title} onClick={() => onPeriod(p)}>{p.label}</button>
          ))}
        </div>
      </div>
      {points && sourcesDiffer(points, liveRate, isoDay(0)) && (
        <p className="cd-differs">
          The chart and the rate at the top come from different sources, and they disagree. The chart’s latest rate is
          1 {from} = {formatRate(points[points.length - 1].rate)} {to}.
          Use the chart for the trend, not the exact rate.
        </p>
      )}
      <div className="cd-chart">
        {points && (
          <RateChart points={points} index={index} onHover={setHover} onPick={onPick}
            dayText={`${readout.day}: ${readout.value}`}
            summary={`Line chart of ${from} to ${to}, ${period.title.toLowerCase()}. From ${formatRate(points[0].rate)} on ${formatDate(points[0].date)} to ${formatRate(points[points.length - 1].rate)} on ${formatDate(points[points.length - 1].date)}.`} />
        )}
        {history.status === 'loading' && <div className="chart-plot is-empty" role="status">Loading chart…</div>}
        {none && (
          <p className="status">
            There are no past rates for {from} to {to} in the {period.title.toLowerCase()}. Our source for past rates may no longer
            cover one of these currencies.
          </p>
        )}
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
  const points  = history.data?.length ? history.data : null;

  useEffect(() => later(() => track('chart_view', { from, to })), [from, to]);

  // A chosen day belongs to one pair and period
  useEffect(() => { setPicked(null); }, [from, to, period]);
  useEffect(() => { setAmount(a => clipDecimals(a, minorUnits(from))); }, [from]);

  // Today's rate from the main source; the last charted rate if that can't be reached
  const liveRate = crossRate(live.data?.conversion_rates, from, to);
  const now     = liveRate ?? (live.status !== 'loading' && points ? points[points.length - 1].rate : null);
  const noLive  = live.status !== 'loading' && liveRate === null; // then the converter and Fee Checker can't help either
  const waiting = live.status === 'loading' || (history.status === 'loading' && supported);

  const changePeriod = p => {
    setPeriod(p);
    if (p !== period) track('chart_period', { period: p.label });
  };

  const nothing = live.status === 'error' && (!supported || (!points && history.status !== 'loading'));

  const story = () => {
    if (!supported && now === null) return waiting ? '\u00a0' : '';
    if (!supported) return `We have today’s rate for ${currencyNameInline(from)} to ${currencyNameInline(to)}, but no chart.`;
    if (!points) return history.status === 'loading' ? '\u00a0' : '';
    return describeChange({ points, from, to, start: isoDay(period.days), end: isoDay(0), ago: period.ago });
  };

  const lead = [story(), noLive && now !== null && 'This rate comes from the chart source.'].filter(Boolean).join(' ');

  const chartedTo   = priorityFirst(CHARTED.filter(c => c !== from), POPULAR);
  const chartedFrom = priorityFirst(CHARTED.filter(c => c !== to), POPULAR);
  const uncharted   = CHARTED.includes(to) ? from : to;

  return (
    <>
      <Band title={`${currencyName(from)} to ${currencyNameInline(to)}`}
        big={<BigLine parts={now !== null ? [`1 ${from}`, 'buys', `${formatRate(now)} ${to}`] : waiting ? ['Loading rates…'] : [from, `to ${to}`]} loading={now === null && waiting} />}>
        {lead && <p className="band-lead cd-story">{lead}</p>}
        <div className="fields convert-fields">
          <Field id="from" label="From" className="pick">
            <CurrencyDropdown id="from" value={from} codes={chartedFrom}
              onChange={c => navigate(`/currency/${to}`, { replace: true, state: { base: c } })} />
          </Field>
          <SwapButton onClick={() => navigate(`/currency/${from}`, { state: { base: to, swapped: true } })} />
          <Field id="to" label="To" className="pick">
            <CurrencyDropdown id="to" value={to} codes={chartedTo}
              onChange={c => navigate(`/currency/${c}`, { state: { base: from } })} />
          </Field>
          <Field id="amount" label="Amount to compare" className="amount cd-amount">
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
            <History history={history} period={period} onPeriod={changePeriod} from={from} to={to} amount={amount} picked={picked} onPick={setPicked} liveRate={liveRate} />
            {(points || history.status === 'loading') && <Glance points={points} period={period} />}
          </>
        ) : (
          <section className="card cd-unsupported">
            <h2>Historical data not available</h2>
            <p>We don’t have a chart for {currencyName(uncharted)} ({uncharted}).</p>
          </section>
        )}
        <Facts code={to} meta={meta} />
        <News code={to} />
        {!noLive && <div className="cd-actions">
          <Link className="btn" to={`/?from=${from}&to=${to}&amount=${amount || 1000}`}>Convert an amount</Link>
          <Link className="btn-line" to="/fee-checker">Check a fee</Link>
        </div>}
        {supported && <p className="muted small cd-source">
          Charts use{' '}
          <a href="https://frankfurter.dev" target="_blank" rel="noopener noreferrer">Frankfurter</a>,
          {' '}which blends the official daily rates published by central banks and other official sources. They are for reference, not transaction pricing.
        </p>}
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

  const from = pairFrom(to, state);

  return <Pair to={to} from={from} meta={meta} supported={CHARTED.includes(to) && CHARTED.includes(from)} />;
}
