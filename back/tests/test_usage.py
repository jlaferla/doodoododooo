"""
Visit counts and the owner's dashboard.

The database is a small stand-in. Set TEST_DATABASE_URL to an empty local Postgres to use that instead.
Run from the repo root: python -m pytest back/tests
"""
import calendar
import json
import logging
import os
import time
from contextlib import contextmanager
from datetime import date, timedelta

import psycopg2
import pytest

from test_db_connections import backend

import usage

NOON = calendar.timegm((2026, 12, 29, 12, 0, 0))
TODAY = date(2026, 12, 29)
PASSWORD = "dummy-stats-password"
BROWSER = {"Origin": "https://fxping.co", "User-Agent": "Mozilla/5.0 (iPhone) Safari/605.1", "Content-Type": "text/plain;charset=UTF-8"}
VISIT = [["visit", "all"], ["device", "phone"], ["site", "google.com"], ["zone", "Asia/Dubai"], ["entry", "rates"]]


class Table:
    """Holds usage_daily and answers the statements in usage.py."""

    def __init__(self):
        self.rows = {}
        self.exists = False
        self.error = None

    @contextmanager
    def connection(self):
        if self.error:
            raise self.error
        self.pending = dict(self.rows)
        yield self

    cursor = lambda self: self
    close = lambda self: None

    def commit(self):
        self.rows = self.pending

    def execute(self, sql, params=()):
        rows = self.pending
        if "CREATE TABLE" in sql:
            self.exists = True
        elif not self.exists:
            raise psycopg2.errors.UndefinedTable("usage_daily does not exist")
        if "SELECT day, metric, item" in sql:
            self.found = [key for key in rows if key[0] in params[0]]
        elif "GROUP BY" in sql:
            first, last, limit = params
            sums, places, found = {}, {}, {}
            for (day, metric, item), total in rows.items():
                if first <= day <= last:
                    sums[metric, item] = [a + b for a, b in zip(sums.get((metric, item), (0, 0)), total)]
            for (metric, item), total in sorted(sums.items(), key=lambda row: (row[0][1] == "other", -row[1][0], -row[1][1], row[0][1])):
                places[metric] = places.get(metric, 0) + 1
                key = metric, item if places[metric] <= limit else "other"
                found[key] = [a + b for a, b in zip(found.get(key, (0, 0)), total)]
            self.found = [(*key, *total) for key, total in found.items()]
        elif "metric = 'visit'" in sql:
            self.found = [(day, count) for (day, metric, _), (count, _s) in rows.items()
                          if metric == "visit" and params[0] <= day <= params[1]]
        elif "MIN(day)" in sql:
            self.found = [(min((day for day, *_ in rows), default=None),)]

    def fetchall(self):
        return self.found

    def execute_values(self, _, sql, rows, page_size):
        assert "ON CONFLICT" in sql
        assert len({row[:3] for row in rows}) == len(rows)  # Postgres refuses the same row twice
        for *key, count, seconds in rows:
            held = self.pending.get(tuple(key), (0, 0))
            self.pending[tuple(key)] = (held[0] + count, held[1] + seconds)

    def drop(self):
        self.rows, self.exists = {}, False

    def all(self):
        return self.rows


class Postgres:
    def __init__(self, url):
        self.url = url
        self.error = None
        self.drop()

    def drop(self):
        with self.connection() as conn:
            conn.cursor().execute("DROP TABLE IF EXISTS usage_daily")
            conn.commit()

    @contextmanager
    def connection(self):
        if self.error:
            raise self.error
        conn = psycopg2.connect(self.url)
        try:
            yield conn
        finally:
            conn.close()

    def all(self):
        with self.connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT to_regclass('usage_daily')")
            if cur.fetchone() == (None,):  # nothing has been saved yet
                return {}
            cur.execute("SELECT day, metric, item, count, total_seconds FROM usage_daily")
            return {row[:3]: row[3:] for row in cur.fetchall()}


@pytest.fixture
def db(monkeypatch):
    url = os.environ.get("TEST_DATABASE_URL")
    table = Postgres(url) if url else Table()
    if not url:
        monkeypatch.setattr(usage.psycopg2.extras, "execute_values", table.execute_values)
    totals = backend.usage_totals
    monkeypatch.setattr(totals, "db_connection", table.connection)
    monkeypatch.setattr(totals, "waiting", {})
    monkeypatch.setattr(totals, "table_ready", False)
    monkeypatch.setattr(usage, "SAVE_SECONDS", 3600)
    monkeypatch.setattr(time, "time", lambda: NOON)
    monkeypatch.setattr(backend, "exchange_data", {})
    monkeypatch.setenv("STATS_PASSWORD", PASSWORD)
    monkeypatch.setattr(backend.limiter, "enabled", False)
    yield table
    totals.save()


@pytest.fixture
def client(db):
    return backend.app.test_client()


@pytest.fixture
def limited(monkeypatch, client):
    backend.limiter.reset()
    monkeypatch.setattr(backend.limiter, "enabled", True)
    yield client
    backend.limiter.reset()


def send(client, events, **headers):
    body = events if isinstance(events, (str, bytes)) else json.dumps({"events": events})
    response = client.post("/usage", data=body, headers={**BROWSER, **headers})
    assert (response.status_code, response.data) == (204, b"")


def saved(db):
    """{(metric, item): (count, seconds)} for today."""
    backend.usage_totals.save()
    return {(metric, item): tuple(total) for (day, metric, item), total in db.all().items() if day == TODAY}


def stats(client, password=PASSWORD, query="?days=7", **headers):
    return client.get("/stats" + query, headers={"Authorization": f"Bearer {password}", **headers})


# ── Counting ────────────────────────────────────────────────────

def test_totals_add_up(client, db):
    send(client, [*VISIT, ["page", "rates"], ["time", "rates", 40]])
    assert db.all() == {}  # visitors never wait for the database
    send(client, [*VISIT, ["page", "rates"], ["time", "rates", 2], ["time", "rates", 3]])
    expected = {("visit", "all"): (2, 0), ("device", "phone"): (2, 0), ("site", "google.com"): (2, 0),
                ("zone", "Asia/Dubai"): (2, 0), ("entry", "rates"): (2, 0), ("hour", "12"): (2, 0),
                ("page", "rates"): (2, 45)}
    assert saved(db) == expected
    send(client, [["page", "rates"], ["page", "chart:GBP"]])
    assert saved(db) == {**expected, ("page", "rates"): (3, 45), ("page", "chart:GBP"): (1, 0)}


ACCEPTED = [
    ["device", "tablet"], ["site", "direct"], ["site", "news.example.co.uk"], ["campaign", "news_dec.26"],
    ["zone", "UTC"], ["zone", "America/Argentina/Buenos_Aires"], ["zone", "Etc/GMT-4"], ["zone", "Asia/Calcutta"],
    ["site", "xn--e1afmkfd.xn--p1ai"], ["site", "t.co"], ["visit_tool", "table"], ["step", "rates>chart"],
    ["page", "post:what-is-fx-margin"], ["page", "notfound"], ["visit_page", "fees"], ["visit_tool", "any"],
    ["convert", "USD-EUR"], ["check", "GBP-KWD"], ["chart", "USD-JPY"], ["fee_band", "Typical retail"],
    ["partner", "fee_checker_button"], ["export", "csv"], ["period", "1Y"],
]


@pytest.mark.parametrize("event", ACCEPTED, ids=lambda event: "-".join(event))
def test_known_events_are_counted(client, db, event):
    send(client, [event])
    assert saved(db) == {tuple(event): (1, 0)}


DROPPED = {
    "unknown-metric": ["amount", "1000"], "hour-is-ours-to-set": ["hour", "03"], "amount-in-pair": ["convert", "USD-1000"],
    "lower-case-pair": ["convert", "usd-eur"], "full-address": ["page", "/rates?amount=1000"],
    "address-as-site": ["site", "https://example.com/a?b=1"], "site-without-dot": ["site", "localhost"],
    "long-site": ["site", "a" * 60 + ".com"], "ip-site": ["site", "203.0.113.9"], "ipv6-site": ["site", "[2001:db8::1]"],
    "ip-with-dot": ["site", "203.0.113.9."], "minus-site": ["site", "-1.example.com"], "plus-site": ["site", "+1.example.com"],
    "equals-site": ["site", "=1.example.com"], "at-site": ["site", "@a.example.com"], "minus-inside": ["site", "a.-b.com"],
    "invented-zone": ["zone", "Mars/Olympus"], "zone-without-area": ["zone", "Dubai"], "ip-like-campaign": ["campaign", "10.0.0.1"], "campaign-spaces": ["campaign", "a b"],
    "long-campaign": ["campaign", "a" * 31], "zone-free-text": ["zone", "my house"], "unknown-page": ["page", "admin"],
    "slug-with-slash": ["page", "post:a/b"], "long-slug": ["page", "post:" + "a" * 81], "unknown-band": ["fee_band", "4.2%"],
    "trailing-newline": ["page", "rates\n"], "digits-not-ascii": ["campaign", "a\u0663"], "number-item": ["page", 5],
    "nothing": [], "one-part": ["page"], "extra-part": ["page", "rates", 5], "nested": ["page", ["rates"]],
    "object": {"page": "rates"}, "null": None, "time-without-seconds": ["time", "rates"], "time-text": ["time", "rates", "5"],
    "time-decimal": ["time", "rates", 1.5], "time-true": ["time", "rates", True], "time-negative": ["time", "rates", -5],
    "time-zero": ["time", "rates", 0], "time-unknown-page": ["time", "x", 5], "list-metric": [["page"], "rates"],
}


@pytest.mark.parametrize("event", DROPPED.values(), ids=DROPPED.keys())
def test_anything_else_is_dropped(client, db, event):
    send(client, [event, ["page", "about"]])
    assert saved(db) == {("page", "about"): (1, 0)}


@pytest.mark.parametrize("body", [
    "", "not json", "null", "5", "[]", '{"events": null}', '{"events": {"0": 1}}', "[" * 8000, b"\xff\xfe",
    '{"events": [["time", "rates", ' + "9" * 5000 + "]]}", json.dumps({"events": [["page", "rates"]], "pad": "x" * 8192}),
], ids=["empty", "text", "null", "number", "list", "no-events", "object", "deep", "bytes", "huge-number", "too-large"])
def test_junk_is_ignored(client, db, body):
    send(client, body)
    assert saved(db) == {}


@pytest.mark.parametrize("headers", [
    {"Origin": "https://example.com"}, {"Origin": "null"}, {"Origin": ""}, {"Origin": "https://fxping.co.example"},
    {"User-Agent": ""}, {"User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)"}, {"User-Agent": "HeadlessChrome/140"},
    {"User-Agent": "python-requests/2.32"},
], ids=str)
def test_other_sites_and_bots_are_ignored(client, db, headers):
    send(client, VISIT, **headers)
    assert saved(db) == {}


def test_numbers_are_limited(client, db):
    send(client, [["time", "rates", 10 ** 12]])
    send(client, [["visit", "all"]] * 5)
    send(client, [["page", "about"]] * 100)
    totals = saved(db)
    assert totals["page", "rates"] == (0, 1800)
    assert totals["visit", "all"] == (1, 0)
    assert totals["page", "about"] == (60, 0)


def test_only_known_currencies(client, db, monkeypatch):
    monkeypatch.setattr(backend, "exchange_data", {"conversion_rates": {"USD": 1, "EUR": 0.8}})
    send(client, [["convert", "USD-EUR"], ["convert", "USD-QQQ"], ["page", "chart:EUR"], ["page", "chart:QQQ"], ["time", "chart:QQQ", 5]])
    assert saved(db) == {("convert", "USD-EUR"): (1, 0), ("page", "chart:EUR"): (1, 0)}


def test_different_items_are_limited(client, db, monkeypatch):
    monkeypatch.setattr(usage, "MAX_ITEMS", 3)
    for start in (0, 10):  # the second round finds the first in the database
        send(client, [["site", f"s{n}.example"] for n in range(start, start + 10)])
        totals = saved(db)
    assert len(totals) == 4
    assert totals["site", "other"] == (17, 0)
    send(client, [["site", "s0.example"], ["visit", "all"]])
    assert saved(db)["site", "s0.example"] == (2, 0)
    assert saved(db)["visit", "all"] == (1, 0)


def test_what_we_expect_is_counted_even_after_junk(client, db, monkeypatch):
    monkeypatch.setattr(backend, "exchange_data", {"conversion_rates": {a + b + c: 1 for a in "ABCDEFGH" for b in "ABCDEFGH" for c in "ABCDEFGH"}
                                                   | {"USD": 1, "EUR": 0.8, "QQQ": 5}})
    codes = [code for code in backend.exchange_data["conversion_rates"] if code not in ("USD", "EUR", "QQQ")][:320]
    junk = [["site", f"s{n}.example"] for n in range(320)] + [["page", f"post:p{n}"] for n in range(320)]
    junk += [["convert", f"{code}-QQQ"] for code in codes] + [["campaign", f"c{n}"] for n in range(320)]
    for start in range(0, len(junk), 60):
        send(client, junk[start:start + 60])
    expected = [["site", "google.com"], ["site", "reddit.com"], ["site", "direct"], ["page", "rates"], ["page", "chart:QQQ"],
                ["page", "post:what-is-fx-margin"], ["convert", "USD-EUR"], ["zone", "Asia/Dubai"], ["step", "rates>chart"]]
    send(client, expected)
    totals = saved(db)
    assert [totals.get(tuple(event)) for event in expected] == [(1, 0)] * len(expected)
    assert [totals[metric, "other"][0] for metric in ("site", "page", "convert", "campaign")] == [20] * 4
    assert sum(metric == "campaign" for metric, _ in totals) == usage.MAX_ITEMS + 1


def test_the_table_is_made_again_if_it_disappears(client, db):
    send(client, [["page", "rates"]])
    assert len(saved(db)) == 1
    db.drop()
    send(client, [["page", "about"]])
    assert saved(db) == {("page", "about"): (1, 0)}
    db.drop()
    response = stats(client)
    assert (response.status_code, response.get_json()["since"]) == (200, None)


def test_days_change_at_midnight_utc(client, db, monkeypatch):
    midnight = calendar.timegm((2026, 12, 29, 0, 0, 0))
    for moment in (midnight - 1, midnight):
        monkeypatch.setattr(time, "time", lambda: moment)
        send(client, [["visit", "all"]])
    backend.usage_totals.save()
    assert {key: total[0] for key, total in db.all().items()} == {
        (date(2026, 12, 28), "visit", "all"): 1, (date(2026, 12, 28), "hour", "23"): 1,
        (date(2026, 12, 29), "visit", "all"): 1, (date(2026, 12, 29), "hour", "00"): 1}


def test_saves_by_itself(client, db, monkeypatch):
    monkeypatch.setattr(usage, "SAVE_SECONDS", 0.05)
    for _ in range(2):  # and again after the first time
        send(client, [["page", "rates"]])
        deadline = time.monotonic() + 5
        while backend.usage_totals.timer and time.monotonic() < deadline:
            time.sleep(0.01)
    backend.usage_totals.save()
    assert db.all()[TODAY, "page", "rates"][0] == 2


def test_a_database_problem_only_loses_counts(client, db, monkeypatch, capfd):
    monkeypatch.setattr(backend, "exchange_data", {"conversion_rates": {"USD": 1}})
    db.error = psycopg2.OperationalError("password for dummy-user at db.invalid")
    send(client, [["visit", "all"]])
    backend.usage_totals.save()
    assert client.get("/rates").status_code == 200
    response = stats(client)
    assert (response.status_code, response.get_json()) == (500, {"error": "The numbers are not available right now."})
    db.error = None
    send(client, [["page", "rates"]])
    assert saved(db) == {("page", "rates"): (1, 0)}
    out, err = capfd.readouterr()
    assert "Usage counts not saved: OperationalError" in out
    assert "db.invalid" not in out + err


def test_nothing_about_the_visitor_is_kept_or_logged(client, db, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    client.post("/usage", data=json.dumps({"events": VISIT}), headers={**BROWSER, "X-Forwarded-For": "203.0.113.9"})
    for line in ("POST /usage HTTP/1.1", "POST /usage?a=1 HTTP/1.1", "\x1b[32mPOST /usage HTTP/1.1\x1b[0m"):
        logging.getLogger("werkzeug").info(f'203.0.113.9 - - [29/Dec/2026 12:00:00] "{line}" 204 -')
    kept = str(saved(db)) + caplog.text + "".join(capfd.readouterr())
    assert "203.0.113.9" not in kept and "iPhone" not in kept


@pytest.mark.parametrize("line", [
    "GET /rates HTTP/1.1", "GET /stats?days=30 HTTP/1.1", "GET /stats?days=/usage HTTP/1.1", 'GET /stats?"POST /usage HTTP/1.1',
    '\x1b[33mGET /stats?x="POST /usage HTTP/1.1\x1b[0m', "GET /usage HTTP/1.1", "POST /usages HTTP/1.1",
])
def test_other_requests_stay_in_the_log(caplog, line):
    caplog.set_level(logging.DEBUG)
    text = f'203.0.113.9 - - [29/Dec/2026 12:00:00] "{line}" 401 -'
    logging.getLogger("werkzeug").info(text)
    assert caplog.messages == [text]


# ── Limits ──────────────────────────────────────────────────────

def test_counting_does_not_use_up_the_rates_allowance(limited, db, monkeypatch):
    monkeypatch.setattr(backend, "exchange_data", {"conversion_rates": {"USD": 1}})
    for _ in range(100):
        send(limited, [["page", "rates"]])
    assert saved(db) == {("page", "rates"): (30, 0)}
    assert [limited.get("/rates").status_code for _ in range(61)] == [200] * 60 + [429]


def test_wrong_passwords_are_limited(limited):
    assert [stats(limited).status_code for _ in range(15)] == [200] * 15
    assert [stats(limited, "wrong-password").status_code for _ in range(12)] == [401] * 10 + [429] * 2
    blocked = stats(limited)
    assert blocked.status_code == 429
    assert blocked.headers["Cache-Control"] == "no-store"
    other = limited.get("/stats", headers={"Authorization": f"Bearer {PASSWORD}", "X-Forwarded-For": "203.0.113.9"})
    assert other.status_code == 200


# ── The dashboard's numbers ─────────────────────────────────────

def test_stats_compare_two_periods(client, db, monkeypatch):
    for ago, visits in ((0, 3), (6, 2), (7, 4), (13, 1), (14, 9)):
        monkeypatch.setattr(time, "time", lambda: NOON - ago * 86400)
        for _ in range(visits):
            send(client, [["visit", "all"], ["time", "rates", 10]])
    monkeypatch.setattr(time, "time", lambda: NOON)
    body = stats(client).get_json()
    assert body == {
        "days": 7, "from": "2026-12-23", "to": "2026-12-29", "since": "2026-12-15",
        "visits_by_day": {"2026-12-23": 2, "2026-12-29": 3},
        "current": {"visit": {"all": [5, 0]}, "hour": {"12": [5, 0]}, "page": {"rates": [0, 50]}},
        "compare": {  # without today: 22 to 28 December against 15 to 21 December
            "from": "2026-12-15",
            "full": {"visit": {"all": [6, 0]}, "hour": {"12": [6, 0]}, "page": {"rates": [0, 60]}},
            "before": {"visit": {"all": [10, 0]}, "hour": {"12": [10, 0]}, "page": {"rates": [0, 100]}},
        },
    }
    assert stats(client, query="").get_json()["current"]["visit"] == {"all": [19, 0]}
    assert stats(client, query="?days=90").get_json()["from"] == (TODAY - timedelta(days=89)).isoformat()


def test_stats_before_anything_is_counted(client):
    body = stats(client).get_json()
    assert (body["since"], body["visits_by_day"], body["current"]) == (None, {}, {})
    assert (body["compare"]["full"], body["compare"]["before"]) == ({}, {})


def test_long_lists_are_shortened_without_losing_counts(client, db, monkeypatch):
    for day in range(3):  # 400 different sites a day would be too many, so spread them over days
        monkeypatch.setattr(time, "time", lambda: NOON - day * 86400)
        for start in range(0, 180, 60):
            send(client, [["site", f"d{day}n{n}.example"] for n in range(start, start + 60)])
        send(client, [["site", "google.com"], ["site", "d0n0.example"], ["visit", "all"]])
    monkeypatch.setattr(time, "time", lambda: NOON)
    sites = stats(client).get_json()["current"]["site"]
    assert len(sites) == usage.MAX_ITEMS + 1
    assert (sites["google.com"], sites["d0n0.example"]) == ([3, 0], [4, 0])
    assert sum(count for count, _ in sites.values()) == 3 * 182


@pytest.mark.parametrize("days", ["", "8", "-7", "7 ", "x", "1e9"])
def test_other_periods_are_refused(client, days):
    assert client.get("/stats", query_string={"days": days}, headers={"Authorization": f"Bearer {PASSWORD}"}).status_code == 400


@pytest.mark.parametrize("header", [None, "", PASSWORD, "Bearer", "Bearer ", f"bearer {PASSWORD}", f"Bearer {PASSWORD}x",
                                    f"Bearer {PASSWORD[:-1]}", "Basic abc", "Bearer \u00e9"], ids=str)
def test_wrong_password(client, header):
    response = client.get("/stats", headers={} if header is None else {"Authorization": header})
    assert (response.status_code, response.get_json()) == (401, {"error": "Wrong password."})
    assert response.headers["Cache-Control"] == "no-store"


@pytest.mark.parametrize("password", [None, "", "short", "eleven-char", "           x           ", "pässword-long-enough"])
def test_not_set_up(client, monkeypatch, password):
    if password is None:
        monkeypatch.delenv("STATS_PASSWORD")
    else:
        monkeypatch.setenv("STATS_PASSWORD", password)
    for given in (password or "", ""):
        response = client.get("/stats", headers={"Authorization": f"Bearer {given}".encode("latin-1", "ignore").decode("latin-1")})
        assert (response.status_code, response.get_json()) == (503, {"error": "The dashboard is not set up."})


def test_password_is_never_in_replies_or_logs(client, db, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    replies = [stats(client), stats(client, "a-wrong-password")]
    db.error = psycopg2.OperationalError("down")
    replies.append(stats(client))
    text = "".join(reply.get_data(as_text=True) + str(reply.headers) for reply in replies)
    text += caplog.text + "".join(capfd.readouterr())
    assert PASSWORD not in text and "a-wrong-password" not in text


def test_only_our_site_may_read_the_stats(client):
    ask = {"Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization"}
    for origin, allowed in (("https://fxping.co", True), ("https://example.com", False)):
        preflight = client.options("/stats", headers={"Origin": origin, **ask})
        assert (preflight.headers.get("Access-Control-Allow-Origin") == origin) is allowed
        assert (stats(client, Origin=origin).headers.get("Access-Control-Allow-Origin") == origin) is allowed
        if allowed:
            assert "authorization" in preflight.headers["Access-Control-Allow-Headers"].lower()
