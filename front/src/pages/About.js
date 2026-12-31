import React from 'react';
import { LegalPage } from '../ui';

function About() {
  return (
    <LegalPage title="About FX Ping" updated="Last updated December 2026">
      <h2>What is FX Ping?</h2>
      <p>
        FX Ping is a free currency converter and FX margin calculator. It lets you check daily
        exchange rates across 150+ currencies, apply a custom margin to see the real cost of
        a conversion, and view historical rate charts going back up to a year.
      </p>
      <p>
        It was built as a clean, fast alternative to the bloated converter tools that dominate
        search results - no sign-up, no noise.
      </p>
      <p>
        Some links on this site, such as those to Wise, are partner links. We may earn a
        commission if you use them.
      </p>

      <h2>Data sources</h2>
      <p>
        Exchange rates are provided by{' '}
        <a href="https://www.exchangerate-api.com/product/our-exchange-rate-data" target="_blank" rel="noopener noreferrer">ExchangeRate-API</a>,
        which blends data from 30+ central banks and commercial forex marketplaces into a single
        indicative mid-market rate, updated daily on the free plan. If its updates stop, we use
        rates from Frankfurter until they are back. We also compare the two once a day, and leave out a
        less common currency when they are too far apart to tell which is right.
      </p>
      <p>
        Historical rate charts and older dates in the Fee Checker use{' '}
        <a href="https://frankfurter.dev" target="_blank" rel="noopener noreferrer">Frankfurter</a>,
        an open-source API that blends the official daily rates published by central banks and other
        official sources. Both are for reference, not transaction pricing.
      </p>
    </LegalPage>
  );
}

export default About;
