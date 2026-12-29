# Changelog

All notable changes to FX Ping are documented in this file.

This project follows [Semantic Versioning](https://semver.org/) (MAJOR.MINOR.PATCH).

## [Unreleased]

### Added
- Backend tests (`back/tests/`)
- CSV and JSON exports include each currency's ISO numeric code and minor unit; amounts use that number of decimals, and CSV fields with commas are quoted

### Changed
- Improved database error handling and connection management
- Date parameters are validated and return a clear 400 message when not a valid YYYY-MM-DD date
- Wise banners are labelled as partner links, and the About page explains them and no longer says "no ads"

### Removed
- PDF export on the rates page, and the libraries it used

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
