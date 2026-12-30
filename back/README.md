# FX Ping backend

A small Flask app that keeps the latest rates in memory, stores them once a day and counts visits.
Run the tests from the repo root with `python -m pytest back/tests`.

## Where rates come from

- **ExchangeRate-API** is the main source, asked every 2 hours. Its rates are the only ones stored in `daily_rates`.
- **Frankfurter** is the backup. `/rates` uses it when there are no main rates, or when they are more than
  36 hours old and the backup's are at least as recent and
  close enough to the held ones. The reply then has `"source": "Frankfurter"`, and is
  otherwise the same. The main source takes over again at its next successful update with current rates.
- About once a day the two are compared. A currency more than 1.5 times apart is left out of `/rates` and
  of what is stored. Popular currencies (`POPULAR_CURRENCIES` in `app.py`) are kept and only logged.
  If more than 5 are that far apart, or the US dollar, euro or pound is, the comparison is ignored.
  The last good comparison is used for up to 3 days.
- The log has a line starting with `Serving` whenever the source or the currencies left out change.

The backup is only used for the codes in `BACKUP_CURRENCIES` in `app.py`. When the site gets a new currency,
add it there too; a test compares the list with the site's.
