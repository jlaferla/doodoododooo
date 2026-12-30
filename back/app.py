from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from werkzeug.middleware.proxy_fix import ProxyFix
import calendar
import json
import logging
import re
import select
import socket
import requests
import threading
import time
import os
from contextlib import contextmanager
import psycopg2
import psycopg2.extras
import psycopg2.extensions
import psycopg2.pool
from datetime import datetime, timedelta
from apscheduler.schedulers.background import BackgroundScheduler

import usage

app = Flask(__name__)

# Trust Heroku's X-Forwarded-* headers so request.remote_addr is the real client IP
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1)

# Restrict cross-origin requests to known fxping origins (plus localhost for dev)
ALLOWED_ORIGINS = [
    "https://fxping.co",
    "https://www.fxping.co",
    "http://localhost:3000",
]
CORS(app, origins=ALLOWED_ORIGINS)

# Per-IP rate limiting to prevent abuse of the public endpoints
limiter = Limiter(
    app=app,
    key_func=get_remote_address,
    default_limits=["60 per minute", "1000 per hour"],
)

EXCHANGE_API_KEY = os.environ.get("EXCHANGE_API_KEY", "")
if not EXCHANGE_API_KEY:
    print("WARNING: EXCHANGE_API_KEY not set — live rate fetching will fail until configured.")
EXCHANGE_API_URL = f"https://v6.exchangerate-api.com/v6/{EXCHANGE_API_KEY}/latest/USD"
PROVIDER_TIMEOUT = (5, 10)  # seconds to connect, seconds to wait for data
PROVIDER_TOTAL_SECONDS = 15  # longest a whole call may take
PROVIDER_MAX_BYTES = 1_000_000  # a normal reply is a few thousand
MIN_CURRENCIES = 100  # a normal reply has about 160
POLL_SECONDS = 7200  # update every 2 hours
# After failed updates in a row, wait this long before each next try, then POLL_SECONDS.
# The growing gaps keep a long outage within the provider's 1,500 requests a month.
RETRY_SECONDS = [300, 600, 1200, 2400, 4800]
BOOT_RATES_SECONDS = 15  # longest that startup waits for the first update
BOOT_CHECK_SECONDS = 60  # longest that the first store waits for the first comparison
BOOT_DATABASE_SECONDS = 15  # and then for the database

# The backup, used while the main provider's rates are missing or late. It needs no key.
# Once a day its rates are also compared with the main provider's.
BACKUP_API_URL = "https://api.frankfurter.dev/v2/rates?base=USD"
BACKUP_NAME = "Frankfurter"
MAIN_NAME = "ExchangeRate-API"
BACKUP_ROW_DAYS = 7  # each currency has its own date; older ones are left out
# The backup also has cryptocurrencies, metals and retired codes. Only these are used: the codes in
# front/src/currencyMapping.json, without the ones front/src/fx.js leaves out of tables or charts.
BACKUP_CURRENCIES = frozenset("""
    AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD
    CDF CHF CLP CNH CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP
    GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KRW KWD KYD
    KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO
    NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE
    SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST
    XAF XCD XCG XOF XPF YER ZAR ZMW ZWG
""".split())
# Rates are for midnight UTC, so this is noon the day after: the next ones are then 12 hours overdue
LATE_SECONDS = 36 * 3600
CHECK_SECONDS = 86400  # compare with new backup rates this often
CHECK_VALID_SECONDS = 3 * 86400  # and keep using the last ones for this long when that fails
WRONG_RATIO = 1.5  # a currency whose two rates are further apart than this is left out
NOTABLE_RATIO = 1.05  # further apart than this is only logged
SWITCH_RATIO = 1.2  # the backup doesn't replace held rates if its euro or pound is further from theirs
MAX_WRONG = 5  # with more than this many, there is no telling which source is wrong
MAIN_CURRENCIES = {"USD", "EUR", "GBP"}  # one of these being wrong means the same
# These are never left out: the main provider's rate stays, and the difference is logged
POPULAR_CURRENCIES = {"JPY", "CHF", "CAD", "AUD", "NZD", "CNY", "INR", "AED", "SAR", "ZAR", "SGD", "HKD"}

exchange_data = {}  # the main provider's last good reply; the only rates that are ever stored
backup_data = {}    # the backup's rates in the same shape
_backup_fetched = 0  # when backup_data was downloaded
_rates_date = None   # the day exchange_data is for
_stored_date = None  # the day last written to the database by this process
_rates_lock = threading.Lock()  # held while rates and their date or download time change together
_first_update_tried = threading.Event()
_first_check_tried = threading.Event()

# Request details stay out of the logs, whatever logging is configured elsewhere
logging.getLogger("urllib3").setLevel(logging.CRITICAL + 1)


class RatesUnavailable(Exception):
    """The provider's reply can't be used. The message is always safe to log."""


def describe_error(error):
    """What went wrong, without the exception's own text, which can hold connection details."""
    if isinstance(error, RatesUnavailable):
        return str(error)
    code = getattr(error, "pgcode", None)  # Postgres error code
    return f"{type(error).__name__} ({code})" if code else type(error).__name__

# ─────────────────────────────────────────
# Database helpers
# ─────────────────────────────────────────

DB_POOL_MAX = 5
DB_WAIT_SECONDS = 5  # how long a request waits for a free connection
DB_CONNECT_SECONDS = 5
DB_STATEMENT_SECONDS = 10  # the server cancels a statement after this
DB_REPLY_SECONDS = 12  # give up on a server that hasn't answered at all

_pool = None
_table_ready = False
_database_tried = threading.Event()  # set once startup has tried to connect
_db_slots = threading.BoundedSemaphore(DB_POOL_MAX)


def wait_for_database(conn):
    """psycopg2 calls this whenever it waits on the server. Raising closes the connection."""
    ready = (psycopg2.extensions.STATUS_READY, psycopg2.extensions.STATUS_BEGIN)
    deadline = time.monotonic() + (DB_REPLY_SECONDS if conn.status in ready else DB_CONNECT_SECONDS)
    while True:
        state = conn.poll()
        if state == psycopg2.extensions.POLL_OK:
            return
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise psycopg2.OperationalError("the database took too long to answer")
        reading = [conn] if state == psycopg2.extensions.POLL_READ else []
        writing = [conn] if state == psycopg2.extensions.POLL_WRITE else []
        select.select(reading, writing, [], remaining)

psycopg2.extensions.set_wait_callback(wait_for_database)


def connection_settings(database_url):
    """Time limits for a connection. Anything set in the URL itself takes priority."""
    given = psycopg2.extensions.parse_dsn(database_url)
    limits = {
        "connect_timeout": DB_CONNECT_SECONDS,
        "keepalives": 1,
        "keepalives_idle": 10,
        "keepalives_interval": 5,
        "keepalives_count": 3,
        "tcp_user_timeout": DB_REPLY_SECONDS * 1000,
    }
    settings = {name: value for name, value in limits.items() if name not in given}
    # When an option is repeated the last one counts
    settings["options"] = f"-c statement_timeout={DB_STATEMENT_SECONDS * 1000} {given.get('options', '')}".strip()
    return settings


def init_pool():
    """Create a persistent connection pool at startup."""
    global _pool
    database_url = os.environ.get("DATABASE_URL", "")
    if not database_url:
        return
    if database_url.startswith("postgres://"):
        database_url = database_url.replace("postgres://", "postgresql://", 1)
    try:
        _pool = psycopg2.pool.ThreadedConnectionPool(
            1, DB_POOL_MAX, database_url, **connection_settings(database_url))
        print("Connection pool initialised.")
    except Exception as e:
        # get_db() opens single connections instead
        print("Connection pool error:", describe_error(e))

def get_db():
    """Return a connection from the pool (or a fresh one if pool unavailable)."""
    if _pool:
        return _pool.getconn()
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL environment variable is not set.")
    if database_url.startswith("postgres://"):
        database_url = database_url.replace("postgres://", "postgresql://", 1)
    return psycopg2.connect(database_url, **connection_settings(database_url))

def return_db(conn):
    """Roll back anything uncommitted, then return the connection to the pool (or close it)."""
    try:
        conn.rollback()
        broken = False
    except Exception as e:
        print("Discarding database connection:", describe_error(e))
        broken = True
    try:
        if _pool:
            _pool.putconn(conn, close=broken)
            return
    except psycopg2.pool.PoolError:
        pass  # opened before the pool was ready
    conn.close()

@contextmanager
def db_connection():
    """Yield a connection, waiting briefly for a free one, and always hand it back."""
    if not _db_slots.acquire(timeout=DB_WAIT_SECONDS):
        raise psycopg2.pool.PoolError("timed out waiting for a database connection")
    try:
        conn = get_db()
        try:
            yield conn
        finally:
            return_db(conn)
    finally:
        _db_slots.release()


CREATE_TABLE = """
    CREATE TABLE IF NOT EXISTS daily_rates (
        date        DATE        NOT NULL,
        currency    VARCHAR(10) NOT NULL,
        rate        NUMERIC(20, 8) NOT NULL,
        PRIMARY KEY (date, currency)
    );
"""

def init_db():
    """Create the rates table if it doesn't exist. Called once on startup."""
    global _table_ready
    try:
        with db_connection() as conn:
            cur = conn.cursor()
            cur.execute(CREATE_TABLE)
            conn.commit()
            cur.close()
        _table_ready = True
        print("Database initialised.")
    except Exception as e:
        print("Database init error:", describe_error(e))


def save_rates():
    """
    Write the main provider's rates in memory to Postgres. Repeats for the same date update the
    same rows. The backup's rates are never stored, so that history comes from one source.
    """
    global _stored_date, _table_ready
    payload, rate_date, _ = choose_rates(for_store=True)
    rates = payload["conversion_rates"]

    with db_connection() as conn:
        cur = conn.cursor()
        if not _table_ready:  # the database was unavailable at startup
            cur.execute(CREATE_TABLE)

        rows = [(rate_date, currency, rate) for currency, rate in rates.items()]
        psycopg2.extras.execute_values(
            cur,
            """
            INSERT INTO daily_rates (date, currency, rate)
            VALUES %s
            ON CONFLICT (date, currency) DO UPDATE SET rate = EXCLUDED.rate
            """,
            rows,
            page_size=1000  # all in one statement
        )

        conn.commit()
        cur.close()
    _table_ready = True
    _stored_date = rate_date
    print(f"store_daily_rates: stored {len(rows)} rates for {rate_date}.")


def store_daily_rates():
    """
    Fetch today's USD-base rates and write them to Postgres.
    Always fetches fresh from the API so the date and rates are guaranteed current.
    If today's rates don't get stored, retry_daily_store() finishes the job later.
    """
    try:
        fetch_rates()
        save_rates()
    except Exception as e:
        print("store_daily_rates error:", describe_error(e))


def retry_daily_store():
    """
    Store the rates in memory if their day hasn't been stored yet. Makes no provider call:
    the poller supplies newer rates after an outage or a late update by the provider.
    """
    if _stored_date == utc_today():
        return
    if _rates_date == _stored_date:
        print("store_daily_rates: waiting for new rates.")
        return
    try:
        save_rates()
    except Exception as e:
        print("store_daily_rates error:", describe_error(e))


# ─────────────────────────────────────────
# Live rate polling
# ─────────────────────────────────────────

def utc_today():
    return datetime.utcfromtimestamp(time.time()).date()


@contextmanager
def provider_session():
    """A requests session whose connections are shut once PROVIDER_TOTAL_SECONDS have passed."""
    lock = threading.Lock()
    sockets = []
    expired = threading.Event()

    def shut():
        for sock in sockets:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass  # already closed

    def watch(sock):
        with lock:
            sockets.append(sock.dup())  # still reaches the connection once TLS has wrapped it
            if expired.is_set():
                shut()

    def expire():
        with lock:
            expired.set()
            shut()

    def watched(pool_class):
        class Connection(pool_class.ConnectionCls):
            def _new_conn(self):
                sock = super()._new_conn()
                watch(sock)
                return sock
        return type(pool_class.__name__, (pool_class,), {"ConnectionCls": Connection})

    timer = threading.Timer(PROVIDER_TOTAL_SECONDS, expire)
    timer.daemon = True
    try:
        with requests.Session() as session:
            for prefix in ("https://", "http://"):
                manager = session.get_adapter(prefix).poolmanager
                manager.pool_classes_by_scheme = {
                    scheme: watched(pool) for scheme, pool in manager.pool_classes_by_scheme.items()}
            timer.start()
            yield session
    except Exception:
        if expired.is_set():
            raise RatesUnavailable("the reply took too long") from None
        raise
    finally:
        timer.cancel()
        with lock:
            for sock in sockets:
                sock.close()
            sockets.clear()


def download_rates(url=None):
    """Call a provider once, the main one unless told otherwise, and return its JSON."""
    with provider_session() as session:
        session.headers["Accept-Encoding"] = "gzip"
        session.get_redirect_target = lambda response: None  # a redirect is an error like any other
        with session.get(url or EXCHANGE_API_URL, timeout=PROVIDER_TIMEOUT,
                         allow_redirects=False, stream=True) as response:
            if response.status_code != 200:
                raise RatesUnavailable(f"HTTP {response.status_code}")
            if response.headers.get("Content-Encoding", "").lower() not in ("", "identity", "gzip", "deflate"):
                raise RatesUnavailable("unexpected encoding")
            body = b""
            for chunk in response.iter_content(8192):
                body += chunk
                if len(body) > PROVIDER_MAX_BYTES:
                    raise RatesUnavailable("the reply is too large")
            return json.loads(body)


def is_valid_rate(code, rate):
    """A three-letter code with a positive number that the database column can hold."""
    return (re.fullmatch("[A-Z]{3}", code) is not None
            and type(rate) in (int, float) and 1e-8 <= rate < 1e12)


def check_rates(payload):
    """
    Return (payload, date) if the reply is usable, otherwise raise RatesUnavailable.
    Single bad entries are left out; nothing is filled in for them.
    """
    if not isinstance(payload, dict) or payload.get("result") != "success":
        raise RatesUnavailable("provider reported an error")
    if payload.get("base_code") != "USD":
        raise RatesUnavailable("rates are not based on USD")
    rates = payload.get("conversion_rates")
    if not isinstance(rates, dict):
        raise RatesUnavailable("no rates in reply")
    valid = {code: rate for code, rate in rates.items() if is_valid_rate(code, rate)}
    if len(valid) < MIN_CURRENCIES or valid.get("USD") != 1 or not {"EUR", "GBP"} <= valid.keys():
        raise RatesUnavailable("rates are incomplete")
    if len(valid) < len(rates):
        print(f"Left out {len(rates) - len(valid)} unusable rates.")
    payload = {**payload, "conversion_rates": valid}
    try:
        json.dumps(payload, allow_nan=False)
    except ValueError:
        raise RatesUnavailable("reply holds an invalid number") from None

    # Use the date the API says the rates are for, not the current clock date.
    updated = payload.get("time_last_update_unix")
    if updated is None:
        return payload, utc_today()
    # A time in the future would make every later reply look old
    if type(updated) not in (int, float) or not 0 < updated < time.time() + 86400:
        raise RatesUnavailable("reply has an invalid time")
    return payload, datetime.utcfromtimestamp(updated).date()


def fetch_rates():
    """Fetch the latest rates into memory. Raises, changing nothing, on a bad reply."""
    global exchange_data, _rates_date
    payload, rates_date = check_rates(download_rates())
    with _rates_lock:
        updated, held = (data.get("time_last_update_unix") for data in (payload, exchange_data))
        if updated is not None and held is not None and updated < held:
            raise RatesUnavailable("rates are older than the ones held")
        exchange_data, _rates_date = payload, rates_date


def convert_backup(rows):
    """Turn the backup's reply, a list with one row per currency, into the main provider's shape."""
    if not isinstance(rows, list):
        raise RatesUnavailable("no rates in reply")
    today = utc_today()
    # Tomorrow is allowed, as it has already begun in some countries
    oldest, newest = ((today + timedelta(days=days)).isoformat() for days in (-BACKUP_ROW_DAYS, 1))
    latest = {}
    for row in rows:
        if not isinstance(row, dict) or row.get("base") != "USD":
            continue
        code, date, rate = row.get("quote"), row.get("date"), row.get("rate")
        if not isinstance(code, str) or code not in BACKUP_CURRENCIES or not is_valid_rate(code, rate):
            continue
        if not isinstance(date, str) or not is_valid_date(date) or not oldest <= date <= newest:
            continue
        if code not in latest or date > latest[code][0]:
            latest[code] = date, rate
    if not latest:
        raise RatesUnavailable("rates are incomplete")

    # The middle date: at least half of the rates are this new
    dates = sorted(date for date, _ in latest.values())
    middle = datetime.strptime(dates[(len(dates) - 1) // 2], "%Y-%m-%d")
    updated = min(calendar.timegm(middle.timetuple()), int(time.time()))
    return {
        "result": "success",
        "source": BACKUP_NAME,
        "base_code": "USD",
        "time_last_update_unix": updated,
        "time_last_update_utc": datetime.utcfromtimestamp(updated).strftime("%a, %d %b %Y %H:%M:%S +0000"),
        "conversion_rates": {code: rate for code, (_, rate) in latest.items()},
    }


def updated_time(payload, day):
    """When the rates were updated, or the start of `day` if the reply didn't say."""
    return payload.get("time_last_update_unix") or calendar.timegm(day.timetuple())


def is_late(payload, day):
    """Whether the main provider's rates are missing, or so old that new ones are well overdue."""
    return not payload or time.time() - updated_time(payload, day) > LATE_SECONDS


def update_backup():
    """Download the backup's rates if it's time: once a day, or every POLL_SECONDS while needed."""
    global backup_data, _backup_fetched
    with _rates_lock:
        late = is_late(exchange_data, _rates_date)
    if backup_data and time.time() - _backup_fetched < (POLL_SECONDS if late else CHECK_SECONDS):
        return
    payload, _ = check_rates(convert_backup(download_rates(BACKUP_API_URL)))
    with _rates_lock:
        backup_data, _backup_fetched = payload, time.time()


def compare_rates(payload, other, switching=False):
    """
    Return payload without the currencies whose rates in the two replies are too far apart, and
    a note for the log. Returns None and a note if that is too much to blame on single rates.
    `switching` is for the backup against held rates, which stay if in doubt.
    """
    rates, others = payload["conversion_rates"], other["conversion_rates"]
    ratios = {code: max(rate / others[code], others[code] / rate)
              for code, rate in sorted(rates.items()) if code in others}
    far = [code for code, ratio in ratios.items() if ratio > WRONG_RATIO]
    popular = [code for code in far if code in POPULAR_CURRENCIES]
    wrong = [code for code in far if code not in popular]
    notable = [code for code, ratio in ratios.items() if NOTABLE_RATIO < ratio <= WRONG_RATIO]
    main_far = [code for code in ratios if code in MAIN_CURRENCIES
                and ratios[code] > (SWITCH_RATIO if switching else WRONG_RATIO)]
    if len(far) > MAX_WRONG or main_far or (switching and popular):
        names = main_far + [code for code in far if code not in main_far]
        return None, f" Comparison ignored: {len(names)} too far apart, such as {', '.join(names[:10])}."
    note = ""
    if wrong:
        payload = {**payload, "conversion_rates": {c: rate for c, rate in rates.items() if c not in wrong}}
        note += f" Left out, as the two sources are far apart: {', '.join(wrong)}."
    if popular:
        note += f" Kept, though the two sources are far apart: {', '.join(popular)}."
    if notable:
        note += f" More than 5% apart: {', '.join(notable)}."
    return payload, note


def choose_rates(for_store=False):
    """
    Return the rates to use, the day of the main provider's rates, and a note for the log, which
    starts with the source and holds nothing else from a reply than codes of our own list.
    The backup's are used only while the main provider's are missing, or both late and no newer.
    """
    with _rates_lock:
        main, day, backup, fetched = exchange_data, _rates_date, backup_data, _backup_fetched
    if not backup:
        return main, day, f"{MAIN_NAME}."
    # A backup date covers that whole day; the main provider's rates are from the start of theirs
    backup_wins = is_late(main, day) and (
        not main or backup["time_last_update_unix"] + 86400 > updated_time(main, day))
    switching = backup_wins and not for_store
    if switching:
        payload, other = backup, main
    else:
        payload, other = main, backup if time.time() - fetched < CHECK_VALID_SECONDS else None
    source = BACKUP_NAME if switching else MAIN_NAME
    if not payload or not other:
        return payload, day, f"{source}."
    try:
        compared, note = compare_rates(payload, other, switching)
    except Exception as e:  # the comparison must never keep rates from being served
        compared, note = None, f" Comparison failed: {describe_error(e)}."
    return compared or main, day, f"{source if compared else MAIN_NAME}.{note}"


def describe_choice():
    """One line for the log: which rates are in use, and what the comparison found."""
    payload, _, note = choose_rates()
    if not payload:
        return "No rates to serve yet."
    return f"Serving {len(payload['conversion_rates'])} rates from {note}"


def update_exchange_rates():
    """Keep the rates in memory up to date, forever. The first update happens straight away."""
    failures = 0
    described = None
    while True:
        try:
            fetch_rates()
            failures = 0
            delay = POLL_SECONDS
            print("Exchange rates updated.")
        except Exception as e:
            delay = RETRY_SECONDS[failures] if failures < len(RETRY_SECONDS) else POLL_SECONDS
            failures += 1
            print(f"Exchange rate update failed: {describe_error(e)}. Next try in {delay // 60} minutes.")
        if exchange_data:
            _first_update_tried.set()  # startup doesn't wait for the comparison
        try:
            update_backup()
        except Exception as e:
            print("Backup rates update failed:", describe_error(e))
        if (description := describe_choice()) != described:
            print(description)
            described = description
        _first_update_tried.set()
        _first_check_tried.set()
        time.sleep(delay)


# ─────────────────────────────────────────
# Routes
# ─────────────────────────────────────────

HISTORY_UNAVAILABLE = "Historical data is not available right now."

def is_valid_date(value):
    """True only for a real calendar date written as YYYY-MM-DD."""
    try:
        # Comparing back rejects unpadded forms such as 2026-1-5, which strptime accepts
        return datetime.strptime(value, "%Y-%m-%d").date().isoformat() == value
    except ValueError:
        return False


@app.route('/rates', methods=['GET'])
def get_rates():
    payload, _, _ = choose_rates()
    if not payload:
        return jsonify({"error": "Exchange rate data is not yet available."}), 503
    return jsonify(payload)


@app.route('/rates/historical', methods=['GET'])
def get_historical_rates():
    """
    Returns all currency rates for a specific date.

    Query params:
      date - YYYY-MM-DD (required)

    Response: { "base_code": "USD", "conversion_rates": { "EUR": 0.92, ... } }
    """
    date_str = request.args.get('date')
    if not date_str:
        return jsonify({"error": "date parameter required (YYYY-MM-DD)"}), 400
    if not is_valid_date(date_str):
        return jsonify({"error": "date must be a valid date (YYYY-MM-DD)"}), 400

    try:
        with db_connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT currency, rate FROM daily_rates WHERE date = %s::date", (date_str,))
            rows = cur.fetchall()
            cur.close()
    except RuntimeError as e:
        print("Historical endpoint unavailable:", describe_error(e))
        return jsonify({"error": HISTORY_UNAVAILABLE}), 503
    except Exception as e:
        print("Historical endpoint error:", describe_error(e))
        return jsonify({"error": "Failed to retrieve historical data."}), 500

    if not rows:
        return jsonify({"error": f"No data available for {date_str}"}), 404

    return jsonify({
        "base_code": "USD",
        "conversion_rates": {row[0]: float(row[1]) for row in rows}
    })


@app.route('/history', methods=['GET'])
def get_history():
    """
    Returns daily historical rates for a currency pair derived from USD base.

    Query params:
      base   - the base currency code  (e.g. USD, EUR, GBP)  default: USD
      symbol - the target currency     (e.g. EUR, JPY, AED)  required
      from   - start date YYYY-MM-DD                         default: 90 days ago
      to     - end date   YYYY-MM-DD                         default: today

    Response: { "base": "EUR", "symbol": "GBP", "rates": { "2025-01-01": 0.8523, ... } }

    Derivation: cross_rate = usd_to_symbol / usd_to_base
    (If base is USD, usd_to_base is always 1.)
    """
    base   = request.args.get("base",   "USD").upper()
    symbol = request.args.get("symbol", "").upper()
    date_from = request.args.get("from", (datetime.utcnow().date() - timedelta(days=90)).isoformat())
    date_to   = request.args.get("to",   datetime.utcnow().date().isoformat())

    if not symbol:
        return jsonify({"error": "symbol parameter is required"}), 400
    for name, value in (("from", date_from), ("to", date_to)):
        if not is_valid_date(value):
            return jsonify({"error": f"{name} must be a valid date (YYYY-MM-DD)"}), 400

    try:
        with db_connection() as conn:
            cur = conn.cursor()

            # Fetch USD→symbol and USD→base rows in one query
            cur.execute("""
                SELECT date, currency, rate
                FROM daily_rates
                WHERE date BETWEEN %s AND %s
                  AND currency = ANY(%s)
                ORDER BY date ASC
            """, (date_from, date_to, [base, symbol]))

            rows = cur.fetchall()
            cur.close()

        # Organise into {date: {currency: rate}}
        by_date = {}
        for date, currency, rate in rows:
            key = date.isoformat()
            if key not in by_date:
                by_date[key] = {}
            by_date[key][currency] = float(rate)

        # Derive cross rate for each date
        result = {}
        for date_str, day_rates in sorted(by_date.items()):
            usd_to_symbol = day_rates.get(symbol)
            usd_to_base   = day_rates.get(base, 1.0) if base != "USD" else 1.0

            if usd_to_symbol is None or usd_to_base == 0:
                continue  # Skip dates with incomplete data

            result[date_str] = round(usd_to_symbol / usd_to_base, 8)

        return jsonify({
            "base":   base,
            "symbol": symbol,
            "from":   date_from,
            "to":     date_to,
            "rates":  result
        })

    except RuntimeError as e:
        # No database configured, e.g. local dev
        print("History endpoint unavailable:", describe_error(e))
        return jsonify({"error": HISTORY_UNAVAILABLE}), 503
    except Exception as e:
        print("History endpoint error:", describe_error(e))
        return jsonify({"error": "Failed to retrieve historical data."}), 500


# Visit counts and the owner's dashboard
usage_totals = usage.register(
    app, limiter, db_connection, describe_error,
    now=lambda: datetime.utcfromtimestamp(time.time()),
    # Includes currencies the comparison leaves out: their own pages still work
    known_codes=lambda: (exchange_data or backup_data).get("conversion_rates", {}),
)


# ─────────────────────────────────────────
# Startup
# ─────────────────────────────────────────

def prepare_database():
    init_pool()
    init_db()  # no-op if the table already exists
    _database_tried.set()
    # Store today's rates on boot, from the update just made and once they have been compared
    _first_check_tried.wait(BOOT_CHECK_SECONDS)
    retry_daily_store()


if __name__ == '__main__':
    # The poller makes the first update; wait for it, but never let it hold up startup
    thread = threading.Thread(target=update_exchange_rates, daemon=True)
    thread.start()
    _first_update_tried.wait(BOOT_RATES_SECONDS)

    if os.environ.get("DATABASE_URL"):
        # In a thread for the same reason
        database = threading.Thread(target=prepare_database, daemon=True)
        database.start()
        _database_tried.wait(BOOT_DATABASE_SECONDS)

        # Schedule daily storage at midnight UTC, with hourly retries that do nothing
        # once today's rates are stored. A late start still counts.
        scheduler = BackgroundScheduler(timezone="UTC", job_defaults={"misfire_grace_time": 1800})
        scheduler.add_job(store_daily_rates, 'cron', hour=0, minute=5)
        scheduler.add_job(retry_daily_store, 'cron', hour='1-23', minute=5)
        scheduler.start()
    else:
        print("DATABASE_URL not set — history storage disabled (local dev mode).")

    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port)
