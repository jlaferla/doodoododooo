"""
Our own visit counts: POST /usage adds to daily totals, GET /stats reads them for the owner.

Counts, never people: no cookies or ids, and nothing stored but one number per day and thing counted.
IP addresses and browser names are not stored with the counts, and these requests stay out of our own
request log. (The rate limiter holds addresses in memory for a while, and the host keeps a log of its own.)
Whatever isn't listed under RULES is dropped.
"""
import hmac
import json
import logging
import os
import re
import threading
import zoneinfo
from datetime import timedelta

import psycopg2.errors
import psycopg2.extras
import pytz  # comes with APScheduler
from flask import jsonify, request

ORIGINS = {"https://fxping.co", "https://www.fxping.co"}
BOTS = re.compile(r"bot|crawl|spider|slurp|headless|preview|lighthouse|monitor|python|curl|wget", re.I)
MAX_BYTES = 8192
MAX_EVENTS = 60  # in one request
MAX_SECONDS = 1800  # on one page view
MAX_ITEMS = 300  # different items per day and metric; later ones are counted together as "other"
SAVE_SECONDS = 30  # totals wait in memory this long, so visitors never wait for the database
MIN_PASSWORD = 12
USAGE_LOG_LINE = re.compile(r'\S+ - - \[[^\]]*\] "(\x1b\[[0-9;]*m)*POST /usage[ ?]')  # the start of a line
PERIODS = {"7": 7, "30": 30, "90": 90}

PAGES = ["convert", "rates", "fees", "chart", "guides", "post", "about", "privacy", "terms", "notfound"]
ONE_OF_PAGES = "|".join(PAGES)
PAGE = r"convert|rates|fees|guides|about|privacy|terms|notfound|chart:[A-Z]{3}|post:(?=.{1,80}$)[a-z0-9]+(-[a-z0-9]+)*"
PAIR = r"[A-Z]{3}-[A-Z]{3}"

# What can be counted, and what the counted item may look like
RULES = {metric: re.compile(f"(?:{pattern})", re.ASCII) for metric, pattern in {
    "visit": "all",
    "device": "phone|tablet|computer",
    # The site a visit came from. A name ends in letters, unlike an IP address.
    "site": r"direct|(?=.{4,60}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]",
    "campaign": r"[a-z][a-z0-9_.-]{0,29}",
    "zone": r"[A-Z][A-Za-z0-9_+/-]{1,39}",  # time zone, such as Asia/Dubai; must also be in ZONES
    "entry": ONE_OF_PAGES,
    "step": f"({ONE_OF_PAGES})>({ONE_OF_PAGES})",
    "page": PAGE,
    "visit_page": ONE_OF_PAGES,  # visits that opened the page at all
    "visit_tool": "any|convert|fee_check|table|export|period|sort|filter|theme",  # visits that used the tool at all
    "convert": PAIR,
    "check": PAIR,
    "chart": PAIR,
    "fee_band": "Favourable|Excellent|Typical retail|Above average|Expensive",
    "partner": "converter|fee_checker_banner|fee_checker_button",
    "export": "csv|json",
    "period": "7D|1M|3M|6M|1Y",
}.items()}

# Browsers also use older names, such as Asia/Calcutta, which not every system lists
ZONES = zoneinfo.available_timezones() | set(pytz.all_timezones)

# Junk can fill up MAX_ITEMS, so what we expect to see has a place of its own
EXPECTED_SITES = {"direct", *"""
    google.com google.co.uk google.ae google.co.in google.co.za google.com.au google.ca google.de google.fr
    com.google.android.googlequicksearchbox bing.com duckduckgo.com search.yahoo.com uk.search.yahoo.com ecosia.org
    search.brave.com startpage.com yandex.ru baidu.com chatgpt.com perplexity.ai gemini.google.com copilot.microsoft.com
    claude.ai facebook.com m.facebook.com l.facebook.com lm.facebook.com instagram.com l.instagram.com reddit.com
    out.reddit.com com.reddit.frontpage linkedin.com lnkd.in com.linkedin.android twitter.com t.co x.com youtube.com
    m.youtube.com pinterest.com tiktok.com threads.net l.threads.net bsky.app t.me quora.com news.ycombinator.com
""".split()}
MAJOR = ["USD", "EUR", "GBP", "AED", "INR", "JPY", "ZAR", "AUD", "CAD", "CHF"]
MAJOR_PAIRS = {f"{a}-{b}" for a in MAJOR for b in MAJOR}


def our_posts():
    """The articles on the site, from the source next to us. Without it they only lose their reserved place."""
    try:
        path = os.path.join(os.path.dirname(__file__), "..", "front", "src", "blogPosts.js")
        with open(path, encoding="utf-8") as source:
            return {f"post:{slug}" for slug in re.findall(r"""slug:\s*["'`]([a-z0-9-]+)["'`]""", source.read())}
    except OSError:
        return set()


CREATE_TABLE = """
    CREATE TABLE IF NOT EXISTS usage_daily (
        day           DATE         NOT NULL,
        metric        VARCHAR(20)  NOT NULL,
        item          VARCHAR(100) NOT NULL,
        count         BIGINT       NOT NULL DEFAULT 0,
        total_seconds BIGINT       NOT NULL DEFAULT 0,
        PRIMARY KEY (day, metric, item)
    );
"""


def read_events(body, known_codes):
    """Turn a request body into (metric, item, count, seconds). Anything unexpected is left out."""
    data = json.loads(body)
    events = data.get("events") if isinstance(data, dict) else None
    result = []
    visits = 0
    for event in events[:MAX_EVENTS] if isinstance(events, list) else []:
        if not isinstance(event, list) or not 2 <= len(event) <= 3:
            continue
        metric, item = event[0], event[1]
        timed = metric == "time"  # ["time", page, seconds]
        if not isinstance(metric, str) or not isinstance(item, str) or timed != (len(event) == 3):
            continue
        rule = RULES.get("page" if timed else metric)
        if not rule or not rule.fullmatch(item) or (metric == "zone" and item not in ZONES):
            continue
        codes = re.findall(r"\b[A-Z]{3}\b", item) if metric in ("page", "time", "convert", "check", "chart") else []
        if known_codes and not all(code in known_codes for code in codes):
            continue
        if timed:
            if type(event[2]) is int and event[2] > 0:
                result.append(("page", item, 0, min(event[2], MAX_SECONDS)))
            continue
        if metric == "visit":
            visits += 1
            if visits > 1:
                continue
        result.append((metric, item, 1, 0))
    return result


class Totals:
    """Adds up counts in memory and writes them to the database every SAVE_SECONDS."""

    def __init__(self, db_connection, describe_error, known_codes):
        self.db_connection = db_connection
        self.describe_error = describe_error
        self.known_codes = known_codes
        self.posts = our_posts()
        self.waiting = {}  # {(day, metric): {item: [count, seconds]}}
        self.timer = None
        self.lock = threading.Lock()
        self.saving = threading.Lock()  # one writer at a time, so MAX_ITEMS holds
        self.table_ready = False

    def is_expected(self, metric, item):
        """Items that always get a place. There are only so many of them."""
        if metric == "site":
            return item in EXPECTED_SITES
        if metric in ("convert", "check", "chart"):
            return item in MAJOR_PAIRS
        if metric == "page":
            kind, _, name = item.partition(":")
            return name in self.known_codes() if kind == "chart" else item in self.posts or not name
        return metric != "campaign"  # every other metric has a fixed list

    def add_to(self, items, metric, item, count, seconds):
        """`items` holds every item of one day and metric."""
        if item not in items and not self.is_expected(metric, item):
            if sum(not self.is_expected(metric, held) for held in items) >= MAX_ITEMS:
                item = "other"
        total = items.setdefault(item, [0, 0])
        total[0] += count
        total[1] += seconds

    def add(self, day, events):
        with self.lock:
            for metric, item, count, seconds in events:
                self.add_to(self.waiting.setdefault((day, metric), {}), metric, item, count, seconds)
            if self.waiting and not self.timer:
                self.timer = threading.Timer(SAVE_SECONDS, self.save)
                self.timer.daemon = True
                self.timer.start()

    def save(self):
        """Write what is waiting. If the database can't be reached, those counts are lost and nothing else is."""
        with self.saving:
            with self.lock:
                waiting, self.waiting = self.waiting, {}
                if self.timer:
                    self.timer.cancel()
                self.timer = None
            if not waiting:
                return
            try:
                self.with_table(self.write, waiting)
            except Exception as e:
                print("Usage counts not saved:", self.describe_error(e))

    def with_table(self, action, *args):
        """Run `action`, once more if the table turns out to be gone."""
        try:
            return action(*args)
        except psycopg2.errors.UndefinedTable:
            self.table_ready = False
            return action(*args)

    def prepare(self, cur):
        if not self.table_ready:
            cur.execute(CREATE_TABLE)

    def write(self, waiting):
        with self.db_connection() as conn:
            cur = conn.cursor()
            self.prepare(cur)
            cur.execute("SELECT day, metric, item FROM usage_daily WHERE day = ANY(%s::date[])",
                        (sorted({day for day, _ in waiting}),))
            stored = {}
            for day, metric, item in cur.fetchall():
                stored.setdefault((day, metric), {})[item] = [0, 0]
            for key, items in waiting.items():
                for item, (count, seconds) in items.items():
                    self.add_to(stored.setdefault(key, {}), key[1], item, count, seconds)
            rows = [(day, metric, item, count, seconds) for (day, metric), items in stored.items()
                    for item, (count, seconds) in sorted(items.items()) if count or seconds]
            psycopg2.extras.execute_values(
                cur,
                """
                INSERT INTO usage_daily (day, metric, item, count, total_seconds)
                VALUES %s
                ON CONFLICT (day, metric, item) DO UPDATE
                SET count = usage_daily.count + EXCLUDED.count,
                    total_seconds = usage_daily.total_seconds + EXCLUDED.total_seconds
                """,
                rows,
                page_size=1000
            )
            conn.commit()
            cur.close()
        self.table_ready = True

    @staticmethod
    def sums(cur, first, last):
        """{metric: {item: [count, seconds]}} for a run of days, with the smallest items added up as "other"."""
        cur.execute("""
            WITH sums AS (
                SELECT metric, item, SUM(count) AS count, SUM(total_seconds) AS seconds
                FROM usage_daily WHERE day BETWEEN %s AND %s GROUP BY metric, item
            ), ranked AS (
                SELECT *, ROW_NUMBER() OVER (
                    PARTITION BY metric ORDER BY item = 'other', count DESC, seconds DESC, item) AS place
                FROM sums
            )
            SELECT metric, CASE WHEN place <= %s THEN item ELSE 'other' END, SUM(count), SUM(seconds)
            FROM ranked GROUP BY 1, 2
        """, (first, last, MAX_ITEMS))
        result = {}
        for metric, item, count, seconds in cur.fetchall():
            result.setdefault(metric, {})[item] = [int(count), int(seconds)]
        return result

    def read(self, today, days):
        """
        Totals for the last `days` days including today. To compare, as today isn't over: the same number
        of full days up to yesterday, and as many before those.
        """
        day = timedelta(days=1)
        start = today - (days - 1) * day
        with self.db_connection() as conn:
            cur = conn.cursor()
            self.prepare(cur)
            current = self.sums(cur, start, today)
            full = self.sums(cur, today - days * day, today - day)
            before = self.sums(cur, today - 2 * days * day, today - (days + 1) * day)
            cur.execute("""
                SELECT day, count FROM usage_daily
                WHERE metric = 'visit' AND item = 'all' AND day BETWEEN %s AND %s
            """, (start, today))
            visits = {date.isoformat(): count for date, count in cur.fetchall()}
            cur.execute("SELECT MIN(day) FROM usage_daily")
            since = cur.fetchall()[0][0]
            conn.commit()
            cur.close()
        self.table_ready = True
        return {
            "days": days,
            "from": start.isoformat(),
            "to": today.isoformat(),
            "since": since and since.isoformat(),  # the first day with any counts
            "visits_by_day": visits,
            "current": current,
            "compare": {"from": (today - 2 * days * day).isoformat(), "full": full, "before": before},
        }


def stats_password():
    """The owner's password, or None when it isn't set, is too short or can't be sent by a browser."""
    password = os.environ.get("STATS_PASSWORD", "").strip()
    return password if len(password) >= MIN_PASSWORD and password.isascii() else None


def register(app, limiter, db_connection, describe_error, now, known_codes):
    """Add both routes. `now` gives the UTC time, `known_codes` the currencies with a rate."""
    totals = Totals(db_connection, describe_error, known_codes)

    # The web server's own request log includes the visitor's address. Every other request stays in it.
    logging.getLogger("werkzeug").addFilter(lambda record: not USAGE_LOG_LINE.match(record.getMessage()))

    # A limit of its own: counting never uses up a visitor's allowance for rates
    @app.route("/usage", methods=["POST"])
    @limiter.limit("30 per minute; 300 per hour", on_breach=lambda _: app.response_class(status=204))
    def add_usage():
        agent = request.headers.get("User-Agent", "")
        size = request.content_length or 0
        if request.headers.get("Origin") in ORIGINS and agent and not BOTS.search(agent) and 0 < size <= MAX_BYTES:
            try:
                events = read_events(request.get_data(), known_codes())
                time = now()
                if any(metric == "visit" for metric, *_ in events):
                    events.append(("hour", f"{time.hour:02}", 1, 0))
                totals.add(time.date(), events)
            except Exception:
                pass  # not something our own pages send
        return app.response_class(status=204)

    @app.route("/stats", methods=["GET"])
    @limiter.limit("60 per minute")
    @limiter.limit("10 per 15 minutes", deduct_when=lambda response: response.status_code == 401)
    def get_stats():
        password = stats_password()
        if not password:
            return jsonify({"error": "The dashboard is not set up."}), 503
        given = request.headers.get("Authorization", "").encode()
        if not hmac.compare_digest(given, f"Bearer {password}".encode()):
            return jsonify({"error": "Wrong password."}), 401
        days = PERIODS.get(request.args.get("days", "30"))
        if not days:
            return jsonify({"error": "days must be 7, 30 or 90"}), 400
        try:
            totals.save()
            return jsonify(totals.with_table(totals.read, now().date(), days))
        except Exception as e:
            print("Stats endpoint error:", describe_error(e))
            return jsonify({"error": "The numbers are not available right now."}), 500

    @app.after_request
    def never_store(response):
        if request.path == "/stats":
            response.headers["Cache-Control"] = "no-store"
        return response

    return totals
