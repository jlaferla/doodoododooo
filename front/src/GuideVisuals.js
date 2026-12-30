// src/GuideVisuals.js - pictures for the guides. A line with only [[name]] in a post's text shows the one listed
// here under that name.
import React from 'react';
import FeeDemo from './FeeDemo';
import { Scale } from './FeeResult';
import { FEE_BANDS } from './fx';
import './GuideVisuals.css';

const bandRange = (min, max) =>
  min === 0 ? `Under ${max}%` : max ? `${min}% to just under ${max}%` : `${min}% or more`;

// What the Fee Checker calls each size of fee
function FeeBands() {
  const bands = FEE_BANDS.map(({ min, name }, i) => ({ name, range: bandRange(min, FEE_BANDS[i + 1]?.min) }));
  return (
    <figure className="visual">
      <Scale label="Fee scale from 0 to 10% and above, in four bands" />
      <ul className="bands">
        {bands.map(({ name, range }) => <li key={name}><strong>{name}</strong><span>{range}</span></li>)}
      </ul>
    </figure>
  );
}

const ROUTE = [
  { name: 'Your bank', costs: ['Rate markup', 'Sending fee'] },
  { name: 'Another bank', note: 'Not always', costs: ['Fee along the way'] },
  { name: 'Their bank', costs: ['Receiving fee'] },
];

function MoneyRoute() {
  return (
    <figure className="visual">
      <figcaption>Where each cost can come off</figcaption>
      <ol className="route">
        {ROUTE.map(({ name, note, costs }) => (
          <li key={name} className={note && 'is-maybe'}>
            <svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
              <path d="M3 9.5 12 4l9 5.5zM5.5 10v7M10 10v7M14 10v7M18.5 10v7M3 20h18" />
            </svg>
            <strong>{name}</strong>
            {note && <span className="route-note">{note}</span>}
            {costs.map(text => <span key={text} className="route-cost">{text}</span>)}
          </li>
        ))}
      </ol>
    </figure>
  );
}

export const VISUALS = { 'fee-demo': FeeDemo, 'fee-bands': FeeBands, 'money-route': MoneyRoute };
