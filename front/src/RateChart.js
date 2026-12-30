// src/RateChart.js — line chart of one rate over time, with hover, touch and a slider
import React, { useState } from 'react';
import { formatDate, formatRate } from './fx';

const HEIGHT = 340;
const TOP = 40;
const BOTTOM = 300;

const shortDate = iso => formatDate(iso).replace(/ 20(\d\d)$/, " '$1");

// Everything drawn on the chart, worked out from the points. X runs 0–1000, Y 0–340.
export function chartShape(points) {
  const rates = points.map(p => p.rate);
  const high  = Math.max(...rates);
  const low   = Math.min(...rates);
  const last  = points.length - 1;
  const moves = (high - low) / high > 1e-6;
  const x = i => (last ? (i / last) * 1000 : 1000);
  const y = rate => (moves ? BOTTOM - ((rate - low) / (high - low)) * (BOTTOM - TOP) : HEIGHT / 2);
  const line = (last ? points : [points[0], points[0]])
    .map((p, i) => `${i ? 'L' : 'M'}${(last ? x(i) : i * 1000).toFixed(1)} ${y(p.rate).toFixed(1)}`).join('');
  return { high, low, moves, last, x, y, line, area: `${line}L1000 ${HEIGHT}L0 ${HEIGHT}Z`, highAt: rates.indexOf(high), lowAt: rates.indexOf(low) };
}

const Marker = ({ shape, index, label, below }) => {
  const x = shape.x(index) / 10;
  const y = (shape.y(below ? shape.low : shape.high) / HEIGHT) * 100;
  const half = `${label.length * 4.2 + 2}px`; // half the label's width, to keep it inside the chart
  return (
    <>
      <span className="chart-dot" style={{ left: `${x}%`, top: `${y}%` }} />
      <span className="chart-label" style={{ left: `clamp(${half}, ${x}%, 100% - ${half})`, top: `calc(${y}% ${below ? '+ 10px' : '- 32px'})` }}>{label}</span>
    </>
  );
};

export default function RateChart({ points, index, onHover, onPick, summary, dayText }) {
  const shape = chartShape(points);
  const ticks = shape.moves
    ? [[shape.high, TOP], [(shape.high + shape.low) / 2, (TOP + BOTTOM) / 2], [shape.low, BOTTOM]]
    : [[shape.high, HEIGHT / 2]];
  const gutter = Math.max(...ticks.map(([rate]) => formatRate(rate).length)) * 8.6 + 12;
  const [touching, setTouching] = useState(false);

  const nearest = e => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(shape.last, Math.round(((e.clientX - box.left) / box.width) * shape.last)));
  };
  const move = e => {
    if (e.pointerType === 'mouse') onHover(nearest(e));
    else if (touching) onPick(nearest(e));
  };
  const dates = shape.last > 1 ? [0, Math.round(shape.last / 2), shape.last] : shape.last ? [0, shape.last] : [shape.last];
  const cursor = { left: `${shape.x(index) / 10}%` };

  return (
    <div style={{ paddingRight: gutter }}>
      <div className="chart-plot" onPointerMove={move}
        onPointerDown={e => { setTouching(true); onPick(nearest(e)); }}
        onPointerUp={() => setTouching(false)} onPointerCancel={() => setTouching(false)}
        onPointerLeave={() => { setTouching(false); onHover(null); }}>
        <svg role="img" aria-label={summary} viewBox={`0 0 1000 ${HEIGHT}`} preserveAspectRatio="none">
          <path className="chart-area" d={shape.area} />
          <path className="chart-grid" d={ticks.map(([, y]) => `M0 ${y}H1000`).join('')} />
          <path className="chart-line" d={shape.line} />
        </svg>
        {ticks.map(([rate, y]) => (
          <span key={y} className="chart-tick" style={{ top: `${(y / HEIGHT) * 100}%` }}>{formatRate(rate)}</span>
        ))}
        {shape.moves && (
          <>
            <Marker shape={shape} index={shape.highAt} label={`High ${formatRate(shape.high)}`} />
            <Marker shape={shape} index={shape.lowAt} label={`Low ${formatRate(shape.low)}`} below />
          </>
        )}
        <span className="chart-cursor" style={cursor} />
        <span className="chart-cursor-dot" style={{ ...cursor, top: `${(shape.y(points[index].rate) / HEIGHT) * 100}%` }} />
      </div>
      <div className="chart-dates">{dates.map((i, n) => <span key={i} className={dates.length === 3 && n === 1 ? 'chart-date-mid' : undefined}>{shortDate(points[i].date)}</span>)}</div>
      <label htmlFor="day" className="chart-slide-label">Slide to any day</label>
      <input id="day" type="range" className="chart-slide" min="0" max={shape.last} value={index} disabled={!shape.last}
        onChange={e => onPick(Number(e.target.value))} aria-valuetext={dayText} />
    </div>
  );
}
