"""
Rate updates: failures, retries, startup and the daily store.

The provider is either a fake requests call or a small server on localhost.
Run from the repo root: python -m pytest back/tests
"""
import gzip
import io
import json
import logging
import os
import runpy
import socket
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import flask
import psycopg2
import pytest
import requests
import urllib3
from apscheduler.schedulers.background import BackgroundScheduler

from test_db_connections import FakeServer, backend

KEY = "dummy-provider-key"
DB_PASSWORD = "dummy-db-password"
DATABASE_URL = f"postgres://dummy-db-user:{DB_PASSWORD}@db.invalid/dummy-db"
PRIVATE = [KEY, DB_PASSWORD, "dummy-db-user", "db.invalid"]
PROVIDER_URL = f"https://provider.invalid/v6/{KEY}/latest/USD"

DAY = 86400
TODAY = 1796083200  # the start of 2026-12-01 UTC
OTHERS = {f"X{a}{b}": 1.5 for a in "ABCDEFGHIJ" for b in "ABCDEFGHIJ"}


def rates_reply(eur, updated, **extra):
    return {"result": "success", "base_code": "USD", "time_last_update_unix": updated,
            "conversion_rates": {"USD": 1, "EUR": eur, "GBP": 0.6, **OTHERS}, **extra}


def rows(reply, day="2026-12-01"):
    return {(day, currency): rate for currency, rate in reply["conversion_rates"].items()}


OLD = rates_reply(0.7, TODAY - DAY)
GOOD = rates_reply(0.8, TODAY)
GOOD_ROWS = rows(GOOD)


def without(reply, *names):
    return {name: value for name, value in reply.items() if name not in names}


def with_rates(**rates):
    return {**GOOD, "conversion_rates": {**GOOD["conversion_rates"], **rates}}


class Reply:
    headers = {}

    def __init__(self, body, status=200):
        self.body, self.status_code = body, status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(f"{self.status_code} for url: {PROVIDER_URL}")

    def text(self):
        return self.body if isinstance(self.body, str) else json.dumps(self.body)

    def json(self):
        return json.loads(self.text())

    def iter_content(self, size):
        body = self.text().encode()
        return (body[start:start + size] for start in range(0, len(body), size))

    def __enter__(self):
        return self

    def __exit__(self, *error):
        pass


class Provider:
    """Stands in for requests. Gives each outcome in turn, then repeats the last."""

    def __init__(self, *outcomes):
        self.outcomes = list(outcomes)
        self.calls = []

    def get(self, url, **kwargs):
        self.calls.append(kwargs)
        outcome = self.outcomes.pop(0) if len(self.outcomes) > 1 else self.outcomes[0]
        if isinstance(outcome, BaseException):
            raise outcome
        return outcome


EXCEPTIONS = {
    "connect-timeout": requests.ConnectTimeout(f"timed out: {PROVIDER_URL}"),
    "read-timeout": requests.ReadTimeout(f"timed out: {PROVIDER_URL}"),
    "connection": requests.ConnectionError(f"refused or name not known: {PROVIDER_URL}"),
    "too-many-redirects": requests.TooManyRedirects(f"30 redirects: {PROVIDER_URL}"),
    "unexpected": ValueError(f"unexpected: {PROVIDER_URL}"),
}
BAD_REPLIES = {
    "http-404": Reply(GOOD, 404),
    "http-429": Reply(GOOD, 429),
    "http-500": Reply(GOOD, 500),
    "http-204": Reply(GOOD, 204),
    "http-302": Reply(GOOD, 302),
    "error-result": Reply({"result": "error", "error-type": "quota-reached"}),
    "error-result-with-rates": Reply({**GOOD, "result": "error"}),
    "missing-rates": Reply({"result": "success"}),
    "empty-rates": Reply({"result": "success", "conversion_rates": {}}),
    "null-rates": Reply({"result": "success", "conversion_rates": None}),
    "rates-not-an-object": Reply({"result": "success", "conversion_rates": ["EUR"]}),
    "not-an-object": Reply(["EUR"]),
    "null": Reply("null"),
    "deeply-nested": Reply("[" * 200000),
    "no-result": Reply(without(GOOD, "result")),
    "no-base": Reply(without(GOOD, "base_code")),
    "other-base": Reply({**GOOD, "base_code": "EUR"}),
    "few-currencies": Reply({**GOOD, "conversion_rates": {"USD": 1, "EUR": 0.8, "GBP": 0.6}}),
    "no-usd": Reply({**GOOD, "conversion_rates": without(GOOD["conversion_rates"], "USD")}),
    "usd-not-1": Reply(with_rates(USD=1.1)),
    "no-eur": Reply({**GOOD, "conversion_rates": without(GOOD["conversion_rates"], "EUR")}),
    "bad-gbp": Reply(with_rates(GBP=None)),
    "older-rates": Reply(rates_reply(0.9, TODAY - 3 * DAY)),
    "text-time": Reply({**GOOD, "time_last_update_unix": "soon"}),
    "huge-time": Reply({**GOOD, "time_last_update_unix": 10 ** 30}),
    "future-time": Reply({**GOOD, "time_last_update_unix": TODAY + 5 * DAY}),
    "zero-time": Reply({**GOOD, "time_last_update_unix": 0}),
    "invalid-number-elsewhere": Reply({**GOOD, "note": float("nan")}),
    "too-large": Reply({**GOOD, "note": "x" * 1_100_000}),
    "bad-json": Reply(f"<html>{PROVIDER_URL}</html>"),
}
FAILURES = {**EXCEPTIONS, **BAD_REPLIES}
each_failure = pytest.mark.parametrize("failure", FAILURES.values(), ids=FAILURES.keys())
# With nothing held yet, older rates are better than none
FIRST_FAILURES = {name: failure for name, failure in FAILURES.items() if name != "older-rates"}
each_first_failure = pytest.mark.parametrize("failure", FIRST_FAILURES.values(), ids=FIRST_FAILURES.keys())


def set_clock(monkeypatch, now):
    monkeypatch.setattr(time, "time", lambda: now)


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    monkeypatch.setenv("EXCHANGE_API_KEY", KEY)
    monkeypatch.setenv("DATABASE_URL", DATABASE_URL)
    monkeypatch.setenv("NO_PROXY", "127.0.0.1")
    monkeypatch.setattr(backend, "EXCHANGE_API_URL", PROVIDER_URL)
    monkeypatch.setattr(backend, "BACKUP_API_URL", "http://127.0.0.1:1/backup", raising=False)
    monkeypatch.setattr(backend, "exchange_data", {})
    monkeypatch.setattr(backend, "backup_data", {}, raising=False)
    monkeypatch.setattr(backend, "_backup_fetched", 0, raising=False)
    monkeypatch.setattr(backend, "_pool", None)
    monkeypatch.setattr(backend, "_rates_date", None, raising=False)
    monkeypatch.setattr(backend, "_stored_date", None, raising=False)
    monkeypatch.setattr(backend, "_table_ready", True, raising=False)
    set_clock(monkeypatch, TODAY + DAY // 2)
    monkeypatch.setattr(backend.limiter, "enabled", False)
    yield
    while Boot.started:
        Boot.started.pop().stop()


@pytest.fixture
def db(monkeypatch):
    fake = FakeServer()
    monkeypatch.setattr(psycopg2, "connect", fake.connect)
    return fake


@pytest.fixture
def client():
    return backend.app.test_client()


def use(monkeypatch, *outcomes, backup=(requests.ConnectionError("backup is down"),)):
    """Outcomes for the main provider, and separately for the backup, which is down by default."""
    provider = Provider(*outcomes)
    provider.backup = Provider(*backup)

    def get(url, **kwargs):
        return (provider if "/v6/" in url else provider.backup).get(url, **kwargs)

    monkeypatch.setattr(requests, "get", get)
    monkeypatch.setattr(requests.Session, "get", lambda _, url, **kwargs: get(url, **kwargs))
    return provider


class Stop(BaseException):
    """Ends the endless polling loop."""


def poll(monkeypatch, times=1):
    """Run the poller for a number of updates and return how long it waited after each."""
    waits = []

    def sleep(seconds):
        waits.append(seconds)
        if len(waits) == times:
            raise Stop

    with monkeypatch.context() as patch:
        patch.setattr(time, "sleep", sleep)
        with pytest.raises(Stop):
            backend.update_exchange_rates()
    return waits


def assert_neutral(text):
    for value in PRIVATE:
        assert value not in text


def assert_output_neutral(capfd, caplog):
    captured = capfd.readouterr()
    assert_neutral(captured.out + captured.err + caplog.text)
    return captured.out


# ── Failed updates ──────────────────────────────────────────────

@each_failure
def test_failed_update_keeps_rates_and_logs_plainly(monkeypatch, capfd, caplog, client, db, failure):
    caplog.set_level(logging.DEBUG)
    use(monkeypatch, failure)
    monkeypatch.setattr(backend, "exchange_data", OLD)
    poll(monkeypatch)
    assert client.get("/rates").get_json() == OLD
    backend.store_daily_rates()
    response = client.get("/rates")
    assert response.status_code == 200
    assert response.get_json() == OLD
    assert db.queries == []
    assert assert_output_neutral(capfd, caplog)


@each_first_failure
def test_no_rates_yet_gives_503(monkeypatch, client, failure):
    use(monkeypatch, failure)
    poll(monkeypatch)
    response = client.get("/rates")
    assert response.status_code == 503
    assert response.get_json() == {"error": "Exchange rate data is not yet available."}


def test_reply_is_passed_on_unchanged(monkeypatch, client):
    body = {**GOOD, "documentation": "https://example.invalid/docs"}
    use(monkeypatch, Reply(body))
    poll(monkeypatch)
    assert client.get("/rates").get_json() == body


def test_every_call_has_connect_and_read_timeouts(monkeypatch, db):
    provider = use(monkeypatch, Reply(GOOD))
    poll(monkeypatch)
    backend.store_daily_rates()
    assert len(provider.calls) == 2
    for call in provider.calls:
        connect, read = call["timeout"]
        assert 0 < connect <= 10 and 0 < read <= 10


# ── Single bad entries and update times ─────────────────────────

BAD_ENTRIES = {
    "null": {"KWD": None}, "text": {"KWD": "0.3"}, "true": {"KWD": True}, "list": {"KWD": [1]},
    "zero": {"KWD": 0}, "negative": {"KWD": -1}, "nan": {"KWD": float("nan")},
    "infinity": {"KWD": float("inf")}, "minus-infinity": {"KWD": float("-inf")},
    "too-big": {"KWD": 10 ** 400}, "too-small": {"KWD": 1e-12},
    "lower-case": {"kwd": 0.3}, "long-code": {"KWDD": 0.3}, "line-end": {"KWD\n": 0.3}, "empty": {"": 0.3},
}


@pytest.mark.parametrize("entry", BAD_ENTRIES.values(), ids=BAD_ENTRIES.keys())
def test_single_bad_entry_is_left_out(monkeypatch, client, db, stored, entry):
    held = rates_reply(0.7, TODAY - DAY)
    held["conversion_rates"]["KWD"] = 0.31
    monkeypatch.setattr(backend, "exchange_data", held)
    use(monkeypatch, Reply(with_rates(**entry)))
    backend.store_daily_rates()
    body = json.loads(client.get("/rates").data, parse_constant=pytest.fail)
    assert body == GOOD   # no KWD, and no older value in its place
    assert stored == GOOD_ROWS


def test_same_update_time_is_accepted(monkeypatch):
    use(monkeypatch, Reply(GOOD), Reply(rates_reply(0.9, TODAY)))
    assert poll(monkeypatch, 2) == [NORMAL, NORMAL]
    assert backend.exchange_data["conversion_rates"]["EUR"] == 0.9


def test_missing_update_time_uses_the_current_day(monkeypatch, db, stored):
    undated = without(GOOD, "time_last_update_unix")
    use(monkeypatch, Reply(OLD), Reply(undated), Reply(GOOD))
    assert poll(monkeypatch) == [NORMAL]
    backend.store_daily_rates()
    assert backend.exchange_data == undated
    assert stored == GOOD_ROWS
    assert poll(monkeypatch) == [NORMAL]
    assert backend.exchange_data == GOOD


# ── Failures over a real connection ─────────────────────────────

@pytest.fixture
def local_provider(monkeypatch):
    """A provider on localhost; set .mode to choose how it answers."""
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            mode = server.mode
            server.paths.append(self.path)
            if mode in ("drip-headers", "drip-body"):
                start = server.start + b"Content-Length: 5000\r\n\r\n" * (mode == "drip-body")
                try:
                    self.wfile.write(start)
                    while not server.release.wait(0.05):
                        self.wfile.write(b"x")
                except OSError:
                    server.hung_up.set()
                return
            if mode == "stall":
                server.release.wait(5)
                return
            if mode == "drop":
                self.close_connection = True
                return
            status = {"redirect": 302, "error": 403}.get(mode, 200)
            body = b"not json" if mode == "bad-json" else json.dumps(GOOD).encode()
            self.send_response(status)
            if mode == "redirect":
                self.send_header("Location", self.path + "/moved")
            if mode == "odd-headers":
                self.wfile.write(b"".join(self._headers_buffer) + b"no colon here\r\n")
                self._headers_buffer = []
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    server.mode, server.paths, server.release = "ok", [], threading.Event()
    server.hung_up = threading.Event()
    server.start = b"HTTP/1.1 200 OK\r\n"  # for the slow replies
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/v6/{KEY}/latest/USD"
    monkeypatch.setattr(backend, "EXCHANGE_API_URL", url)
    monkeypatch.setattr(backend, "PROVIDER_TIMEOUT", (0.3, 0.3), raising=False)
    yield server
    server.release.set()
    server.shutdown()
    server.server_close()


@pytest.mark.parametrize("mode", ["error", "redirect", "bad-json", "drop", "stall", "refused"])
def test_failures_over_a_real_connection(monkeypatch, capfd, caplog, db, local_provider, mode):
    caplog.set_level(logging.DEBUG)
    local_provider.mode = mode
    if mode == "refused":
        monkeypatch.setattr(backend, "EXCHANGE_API_URL", f"http://127.0.0.1:1/v6/{KEY}/latest/USD")
    monkeypatch.setattr(backend, "exchange_data", OLD)
    poll(monkeypatch)
    backend.store_daily_rates()
    assert backend.exchange_data == OLD
    assert not any(path.endswith("/moved") for path in local_provider.paths)
    assert_output_neutral(capfd, caplog)


@pytest.mark.parametrize("mode", ["drip-headers", "drip-body"])
def test_slow_reply_is_cut_off(monkeypatch, capfd, caplog, local_provider, mode):
    local_provider.mode = mode
    monkeypatch.setattr(backend, "PROVIDER_TOTAL_SECONDS", 0.5)
    monkeypatch.setattr(backend, "exchange_data", OLD)
    threads = set(threading.enumerate())
    started = time.monotonic()
    poll(monkeypatch)
    assert time.monotonic() - started < 2
    assert backend.exchange_data == OLD
    assert "the reply took too long" in assert_output_neutral(capfd, caplog)
    assert local_provider.hung_up.wait(5)
    assert not [t for t in threading.enumerate() if t not in threads and isinstance(t, threading.Timer)]


@pytest.mark.parametrize("start, error", [
    (b"302 Found\r\nLocation: /moved\r\n", "HTTP 302"),
    (b"200 OK\r\nContent-Encoding: br\r\n", "unexpected encoding"),
    (b"200 OK\r\nContent-Encoding: gzip, br\r\n", "unexpected encoding"),
    (b"200 OK\r\nContent-Encoding: gzip\r\nContent-Encoding: gzip\r\n", "unexpected encoding"),
], ids=["redirect", "other", "list", "repeated"])
@pytest.mark.parametrize("source", ["EXCHANGE_API_URL", "BACKUP_API_URL"])
def test_reply_is_refused_before_its_body(monkeypatch, local_provider, source, start, error):
    """The body never finishes, so reading it would end in a different error."""
    local_provider.mode = "drip-body"
    local_provider.start = b"HTTP/1.1 " + start
    monkeypatch.setattr(backend, "PROVIDER_TOTAL_SECONDS", 1)
    url = backend.EXCHANGE_API_URL if source == "EXCHANGE_API_URL" else backend.EXCHANGE_API_URL.replace("/v6/", "/backup/")
    with pytest.raises(backend.RatesUnavailable) as raised:
        backend.download_rates(url)
    assert str(raised.value) == error
    assert len(local_provider.paths) == 1


@pytest.mark.parametrize("encoding, encode", [
    (None, bytes), ("identity", bytes), ("gzip", gzip.compress), ("GZIP", gzip.compress), ("deflate", zlib.compress)])
def test_usual_encodings_are_read(monkeypatch, encoding, encode):
    sent = []

    def answer(self, request, **kwargs):
        sent.append(request.headers["Accept-Encoding"])
        response = requests.Response()
        response.status_code, response.request, response.url = 200, request, request.url
        response.headers.update({"Content-Encoding": encoding} if encoding else {})
        response.raw = urllib3.HTTPResponse(io.BytesIO(encode(json.dumps(GOOD).encode())),
                                            headers=response.headers, preload_content=False)
        return response

    monkeypatch.setattr(requests.adapters.HTTPAdapter, "send", answer)
    assert backend.download_rates() == GOOD
    assert sent == ["gzip"]


def test_provider_calls_leave_nothing_open(local_provider):
    threads, files = threading.active_count(), len(os.listdir("/proc/self/fd"))
    for _ in range(20):
        backend.fetch_rates()
    time.sleep(0.2)
    assert threading.active_count() <= threads + 1
    assert len(os.listdir("/proc/self/fd")) <= files + 2


@pytest.mark.parametrize("mode", ["ok", "odd-headers"])
def test_library_logging_stays_quiet(monkeypatch, capfd, caplog, local_provider, mode):
    caplog.set_level(logging.DEBUG)
    local_provider.mode = mode
    poll(monkeypatch)
    assert local_provider.paths
    assert_output_neutral(capfd, caplog)


# ── Retry timing ────────────────────────────────────────────────

MINUTE = 60
NORMAL = 120 * MINUTE


def test_retries_soon_then_returns_to_normal(monkeypatch):
    down, up = EXCEPTIONS["connection"], Reply(GOOD)
    use(monkeypatch, up, down, down, up, down, up)
    assert poll(monkeypatch, 6) == [NORMAL, 5 * MINUTE, 10 * MINUTE, NORMAL, 5 * MINUTE, NORMAL]
    assert backend.exchange_data == GOOD


def test_long_outage_backs_off(monkeypatch):
    use(monkeypatch, EXCEPTIONS["connection"])
    waits = poll(monkeypatch, 50)
    assert waits[:6] == [5 * MINUTE, 10 * MINUTE, 20 * MINUTE, 40 * MINUTE, 80 * MINUTE, NORMAL]
    assert set(waits[5:]) == {NORMAL}


@pytest.mark.parametrize("failures", list(range(9)) + [10000])
def test_monthly_calls_stay_within_plan(monkeypatch, failures):
    """Whatever the run of failures before each success, over 31 days."""
    month = 31 * 24 * 60 * MINUTE
    cycle = [EXCEPTIONS["connection"]] * failures + [Reply(GOOD)]
    use(monkeypatch, *(cycle * (1500 // len(cycle) + 1)))
    elapsed = calls = 0
    for wait in poll(monkeypatch, 1500):
        if elapsed >= month:
            break
        calls += 1
        elapsed += wait
    daily_stores = restarts = 31
    assert elapsed >= month
    assert calls + daily_stores + restarts < 1500


# ── Daily store ─────────────────────────────────────────────────

@pytest.fixture
def stored(monkeypatch):
    """Rows written, as {(date, currency): rate}, like the table's primary key."""
    table = {}

    def execute_values(cur, sql, rows, page_size):
        cur.execute(sql)
        assert "ON CONFLICT (date, currency) DO UPDATE" in sql
        table.update({(day.isoformat(), currency): rate for day, currency, rate in rows})

    monkeypatch.setattr(psycopg2.extras, "execute_values", execute_values)
    return table


def test_daily_store_fetches_and_uses_provider_date(monkeypatch, db, stored):
    provider = use(monkeypatch, Reply(GOOD))
    backend.store_daily_rates()
    assert stored == GOOD_ROWS
    assert backend.exchange_data == GOOD
    backend.retry_daily_store()
    assert len(provider.calls) == 1
    assert len(db.queries) == 1


@each_failure
def test_daily_store_retries_after_provider_failure(monkeypatch, db, stored, failure):
    provider = use(monkeypatch, Reply(OLD), failure, Reply(GOOD))
    set_clock(monkeypatch, TODAY - DAY // 2)
    backend.store_daily_rates()
    set_clock(monkeypatch, TODAY + 300)
    db.queries.clear()
    stored.clear()
    backend.store_daily_rates()
    backend.retry_daily_store()    # nothing new yet
    assert stored == {}
    assert len(provider.calls) == 2
    poll(monkeypatch)
    backend.retry_daily_store()
    backend.retry_daily_store()
    assert stored == GOOD_ROWS
    assert len(provider.calls) == 3
    assert len(db.queries) == 1


@pytest.mark.parametrize("failure", ["connect_fails", "query_error", "drop", "commit_fails"])
def test_daily_store_retries_after_database_failure(monkeypatch, capfd, caplog, db, stored, failure):
    provider = use(monkeypatch, Reply(GOOD))
    error = psycopg2.OperationalError(f"failed: {DATABASE_URL}")
    setattr(db, failure, error if failure == "query_error" else True)
    backend.store_daily_rates()
    backend.retry_daily_store()
    setattr(db, failure, None)
    stored.clear()
    backend.retry_daily_store()
    assert stored == GOOD_ROWS
    assert db.connections[-1].commits == 1
    assert len(provider.calls) == 1
    assert_output_neutral(capfd, caplog)


def test_daily_store_finishes_when_provider_is_late(monkeypatch, db, stored):
    """At 00:05 the provider still has yesterday's rates; the poller gets today's later."""
    provider = use(monkeypatch, Reply(OLD), Reply(OLD), Reply(GOOD))
    set_clock(monkeypatch, TODAY + 300)
    backend.store_daily_rates()
    assert stored == rows(OLD, "2026-11-30")
    poll(monkeypatch)
    backend.retry_daily_store()
    assert len(db.queries) == 1
    poll(monkeypatch)
    backend.retry_daily_store()
    backend.retry_daily_store()
    assert stored == {**rows(OLD, "2026-11-30"), **GOOD_ROWS}
    assert len(db.queries) == 2
    assert len(provider.calls) == 3


def test_table_is_created_before_the_next_store(monkeypatch, db, stored):
    use(monkeypatch, Reply(GOOD))
    monkeypatch.setattr(backend, "_table_ready", False)
    db.connect_fails = True
    backend.init_db()
    backend.store_daily_rates()
    db.connect_fails = False
    backend.retry_daily_store()
    assert stored == GOOD_ROWS
    assert ["CREATE TABLE" in sql for sql, _ in db.queries] == [True, False]
    backend.store_daily_rates()
    assert len(db.queries) == 3


# ── Database errors ─────────────────────────────────────────────

URLS = ["/rates/historical?date=2026-12-01", "/history?symbol=GBP"]


def test_database_errors_are_logged_plainly(monkeypatch, capfd, caplog, client):
    def connect(*args, **kwargs):
        raise psycopg2.OperationalError(f"could not connect: {DATABASE_URL}")

    monkeypatch.setattr(psycopg2, "connect", connect)
    use(monkeypatch, Reply(GOOD))
    backend.init_pool()
    backend.init_db()
    backend.store_daily_rates()
    for url in URLS:
        response = client.get(url)
        assert response.status_code == 500
        assert response.get_json() == {"error": "Failed to retrieve historical data."}
    assert "OperationalError" in assert_output_neutral(capfd, caplog)


def test_rollback_error_is_logged_plainly(monkeypatch, capfd, caplog, client, db):
    def rollback(self):
        raise psycopg2.OperationalError(f"lost: {DATABASE_URL}")

    monkeypatch.setattr("test_db_connections.FakeConnection.rollback", rollback)
    assert client.get(URLS[0]).status_code == 200
    assert_output_neutral(capfd, caplog)


@pytest.mark.parametrize("url", URLS)
def test_runtime_error_gives_neutral_503(monkeypatch, client, url):
    def get_db():
        raise RuntimeError(f"internal detail {DATABASE_URL}")

    monkeypatch.setattr(backend, "get_db", get_db)
    response = client.get(url)
    assert response.status_code == 503
    assert response.get_json() == {"error": "Historical data is not available right now."}


def test_database_connections_have_limits(monkeypatch):
    calls = []
    monkeypatch.setattr(psycopg2, "connect", lambda *a, **k: calls.append(k) or FakeServer().connect())
    backend.get_db()
    backend.init_pool()
    assert len(calls) == 2
    for call in calls:
        assert call["connect_timeout"] == 5
        assert call["options"] == "-c statement_timeout=10000"
        assert call["keepalives"] == 1
        assert call["tcp_user_timeout"] == 12000


def test_limits_keep_settings_from_the_url():
    url = DATABASE_URL + "?sslmode=require&connect_timeout=3&options=-c%20search_path%3Dfx"
    settings = backend.connection_settings(url)
    assert "connect_timeout" not in settings and "sslmode" not in settings
    combined = psycopg2.extensions.parse_dsn(psycopg2.extensions.make_dsn(url, **settings))
    assert combined["options"] == "-c statement_timeout=10000 -c search_path=fx"
    assert combined["connect_timeout"] == "3"
    assert combined["sslmode"] == "require"


def test_silent_database_is_given_up_on(monkeypatch, capfd, caplog, client):
    """The server accepts the connection and then never answers."""
    monkeypatch.setattr(backend, "DB_CONNECT_SECONDS", 0.3)
    with socket.create_server(("127.0.0.1", 0)) as server:
        port = server.getsockname()[1]
        monkeypatch.setenv("DATABASE_URL", f"postgres://dummy-db-user:{DB_PASSWORD}@127.0.0.1:{port}/x")
        started = time.monotonic()
        assert client.get(URLS[0]).status_code == 500
        assert time.monotonic() - started < 2
    assert_output_neutral(capfd, caplog)


def test_connection_opened_before_the_pool_is_closed(monkeypatch, db):
    with backend.db_connection():
        backend.init_pool()
    assert db.connections[0].closed
    assert backend._pool._pool == [db.connections[1]]


# ── Startup ─────────────────────────────────────────────────────

class Boot:
    """Runs app.py as Heroku does, without serving; the poller pauses between updates."""

    started = []  # stopped after each test, before its stand-ins go

    def __init__(self, monkeypatch):
        self.started.append(self)
        self.app, self.stopped = {}, False
        self.waits, self.jobs, self.served = [], {}, []
        self.paused, self.resume = threading.Event(), threading.Event()
        monkeypatch.setattr(time, "sleep", self.sleep)
        monkeypatch.setattr(flask.Flask, "run", lambda *a, **k: self.served.append(k))
        monkeypatch.setattr(BackgroundScheduler, "start", lambda *a, **k: None)
        monkeypatch.setattr(BackgroundScheduler, "add_job",
                            lambda _, job, trigger, **when: self.jobs.update({job.__name__: (job, when)}))

    def run(self):
        self.app = runpy.run_path(os.path.join(os.path.dirname(backend.__file__), "app.py"),
                                  run_name="__main__")
        # Running app.py again put its own copy in place, which later tests can't adjust
        psycopg2.extensions.set_wait_callback(backend.wait_for_database)
        assert len(self.served) == 1

    def sleep(self, seconds):
        if not seconds:
            return
        self.waits.append(seconds)
        self.paused.set()
        assert self.resume.wait(10)
        if self.stopped:
            raise SystemExit  # ends the poller's thread quietly
        self.resume.clear()

    def stop(self):
        self.stopped = True
        self.resume.set()
        if "thread" in self.app:
            self.app["thread"].join(5)

    def first_store(self):
        """Wait for the store at startup, which follows the first update."""
        self.app["database"].join(10)
        assert not self.app["database"].is_alive()

    def next_update(self):
        assert self.paused.wait(10)
        self.first_store()
        self.paused.clear()
        self.resume.set()
        assert self.paused.wait(10)

    def get(self, url):
        return self.app["app"].test_client().get(url)


def test_boot_makes_one_call_and_stores(monkeypatch, db, stored):
    provider = use(monkeypatch, Reply(GOOD))
    boot = Boot(monkeypatch)
    boot.run()
    assert boot.paused.wait(10)
    boot.first_store()
    assert boot.get("/rates").get_json() == GOOD
    assert stored == GOOD_ROWS
    assert len(provider.calls) == 1
    assert boot.jobs["store_daily_rates"][1] == {"hour": 0, "minute": 5}
    assert boot.jobs["retry_daily_store"][1] == {"hour": "1-23", "minute": 5}


@each_first_failure
def test_boot_recovers_after_failure(monkeypatch, capfd, caplog, db, stored, failure):
    provider = use(monkeypatch, failure, Reply(GOOD))
    boot = Boot(monkeypatch)
    boot.run()
    assert boot.get("/rates").status_code == 503
    boot.next_update()
    assert boot.waits == [5 * MINUTE, NORMAL]
    assert boot.get("/rates").get_json() == GOOD
    assert stored == {}
    boot.jobs["retry_daily_store"][0]()
    assert stored == GOOD_ROWS
    assert len(provider.calls) == 2
    assert_output_neutral(capfd, caplog)


def test_boot_continues_without_database(monkeypatch, capfd, caplog):
    def connect(*args, **kwargs):
        raise psycopg2.OperationalError(f"could not connect: {DATABASE_URL}")

    monkeypatch.setattr(psycopg2, "connect", connect)
    use(monkeypatch, Reply(GOOD))
    boot = Boot(monkeypatch)
    boot.run()
    assert boot.get("/rates").status_code == 200
    assert boot.get(URLS[0]).status_code == 500
    assert_output_neutral(capfd, caplog)


def test_boot_does_not_wait_for_stuck_calls(monkeypatch):
    """Neither the provider nor the database ever answers."""
    release = threading.Event()
    limits = []
    wait, join = threading.Event.wait, threading.Thread.join

    def short_wait(self, timeout=None):
        if timeout == 15 and threading.current_thread() is threading.main_thread():
            limits.append(timeout)
            timeout = 0.05
        return wait(self, timeout)

    def short_join(self, timeout=None):
        if timeout == 15 and threading.current_thread() is threading.main_thread():
            limits.append(timeout)
            timeout = 0.05
        return join(self, timeout)

    def stuck(*args, **kwargs):
        release.wait(5)
        raise OSError

    monkeypatch.setattr(requests, "get", stuck)
    monkeypatch.setattr(requests.Session, "get", stuck)
    monkeypatch.setattr(psycopg2, "connect", stuck)
    monkeypatch.setattr(threading.Event, "wait", short_wait)
    monkeypatch.setattr(threading.Thread, "join", short_join)
    boot = Boot(monkeypatch)
    started = time.monotonic()
    boot.run()
    assert time.monotonic() - started < 4
    assert limits == [15, 15]
    release.set()
    assert wait(boot.paused, 10)
