# Changelog

All notable changes to FX Ping are documented in this file.

This project follows [Semantic Versioning](https://semver.org/) (MAJOR.MINOR.PATCH).

## [Unreleased]

### Added
- Backup rates: when ExchangeRate-API's rates are missing or more than 36 hours old, the site uses Frankfurter's until they are back. Backup rates are not kept in our history
- Rates are compared with Frankfurter's once a day, and a less common currency is left out while the two are more than 1.5 times apart
- Backend tests (`back/tests/`)
- CSV and JSON exports include each currency's ISO numeric code and minor unit; amounts use that number of decimals, and CSV fields with commas are quoted
- Charts: slider, touch and keyboard to compare any day, best and worst day to send, average, and an amount to compare
- Rates table headings sort by any column, also on phones: lowest first, highest first, then back to most used first
- "Try again" messages when rates can't be loaded, and loading messages while they are
- Analytics count these actions: a conversion, a fee check, a partner link click, an export, a currency page and its period
- Our own daily counts of visits, time on pages and tools used, without cookies, and a private dashboard at `/stats` that needs `STATS_PASSWORD` on the server
- Every page has its own title, description and share details, also for search engines and link previews that don't run JavaScript
- Guides and news posts have structured data
- Guide: how to check what your bank charged on a transfer abroad, linked to and from the Fee Checker, with an animated example made of the Fee Checker's own parts and two pictures
- Fee Checker: an optional transfer fee, which adds the total cost to the result, and each amount next to its currency on phones
- Frontend tests for formatting, conversion, margin, Fee Checker and sorting, and for each page with a mocked API

### Changed
- Fee Checker: the Wise links sit together with one partner label, and a banner that can't load no longer leaves a gap, also on the converter
- Fee Checker: today's date works just after midnight UTC too, and the result names the day its rate is really from
- The guide to reading an exchange rate table is corrected and rewritten, with an animated walk through our own table
- The site no longer calls its rates live, as they are updated once a day, and the Fee Checker's result says which day its rate is from
- Charts cover 153 currencies instead of 31, with daily rates from Frankfurter's blend of official sources, and say so when they are more than 5% from today's rate
- The strong or weak currency guide is rewritten with sources and an animated picture of what a weaker and a stronger pound do to money sent each way
- The currency peg guide is corrected and rewritten with sources and an animated picture of Hong Kong's two limits
- Zimbabwe Gold (ZWG) is left out of the converter, rates table, exports and Fee Checker while our rates source has it wrong; its page uses the charted rate
- The router is updated and unused packages are removed
- New design: navy and yellow in light mode, black and yellow in dark mode, with the menu always visible
- The converter and rates page start with 1,000 instead of 1
- Rates below 0.01 show 6 decimals, on screen and in exports; a rate is never shown as zero unless it is zero
- Amounts on screen use each currency's own number of decimals
- The currency picker works fully by keyboard and also finds euro countries by name
- All text on the site, including page titles, posts, missing values and news headlines, uses plain hyphens instead of long dashes
- Long amounts stay fully visible in every amount field, on any screen width
- A margin or amount typed as ".5" or "250." is kept after a reload and on the next page
- Charts say when past rates start late, have ended or are missing
- Rates page: one row with a Filter and an Export button above the table
- Currency news is hidden when it is more than 7 days old
- The sitemap is made with every build, with all posts, real dates and only currencies that have a rate
- Fonts come from our own site, so text no longer waits for Google Fonts
- Analytics count one page view per page visited
- The site also works when the browser blocks saved settings
- The privacy page is shorter and up to date; the terms mention partner links
- Improved database error handling and connection management
- Date parameters are validated and return a clear 400 message when not a valid YYYY-MM-DD date
- Wise banners are labelled as partner links, and the About page explains them and no longer says "no ads"
- The FX margin guide is rewritten with sources, an animated comparison of two offers and a margin slider. An updated guide shows when it changed
- The mid-market rate guide is rewritten with sources and an animated picture of where that rate sits
- Fee Checker: dates back to 1 January 2020, with rates from Frankfurter for days before our own history starts
- The guide to big moves in exchange rates is corrected and rewritten with sources, with animated charts of two real days
- Fee Checker: on iPhones the date box stays inside the form, so the page no longer slides sideways

### Removed
- PDF export on the rates page, and the libraries it used
- Cards view on the rates page
- The `react-ga4` package
- Fonts and styles that are no longer used

## [1.0.0] - 2026-06-02

First tagged release. Establishes a baseline for future versioning.

### Added
- Environment-based configuration for backend API credentials
- Per-IP rate limiting on backend endpoints (60/min, 1000/hour)
- ProxyFix middleware for accurate client IP behind Heroku router
- Restricted CORS to known frontend origins

### Changed
- Cleaner error responses from backend endpoints

[1.0.0]: https://github.com/jlaferla/doodoododooo/releases/tag/v1.0.0
