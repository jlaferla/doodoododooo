"""
Our own visit counts: POST /usage adds to daily totals, GET /stats reads them for the owner.

Counts, never people: no cookies or ids, no IP address or browser name kept or logged, and nothing
stored but one number per day and thing counted. Whatever isn't listed under RULES is dropped.
"""
import hmac
import json
import logging
import os
import re
import threading
from datetime import timedelta

import psycopg2.extras
from flask import jsonify, request

ORIGINS = {"https://fxping.co", "https://www.fxping.co"}
BOTS = re.compile(r"bot|crawl|spider|slurp|headless|preview|lighthouse|monitor|python|curl|wget", re.I)
MAX_BYTES = 8192
MAX_EVENTS = 60  # in one request
MAX_SECONDS = 1800  # on one page view
MAX_ITEMS = 300  # different items per day and metric; later ones are counted together as "other"
SAVE_SECONDS = 30  # totals wait in memory this long, so visitors never wait for the database
MIN_PASSWORD = 12
PERIODS = {"7": 7, "30": 30, "90": 90}

PAGES = ["convert", "rates", "fees", "chart", "guides", "post", "about", "privacy", "terms", "notfound"]
ONE_OF_PAGES = "|".join(PAGES)
PAGE = r"convert|rates|fees|guides|about|privacy|terms|notfound|chart:[A-Z]{3}|post:(?=.{1,80}$)[a-z0-9]+(-[a-z0-9]+)*"
PAIR = r"[A-Z]{3}-[A-Z]{3}"

# What can be counted, and what the counted item may look like
RULES = {metric: re.compile(f"(?:{pattern})", re.ASCII) for metric, pattern in {
    "visit": "all",
    "device": "phone|tablet|computer",
    "site": r"direct|(?=.{4,60}$)[a-z0-9-]+(\.[a-z0-9-]+)+",  # the site a visit came from
    "campaign": r"[a-z][a-z0-9_.-]{0,29}",
    "zone": r"UTC|(?=.{1,40}$)[A-Z][A-Za-z_]+(/[A-Za-z0-9_+-]+){1,2}",  # time zone, such as Asia/Dubai
    "entry": ONE_OF_PAGES,
    "step": f"({ONE_OF_PAGES})>({ONE_OF_PAGES})",
    "page": PAGE,
    "visit_page": ONE_OF_PAGES,  # visits that opened the page at all
    "visit_tool": "any|convert|fee_check|export|period|sort|filter|theme",  # visits that used the tool at all
    "convert": PAIR,
    "check": PAIR,
    "chart": PAIR,
    "fee_band": "Favourable|Excellent|Typical retail|Above average|Expensive",
    "partner": "converter|fee_checker_banner|fee_checker_button",
    "export": "csv|json",
    "period": "7D|1M|3M|6M|1Y",
}.items()}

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
        if not rule or not rule.fullmatch(item):
            continue
        codes = re.findall(r"\b[A-Z]{3}\b", item) if metric in ("page", "time", "convert", "check", "chart") else []
        if known_codes and not known_codes.issuperset(codes):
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

    def __init__(self, db_connection, describe_error):
        self.db_connection = db_connection
        self.describe_error = describe_error
        self.waiting = {}  # {(day, metric): {item: [count, seconds]}}
        self.timer = None
        self.lock = threading.Lock()
        self.saving = threading.Lock()  # one writer at a time, so MAX_ITEMS holds
        self.table_ready = False

    @staticmethod
    def add_to(items, item, count, seconds, limit=MAX_ITEMS):
        """`items` holds every item of one day and metric."""
        if item not in items and len(items) >= limit:
            item = "other"
        total = items.setdefault(item, [0, 0])
        total[0] += count
        total[1] += seconds

    def add(self, day, events):
        with self.lock:
            for metric, item, count, seconds in events:
                self.add_to(self.waiting.setdefault((day, metric), {}), item, count, seconds)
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
                self.write(waiting)
            except Exception as e:
                print("Usage counts not saved:", self.describe_error(e))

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
                    self.add_to(stored.setdefault(key, {}), item, count, seconds)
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

    def read(self, today, days):
        """Totals for the last `days` days including today, and for as many days before those."""
        start = today - timedelta(days=days - 1)
        before = start - timedelta(days=days)
        with self.db_connection() as conn:
            cur = conn.cursor()
            self.prepare(cur)
            cur.execute("""
                SELECT day >= %s, metric, item, SUM(count), SUM(total_seconds)
                FROM usage_daily WHERE day BETWEEN %s AND %s
                GROUP BY 1, 2, 3
            """, (start, before, today))
            totals = cur.fetchall()
            cur.execute("""
                SELECT day, count FROM usage_daily
                WHERE metric = 'visit' AND item = 'all' AND day BETWEEN %s AND %s
            """, (start, today))
            visits = {day.isoformat(): count for day, count in cur.fetchall()}
            cur.execute("SELECT MIN(day) FROM usage_daily")
            since = cur.fetchall()[0][0]
            conn.commit()
            cur.close()
        self.table_ready = True

        periods = {True: {}, False: {}}
        for is_current, metric, item, count, seconds in totals:
            periods[is_current].setdefault(metric, {})[item] = [int(count), int(seconds)]
        return {
            "days": days,
            "from": start.isoformat(),
            "to": today.isoformat(),
            "since": since and since.isoformat(),  # the first day with any counts
            "visits_by_day": visits,
            "current": periods[True],
            "previous": periods[False],
        }


def stats_password():
    """The owner's password, or None when it isn't set, is too short or can't be sent by a browser."""
    password = os.environ.get("STATS_PASSWORD", "").strip()
    return password if len(password) >= MIN_PASSWORD and password.isascii() else None


def register(app, limiter, db_connection, describe_error, now, known_codes):
    """Add both routes. `now` gives the UTC time, `known_codes` the currencies with a rate."""
    totals = Totals(db_connection, describe_error)

    # The web server's own request log includes the visitor's address
    logging.getLogger("werkzeug").addFilter(lambda record: "/usage" not in record.getMessage())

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
            return jsonify(totals.read(now().date(), days))
        except Exception as e:
            print("Stats endpoint error:", describe_error(e))
            return jsonify({"error": "The numbers are not available right now."}), 500

    @app.after_request
    def never_store(response):
        if request.path == "/stats":
            response.headers["Cache-Control"] = "no-store"
        return response

    return totals
