import React from 'react';
import { LegalPage } from '../ui';

function PrivacyPolicy() {
  return (
    <LegalPage title="Privacy Policy" updated="Last updated March 2026">
      <h2>What we collect</h2>
      <p>
        FX Ping does not require an account, login, or any personal information to use.
      </p>
      <p>
        We use <a href="https://analytics.google.com" target="_blank" rel="noopener noreferrer">Google Analytics</a> to
        collect anonymised usage data — pages visited, session duration, device type, and approximate
        location (country level). This data is used solely to understand how the site is used and to
        improve it. No personally identifiable information is collected or stored.
      </p>

      <h2>Cookies</h2>
      <p>
        Google Analytics sets cookies to distinguish users and sessions. These are analytics-only
        cookies and do not track you across other websites for advertising purposes.
      </p>
      <p>
        FX Ping also stores your selected base currency and view preference (table/cards) in your
        browser's <code>localStorage</code>. This data never leaves your device.
      </p>

      <h2>Third-party services</h2>
      <ul>
        <li>
          <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer">ExchangeRate-API</a>{' '}
          — provides live exchange rate data. Your requests are routed through our backend; your IP
          address is not forwarded to ExchangeRate-API.
        </li>
        <li>
          <a href="https://frankfurter.dev" target="_blank" rel="noopener noreferrer">Frankfurter</a>{' '}
          — provides historical rate data. Requests are made directly from your browser to the
          Frankfurter API.
        </li>
        <li>
          <a href="https://flagcdn.com" target="_blank" rel="noopener noreferrer">flagcdn.com</a>{' '}
          — serves country flag images. Requests are made directly from your browser.
        </li>
      </ul>

      <h2>Data sharing</h2>
      <p>
        We do not sell, rent, or share your data with any third parties beyond the analytics and
        API services described above.
      </p>

      <h2>Changes to this policy</h2>
      <p>
        This policy may be updated from time to time. The date at the top of this page reflects
        the most recent revision.
      </p>
    </LegalPage>
  );
}

export default PrivacyPolicy;
