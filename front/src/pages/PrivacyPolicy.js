import React from 'react';
import { LegalPage } from '../ui';

function PrivacyPolicy() {
  return (
    <LegalPage title="Privacy Policy" updated="Last updated December 2026">
      <h2>What we collect</h2>
      <p>You can use FX Ping without an account, and we never ask for your name or email address.</p>
      <p>
        We use <a href="https://analytics.google.com" target="_blank" rel="noopener noreferrer">Google Analytics</a> to
        see how the site is used and to improve it. It records the pages you visit, the site you came from,
        your type of device and your approximate location. We also count some actions: converting a currency,
        checking a fee, opening or changing a chart, exporting rates and clicking a partner link. With these we send
        details such as the two currencies, the chart period or a fee band like “Typical retail”.
        We set it up to leave out the amounts and margins you type.
      </p>
      <p>
        Google sets cookies to tell visitors and visits apart, and processes your IP address.
        See <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer">how Google uses this information</a>.
      </p>

      <h2>What stays in your browser</h2>
      <p>
        Your browser's <code>localStorage</code> remembers your base currency and your light or dark mode choice.
        The base currency is also used in page addresses and in requests for past rates.
      </p>
      <p>
        The converter and the rates page keep your currencies, amount and margin in the page address, so you
        can save or share it. Anyone you give the link to can see them, and our hosting company receives
        them when the link is opened.
      </p>

      <h2>Services we use</h2>
      <p>
        Your browser connects directly to these services. Like any website, they receive your IP address and basic
        browser details.
      </p>
      <ul>
        <li><strong>Netlify</strong> — hosts this website.</li>
        <li><strong>Heroku</strong> — hosts our own rates service. The Fee Checker sends it the date you choose.</li>
        <li>
          <a href="https://frankfurter.dev" target="_blank" rel="noopener noreferrer">Frankfurter</a>{' '}
          — past rates for the charts. It receives the two currencies and the period.
        </li>
        <li><a href="https://flagcdn.com" target="_blank" rel="noopener noreferrer">flagcdn.com</a> — flag images.</li>
        <li><strong>Google Fonts</strong> — the fonts on this site.</li>
        <li><strong>Google Analytics and Google Tag Manager</strong> — the statistics described above.</li>
        <li><strong>GitHub</strong> — the news files on currency pages.</li>
        <li>
          <strong>Wise's partner network (prf.hn)</strong> — the Wise banner image loads from it. If you click a
          partner link, it tells Wise that you came from FX Ping, and we may earn a commission.
        </li>
      </ul>
      <p>
        Live rates come from <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer">ExchangeRate-API</a>.
        Our server asks for them, not your browser, so your IP address is not passed on.
      </p>

      <h2>Data sharing</h2>
      <p>We do not sell or rent your data. We share it only with the services described above.</p>

      <h2>Changes to this policy</h2>
      <p>
        This policy may be updated from time to time. The date at the top of this page reflects
        the most recent revision.
      </p>
    </LegalPage>
  );
}

export default PrivacyPolicy;
