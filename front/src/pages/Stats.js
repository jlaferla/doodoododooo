// src/pages/Stats.js — the owner's dashboard. Not linked from anywhere; needs a password.
import React, { useEffect, useState } from 'react';
import { getPost } from '../blogPosts';
import { download } from '../exportData';
import { formatDate } from '../fx';
import {
  DEVICE_NAMES, PAGE_NAMES, PARTNER_NAMES, PERIOD_NAMES, SOURCE_NAMES, TOOL_NAMES,
  canCompare, change, count, dailyVisits, dubaiHour, formatShare, formatTime, headlines, pageTypes, ranked, seconds,
  sentences, share, singlePages, sources, toCSV,
} from '../statsMaths';
import { load, save } from '../storage';
import { Band, BigLine, Field, LoadError } from '../ui';
import { DONT_COUNT } from '../usage';
import { API, useLoad } from '../useLoad';
import './Stats.css';

const PERIODS = [7, 30, 90];
const KEY = 'fxping_stats'; // the password, until the tab is closed

const session = {
  get:   () => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } },
  set:   value => { try { sessionStorage.setItem(KEY, value); } catch { /* asked again next time */ } },
  clear: () => { try { sessionStorage.removeItem(KEY); } catch { /* nothing was kept */ } },
};

async function getStats(days, password) {
  const fail = status => Object.assign(new Error(`Request failed (${status})`), { status });
  if (!/^[\x20-\x7e]+$/.test(password)) throw fail(401); // a browser can't send it, and the server doesn't accept it
  const res = await fetch(`${API}/stats?days=${days}`, { headers: { Authorization: `Bearer ${password}` }, cache: 'no-store' });
  if (!res.ok) throw fail(res.status);
  return res.json();
}

const n = value => value.toLocaleString('en-US');
const plural = (value, word) => `${n(value)} ${word}${value === 1 ? '' : 's'}`;
const arrow = item => (item === 'other' ? 'Other' : item.replace('-', ' → '));

const pageName = page => {
  const [type, rest] = page.split(':');
  return type === 'chart' ? `Chart: ${rest}` : type === 'post' ? getPost(rest)?.title || rest : PAGE_NAMES[type];
};

// A list with a bar behind each number. `names` is an object or a function.
function Bars({ title, rows, names, top = 8, empty = 'None yet.', children }) {
  const shown = rows.slice(0, top);
  const most  = Math.max(...shown.map(row => row.count), 1);
  const name  = item => (typeof names === 'function' ? names(item) : names?.[item]) || (item === 'other' ? 'Other' : item);
  return (
    <section className="st-block">
      <h3>{title}</h3>
      {children}
      {shown.length === 0 ? <p className="muted">{empty}</p> : (
        <ol className="st-bars">
          {shown.map(row => (
            <li key={row.item}>
              <span>{name(row.item)}</span><b>{n(row.count)}</b>
              <i aria-hidden="true" style={{ width: `${(row.count / most) * 100}%` }} />
            </li>
          ))}
        </ol>
      )}
      {rows.length > top && <p className="muted small">and {n(rows.length - top)} more, in the CSV file</p>}
    </section>
  );
}

// Columns with the same numbers in a table underneath. A null value was not counted.
function Columns({ columns, summary, axis, head }) {
  const most = Math.max(...columns.map(c => c.value || 0));
  if (!most) return <p className="muted">No visits in this period.</p>;
  return (
    <div>
      <div className="st-columns" role="img" aria-label={summary}>
        <span className="st-most">{n(most)}</span>
        {columns.map(c => <i key={c.key} className={c.value === null ? 'is-missing' : undefined} style={{ height: `${((c.value || 0) / most) * 100}%` }} />)}
      </div>
      {axis}
      <details>
        <summary>Show as a table</summary>
        <div className="st-scroll" tabIndex={0} role="region" aria-label={`${head[0]} table`}>
          <table className="table">
            <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={i === head.length - 1 ? 'num' : undefined}>{h}</th>)}</tr></thead>
            <tbody>
              {columns.map(c => (
                <tr key={c.key}>
                  {c.labels.map((label, i) => (i ? <td key={i}>{label}</td> : <th key={i} scope="row">{label}</th>))}
                  <td className="num">{c.value === null ? 'Not counted' : n(c.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

// `full` and `before` are the full days and those before them
const Headline = ({ label, value, full, before, moved }) => (
  <div className="st-headline">
    <dt>{label}</dt>
    <dd className="st-value">{value}</dd>
    <dd className="muted small">{before === null ? '\u00a0' : <>{full}, was {before}{moved && <> (<strong>{moved}</strong>)</>}</>}</dd>
  </div>
);

function Headlines({ stats }) {
  const now    = headlines(stats.current);
  const full   = headlines(stats.compare.full);
  const before = canCompare(stats) ? headlines(stats.compare.before) : null;
  const one    = value => (value === null ? '—' : value.toFixed(1));
  // Averages and shares say little before there are enough visits, so only counts get a percentage
  return (
    <dl className="st-headlines">
      <Headline label="Visits" value={n(now.visits)} full={n(full.visits)} before={before && n(before.visits)} moved={before && change(full.visits, before.visits)} />
      <Headline label="Pages per visit" value={one(now.pagesPerVisit)} full={one(full.pagesPerVisit)} before={before && one(before.pagesPerVisit)} />
      <Headline label="Time per visit" value={formatTime(now.timePerVisit)} full={formatTime(full.timePerVisit)} before={before && formatTime(before.timePerVisit)} />
      <Headline label="Visits that used a tool" value={formatShare(now.toolShare)} full={formatShare(full.toolShare)} before={before && formatShare(before.toolShare)} />
      <Headline label="Partner link clicks" value={n(now.partner)} full={n(full.partner)} before={before && n(before.partner)} moved={before && change(full.partner, before.partner)} />
      <Headline label="Clicks per 100 visits" value={one(now.partnerPer100)} full={one(full.partnerPer100)} before={before && one(before.partnerPer100)} />
    </dl>
  );
}

function VisitsChart({ stats }) {
  const days  = dailyVisits(stats);
  const total = days.reduce((all, d) => all + (d.visits || 0), 0);
  const best  = days.reduce((a, b) => ((b.visits || 0) > (a.visits || 0) ? b : a));
  return (
    <section className="st-section">
      <h2>Visits per day</h2>
      {total > 0 && days[0].visits === null && <p className="muted">Counting began on {formatDate(stats.since)}. Striped days were not counted.</p>}
      <Columns head={['Day', 'Visits']}
        summary={`Column chart. ${plural(total, 'visit')} from ${formatDate(stats.from)} to ${formatDate(stats.to)}. Most in one day: ${n(best.visits || 0)}, on ${formatDate(best.day)}.`}
        columns={days.map(({ day, visits }) => ({ key: day, value: visits, labels: [formatDate(day)] }))}
        axis={<p className="st-axis"><span>{formatDate(stats.from)}</span><span>Today so far</span></p>} />
    </section>
  );
}

function TimeTable({ totals }) {
  const rows    = pageTypes(totals);
  const allTime = seconds(totals, 'page');
  const single  = singlePages(totals).slice(0, 8);
  const line = ({ item, views, time }, name) => (
    <tr key={item}>
      <th scope="row">{name}</th>
      <td className="st-share"><i aria-hidden="true" style={{ width: `${(share(time, allTime) || 0) * 100}%` }} /><span>{formatShare(share(time, allTime))}</span></td>
      <td className="num">{formatTime(time)}</td>
      <td className="num">{n(views)}</td>
      <td className="num">{formatTime(share(time, views))}</td>
    </tr>
  );
  const head = first => (
    <thead><tr>
      <th scope="col">{first}</th><th scope="col">Share of time</th><th scope="col" className="num">Time</th>
      <th scope="col" className="num">Views</th><th scope="col" className="num">Per view</th>
    </tr></thead>
  );
  return (
    <section className="st-section">
      <h2>Where time goes</h2>
      <p className="muted">Time counts only while the page is on screen and someone was active in the last 5 minutes.</p>
      {rows.length === 0 ? <p>No pages were opened in this period.</p>
        : <table className="table st-time">{head('Page')}<tbody>{rows.map(row => line(row, PAGE_NAMES[row.item]))}</tbody></table>}
      {single.length > 0 && (
        <table className="table st-time">{head('Single charts and articles')}<tbody>{single.map(row => line(row, pageName(row.item)))}</tbody></table>
      )}
    </section>
  );
}

function Hours({ totals }) {
  const hours = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));
  const [top] = ranked(totals, 'hour');
  const at = hour => `${hour}:00`;
  const summary = top ? `Most visits in one hour of the day: ${n(top.count)}, from ${at(top.item)} UTC, ${at(dubaiHour(top.item))} in Dubai.` : 'No visits yet.';
  return (
    <section className="st-block st-wide">
      <h3>Busiest hours</h3>
      {top && <p className="muted">{summary}</p>}
      <Columns head={['Hour, UTC', 'Hour, Dubai', 'Visits']} summary={`Column chart of visits by the hour they began. ${summary}`}
        columns={hours.map(hour => ({ key: hour, value: count(totals, 'hour', hour), labels: [at(hour), at(dubaiHour(hour))] }))}
        axis={<>
          <p className="st-axis is-hours"><span>00</span><span>06</span><span>12</span><span>18</span><span>UTC</span></p>
          <p className="st-axis is-hours"><span>04</span><span>10</span><span>16</span><span>22</span><span>Dubai</span></p>
        </>} />
    </section>
  );
}

function Dashboard({ stats }) {
  const { current } = stats;
  const said  = sentences(stats);
  const tools = ranked(current, 'visit_tool').filter(row => TOOL_NAMES[row.item]);
  const steps = item => item.split('>').map(type => PAGE_NAMES[type] || 'Other').join(' → ');
  if (!stats.since) return <p className="status">Nothing has been counted yet. Numbers appear here soon after the first visit.</p>;
  return (
    <>
      <section className="st-section">
        <h2>In short</h2>
        {said.length ? <ul className="st-said">{said.map(text => <li key={text}>{text}</li>)}</ul>
          : <p>There have been too few visits in this period to draw conclusions. The numbers so far are below.</p>}
      </section>
      <section className="st-section">
        <h2>The main numbers</h2>
        <p className="muted">
          These are visits, not people: someone who comes back tomorrow counts again.
          {canCompare(stats) ? ` The small figures leave out today: the last ${stats.days} full days, and the ${stats.days} before them.`
            : ` Changes appear once ${2 * stats.days} full days have been counted.`}
        </p>
        <Headlines stats={stats} />
      </section>
      <VisitsChart stats={stats} />
      <TimeTable totals={current} />
      <section className="st-section">
        <h2>What people do</h2>
        <div className="st-grid">
          <Bars title="Visits that used each tool" rows={tools} names={TOOL_NAMES}>
            <p className="muted small">The rates table: search, currency, amount or margin.</p>
          </Bars>
          <Bars title="Pairs converted" rows={ranked(current, 'convert')} names={arrow}>
            <p className="muted small">Each pair counts once per visit.</p>
          </Bars>
          <Bars title="Pairs checked for fees" rows={ranked(current, 'check')} names={arrow} />
          <Bars title="Pairs charted" rows={ranked(current, 'chart')} names={arrow} />
          <Bars title="Fees people found" rows={ranked(current, 'fee_band')} />
          <Bars title="Partner link clicks" rows={ranked(current, 'partner')} names={PARTNER_NAMES} />
          <Bars title="Exports" rows={ranked(current, 'export')} names={item => item.toUpperCase()} />
          <Bars title="Chart periods chosen" rows={ranked(current, 'period')} names={PERIOD_NAMES} />
        </div>
      </section>
      <section className="st-section">
        <h2>How they move</h2>
        <div className="st-grid">
          <Bars title="First page of a visit" rows={ranked(current, 'entry')} names={PAGE_NAMES} />
          <Bars title="Most common next steps" rows={ranked(current, 'step')} names={steps} />
        </div>
      </section>
      <section className="st-section">
        <h2>Where they come from</h2>
        <div className="st-grid">
          <Bars title="Kind of site" rows={sources(current)} names={SOURCE_NAMES} />
          <Bars title="Sites" rows={ranked(current, 'site').filter(row => row.item !== 'direct')} />
          <Bars title="Campaigns" rows={ranked(current, 'campaign')}><p className="muted small">From links with utm_source.</p></Bars>
          <Bars title="Device" rows={ranked(current, 'device')} names={DEVICE_NAMES} />
          <Bars title="Time zone" rows={ranked(current, 'zone')} names={zone => zone.replace(/_/g, ' ')}><p className="muted small">A rough guide to where visitors are.</p></Bars>
          <Hours totals={current} />
        </div>
      </section>
      <button type="button" className="btn-line st-csv"
        onClick={() => download(`fxping-stats-${stats.to}-${stats.days}-days.csv`, 'text/csv', toCSV(stats))}>Download CSV</button>
    </>
  );
}

function SignIn({ onPassword, wrong }) {
  const [typed, setTyped] = useState('');
  return (
    <form className="st-signin" onSubmit={e => { e.preventDefault(); if (typed.trim()) onPassword(typed.trim()); }}>
      <Field id="password" label="Password">
        <input id="password" className="input" type="password" autoComplete="current-password" autoFocus value={typed}
          aria-describedby={wrong ? 'password-wrong' : undefined} aria-invalid={wrong || undefined} onChange={e => setTyped(e.target.value)} />
      </Field>
      <button type="submit" className="btn">Sign in</button>
      {wrong && <p id="password-wrong" className="st-wrong" role="alert">That password isn’t right.</p>}
    </form>
  );
}

// Google's own switch, for as long as this page is open. public/index.html has it for arriving here directly.
function useUncounted() {
  useEffect(() => {
    window['ga-disable-G-5RN2X8MD4P'] = true;
    return () => { delete window['ga-disable-G-5RN2X8MD4P']; };
  }, []);
}

export default function Stats() {
  useUncounted();
  const [days, setDays] = useState(30);
  const [password, setPassword] = useState(session.get);
  const [tries, setTries] = useState(0); // so that the same password can be tried again
  const [dontCount, setDontCount] = useState(() => load(DONT_COUNT) !== '0');
  const { status, data, error, retry } = useLoad(password ? `stats-${days}-${tries}` : null, () => getStats(days, password));
  const wrong  = status === 'error' && error.status === 401;
  const signedIn = Boolean(password) && !wrong;

  // Kept only once the server has accepted it. Signing in also stops counting this browser, unless turned off.
  useEffect(() => {
    if (status === 'ready') { session.set(password); save(DONT_COUNT, dontCount ? '1' : '0'); }
    if (wrong) session.clear();
  }, [status, wrong, password, dontCount]);

  const signOut = () => { session.clear(); setPassword(''); };

  return (
    <>
      <Band title="Site stats" big={<BigLine parts={['How', 'people', 'use', 'FX Ping']} />}>
        {signedIn ? (
          <div className="st-controls">
            <div className="st-periods" role="group" aria-label="Period">
              {PERIODS.map(p => <button key={p} type="button" aria-pressed={p === days} onClick={() => setDays(p)}>{p} days</button>)}
            </div>
            <label className="st-check">
              <input type="checkbox" checked={dontCount} onChange={e => setDontCount(e.target.checked)} />
              Don’t count my visits from this browser
            </label>
            <button type="button" className="st-signout" onClick={signOut}>Sign out</button>
          </div>
        ) : <SignIn wrong={wrong} onPassword={value => { setPassword(value); setTries(t => t + 1); }} />}
      </Band>
      <main className="page stats">
        {signedIn && status === 'loading' && <p className="status" role="status">Loading the numbers…</p>}
        {signedIn && status === 'error' && (
          error.status === 503 ? <p className="status" role="alert">The dashboard isn’t set up yet: the server needs a STATS_PASSWORD of at least 12 characters.</p>
            : error.status === 429 ? <p className="status" role="alert">Too many tries. Please wait 15 minutes and load this page again.</p>
              : <LoadError onRetry={retry}>We couldn’t load the numbers. Please try again in a moment.</LoadError>
        )}
        {signedIn && status === 'ready' && <Dashboard stats={data} />}
      </main>
    </>
  );
}
