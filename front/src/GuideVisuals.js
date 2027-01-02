// src/GuideVisuals.js - pictures for the guides. A line with only [[name]] in a post's text shows the one listed
// here under that name.
import React from 'react';
import BigMovesDemo from './BigMovesDemo';
import FeeDemo from './FeeDemo';
import { Scale } from './FeeResult';
import { BandList, MarginSlider, TwoOffers } from './MarginVisuals';
import MidpointDemo from './MidpointDemo';
import PegDemo from './PegDemo';
import RatesDemo from './RatesDemo';
import StrengthDemo from './StrengthDemo';
import './GuideVisuals.css';

// What the Fee Checker calls each size of fee
function FeeBands() {
  return (
    <figure className="visual">
      <Scale label="Fee scale from 0 to 10% and above, in four bands" />
      <BandList />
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

export const VISUALS = { 'fee-demo': FeeDemo, 'fee-bands': FeeBands, 'money-route': MoneyRoute, 'two-offers': TwoOffers, 'margin-slider': MarginSlider, midpoint: MidpointDemo, 'strong-weak': StrengthDemo, 'big-moves': BigMovesDemo, peg: PegDemo, 'rates-table': RatesDemo };
