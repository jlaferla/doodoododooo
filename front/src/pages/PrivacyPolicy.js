import React from 'react';
import { LegalPage } from '../ui';

function PrivacyPolicy() {
  return (
    <LegalPage title="Privacy Policy" updated="Last updated December 2026">
      <p>FX Ping is free to use without an account. We don't ask for your name or email address.</p>

      <h2>Analytics and cookies</h2>
      <p>
        We use <a href="https://analytics.google.com" target="_blank" rel="noopener noreferrer">Google Analytics</a> to
        see how the site is used, such as which pages and tools people use and roughly where they are. Google uses
        cookies and your IP address to do this.
        See <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer">how Google uses this information</a>.
        We set it up to leave out the amounts and margins you type.
        We also keep our own simple daily counts, such as visits, time on pages and type of device, without cookies.
      </p>

      <h2>Your settings</h2>
      <p>
        Your browser remembers your base currency and your light or dark mode choice. If you share a link from the
        converter or the rates page, it includes the currencies, amount and margin you entered.
      </p>

      <h2>Other services</h2>
      <p>
        We use outside services for hosting, exchange rates, fonts, flag images, news and partner banners. Like any
        website, they receive your IP address when they load.
      </p>

      <h2>Partner links</h2>
      <p>
        Some links, such as those to Wise, are partner links. If you click one, Wise can see that you came from
        FX Ping, and we may earn a commission.
      </p>

      <h2>Your data</h2>
      <p>We do not sell your data. If this page changes, we update the date at the top.</p>
    </LegalPage>
  );
}

export default PrivacyPolicy;
