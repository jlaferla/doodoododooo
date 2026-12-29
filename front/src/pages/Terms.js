import React from 'react';
import { LegalPage } from '../ui';

function Terms() {
  return (
    <LegalPage title="Terms of Use" updated="Last updated December 2026">
      <h2>Indicative rates only</h2>
      <p>
        All exchange rates displayed on FX Ping are indicative mid-market rates for reference
        purposes only. They are not transaction rates and should not be used as the basis for
        any financial transaction, settlement, or trade.
      </p>
      <p>
        For actual transaction rates, always consult your bank, payment provider, or the
        financial institution handling your conversion.
      </p>

      <h2>No financial advice</h2>
      <p>
        Nothing on FX Ping constitutes financial, investment, or legal advice. The margin
        calculator is a tool to illustrate the effect of a percentage spread — it does not
        represent any specific product or provider's pricing.
      </p>

      <h2>Partner links</h2>
      <p>Some links, such as those to Wise, are partner links. We may earn a commission if you use them.</p>

      <h2>Accuracy</h2>
      <p>
        We make reasonable efforts to display accurate and up-to-date exchange rates, but we
        cannot guarantee the accuracy, completeness, or timeliness of the data. Rates are
        sourced from third-party APIs and may differ from rates available in the market at
        any given moment.
      </p>

      <h2>Availability</h2>
      <p>
        FX Ping is provided free of charge on an "as is" basis. We make no guarantees of
        uptime or availability and reserve the right to modify or discontinue the service
        at any time without notice.
      </p>

      <h2>Acceptable use</h2>
      <p>
        You may use FX Ping for personal, non-commercial reference purposes. You may not
        scrape, systematically download, or redistribute the data displayed on this site
        without permission.
      </p>
    </LegalPage>
  );
}

export default Terms;
