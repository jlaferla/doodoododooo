"""
Database connection handling and date validation.

Uses psycopg2's real pool class over fake connections.
Run from the repo root: python -m pytest back/tests
"""
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from datetime import date

import psycopg2
import psycopg2.pool
import pytest
from psycopg2 import extensions as ext

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import app as backend

HISTORICAL = "/rates/historical?date=2026-12-01"
HISTORY = "/history?base=EUR&symbol=GBP&from=2026-12-01&to=2026-12-02"
ENDPOINTS = [HISTORICAL, HISTORY]
POOL_MAX = 5


class FakeServer:
    """Shared state for every fake connection: what to fail and what happened."""

    def __init__(self):
        self.connections = []
        self.queries = []
        self.rows = None         # overrides the default rows when set
        self.query_error = None  # raised by execute()
        self.drop = False        # execute() fails and the connection is lost
        self.rollback_fails = False
        self.commit_fails = False
        self.connect_fails = False
        self.query_seconds = 0

    def connect(self, *args, **kwargs):
        if self.connect_fails:
            raise psycopg2.OperationalError("could not connect")
        conn = FakeConnection(self)
        self.connections.append(conn)
        return conn


class FakeConnection:
    encoding = "UTF8"

    def __init__(self, server):
        self.server = server
        self.closed = 0
        self.transaction_status = ext.TRANSACTION_STATUS_IDLE
        self.commits = 0
        self.rollbacks = 0

    @property
    def info(self):
        return self

    def cursor(self):
        if self.closed:
            raise psycopg2.InterfaceError("connection already closed")
        return FakeCursor(self)

    def commit(self):
        if self.server.commit_fails:
            raise psycopg2.OperationalError("commit failed")
        self.commits += 1
        self.transaction_status = ext.TRANSACTION_STATUS_IDLE

    def rollback(self):
        if self.closed or self.server.rollback_fails:
            raise psycopg2.InterfaceError("connection already closed")
        self.rollbacks += 1
        self.transaction_status = ext.TRANSACTION_STATUS_IDLE

    def close(self):
        self.closed = 1


class FakeCursor:
    def __init__(self, connection):
        self.connection = connection

    def mogrify(self, template, args):
        return repr(args).encode()

    def execute(self, sql, params=None):
        conn, server = self.connection, self.connection.server
        server.queries.append((sql, params))
        time.sleep(server.query_seconds)
        if server.drop:
            conn.closed = 2
            raise psycopg2.OperationalError("server closed the connection unexpectedly")
        if server.query_error:
            conn.transaction_status = ext.TRANSACTION_STATUS_INERROR
            raise server.query_error
        conn.transaction_status = ext.TRANSACTION_STATUS_INTRANS

    def fetchall(self):
        if self.connection.server.rows is not None:
            return self.connection.server.rows
        if "BETWEEN" in self.connection.server.queries[-1][0]:
            return [(date(2026, 12, 1), "EUR", 0.8), (date(2026, 12, 1), "GBP", 0.6)]
        return [("EUR", 0.8), ("GBP", 0.6)]

    def close(self):
        pass


@pytest.fixture
def server(monkeypatch):
    """Fake database, no pool: each use opens its own connection."""
    fake = FakeServer()
    monkeypatch.setattr(psycopg2, "connect", fake.connect)
    monkeypatch.setenv("DATABASE_URL", "postgres://test")
    monkeypatch.setattr(backend, "_pool", None)
    monkeypatch.setattr(backend, "exchange_data", {})
    monkeypatch.setattr(backend, "_table_ready", True)
    monkeypatch.setattr(backend.limiter, "enabled", False)
    return fake


@pytest.fixture
def pool(server):
    """Fake database behind the app's own pool."""
    backend.init_pool()
    assert backend._pool.maxconn == POOL_MAX
    return backend._pool


@pytest.fixture
def client(server):
    return backend.app.test_client()


@pytest.fixture
def rates_api(monkeypatch):
    rates = {f"X{a}{b}": 1.5 for a in "ABCDEFGHIJ" for b in "ABCDEFGHIJ"}
    reply = {"result": "success", "base_code": "USD",
             "conversion_rates": {"USD": 1, "EUR": 0.8, "GBP": 0.6, **rates}}
    monkeypatch.setattr(backend, "download_rates", lambda: reply)


def assert_nothing_checked_out(pool):
    assert len(pool._used) == 0
    assert all(not conn.closed for conn in pool._pool)


# ── Connections are always handed back ──────────────────────────

@pytest.mark.parametrize("url", ENDPOINTS)
@pytest.mark.parametrize("failure", [
    {"query_error": psycopg2.OperationalError("query failed")},
    {"query_error": psycopg2.OperationalError("query failed"), "rollback_fails": True},
    {"drop": True},
], ids=["query-error", "rollback-error", "connection-dropped"])
def test_database_errors_are_handled(client, server, pool, url, failure):
    for name, value in failure.items():
        setattr(server, name, value)
    for _ in range(20):
        response = client.get(url)
        assert response.status_code == 500
        assert response.get_json() == {"error": "Failed to retrieve historical data."}
        assert_nothing_checked_out(pool)

    server.query_error, server.drop, server.rollback_fails = None, False, False
    assert client.get(url).status_code == 200
    assert_nothing_checked_out(pool)


@pytest.mark.parametrize("url", ENDPOINTS)
def test_failed_query_is_rolled_back_and_connection_reused(client, server, pool, url):
    server.query_error = psycopg2.OperationalError("query failed")
    client.get(url)
    assert len(server.connections) == 1
    assert server.connections[0].rollbacks == 1
    assert pool._pool == server.connections


@pytest.mark.parametrize("url", ENDPOINTS)
def test_rollback_error_after_successful_query(client, server, pool, url):
    server.rollback_fails = True
    for _ in range(20):
        assert client.get(url).status_code == 200
        assert_nothing_checked_out(pool)
    assert all(conn.closed for conn in server.connections)


@pytest.mark.parametrize("failure", ["query_error", "drop", "rollback_fails", "commit_fails"])
@pytest.mark.parametrize("function", ["init_db", "store_daily_rates"])
def test_write_functions_return_connection_on_error(server, pool, rates_api, function, failure):
    setattr(server, failure, psycopg2.OperationalError("failed") if failure == "query_error" else True)
    for _ in range(20):
        getattr(backend, function)()
        assert_nothing_checked_out(pool)
    assert len(server.queries) == 20


@pytest.mark.parametrize("function", ["init_db", "store_daily_rates"])
def test_write_functions_commit(server, pool, rates_api, function):
    getattr(backend, function)()
    assert server.connections[0].commits == 1
    assert_nothing_checked_out(pool)


@pytest.mark.parametrize("fails", [False, True])
def test_without_pool_connections_are_closed(client, server, rates_api, fails):
    if fails:
        server.query_error = psycopg2.OperationalError("query failed")
    backend.init_db()
    backend.store_daily_rates()
    for url in ENDPOINTS:
        assert client.get(url).status_code == (500 if fails else 200)
    assert len(server.connections) == 4
    assert all(conn.closed for conn in server.connections)


def test_pool_is_safe_to_share_between_threads(pool):
    assert isinstance(pool, psycopg2.pool.ThreadedConnectionPool)


# ── Waiting for a free connection ───────────────────────────────

@pytest.mark.parametrize("url", ENDPOINTS)
def test_simultaneous_requests_wait_for_a_connection(server, pool, url):
    server.query_seconds = 0.02
    count = 20
    barrier = threading.Barrier(count)

    def fetch(_):
        client = backend.app.test_client()
        barrier.wait(timeout=10)
        return client.get(url).status_code

    with ThreadPoolExecutor(count) as executor:
        assert list(executor.map(fetch, range(count))) == [200] * count
    assert_nothing_checked_out(pool)


@pytest.mark.parametrize("url", ENDPOINTS)
def test_slot_is_released_when_connecting_fails(client, server, monkeypatch, url):
    monkeypatch.setattr(backend, "DB_WAIT_SECONDS", 0.05)
    server.connect_fails = True
    for _ in range(POOL_MAX + 1):
        assert client.get(url).status_code == 500
    server.connect_fails = False
    assert client.get(url).status_code == 200


@pytest.mark.parametrize("url", ENDPOINTS)
def test_gives_500_when_no_connection_frees_up(client, server, pool, monkeypatch, url):
    monkeypatch.setattr(backend, "DB_WAIT_SECONDS", 0.05)
    with ExitStack() as held:
        for _ in range(POOL_MAX):
            held.enter_context(backend.db_connection())
        response = client.get(url)
        assert response.status_code == 500
        assert response.get_json() == {"error": "Failed to retrieve historical data."}
        assert server.queries == []
    assert client.get(url).status_code == 200
    assert_nothing_checked_out(pool)


# ── Date validation ─────────────────────────────────────────────

INVALID_DATES = ["abc", "2026-13-01", "2026-02-30", "2026-1-5", "20261201",
                 "2026-W01-1", "2026-12-01T00:00:00", "%202026-12-01", "2026-12-01%00", "today"]


@pytest.mark.parametrize("value", INVALID_DATES)
@pytest.mark.parametrize("name,url", [
    ("date", "/rates/historical?date={}"),
    ("from", "/history?symbol=GBP&from={}"),
    ("to", "/history?symbol=GBP&to={}"),
])
def test_invalid_date_gives_400(client, server, pool, name, url, value):
    response = client.get(url.format(value))
    assert response.status_code == 400
    assert response.get_json() == {"error": f"{name} must be a valid date (YYYY-MM-DD)"}
    assert server.queries == []
    assert_nothing_checked_out(pool)


@pytest.mark.parametrize("url", ["/rates/historical?date=", "/history?symbol=GBP&from=",
                                 "/history?symbol=GBP&to="])
def test_empty_date_gives_400(client, server, pool, url):
    response = client.get(url)
    assert response.status_code == 400
    assert "YYYY-MM-DD" in response.get_json()["error"]
    assert server.queries == []



# ── Existing responses are unchanged ────────────────────────────

def test_historical_response(client, server, pool):
    response = client.get("/rates/historical?date=2024-02-29")
    assert response.status_code == 200
    assert response.get_json() == {"base_code": "USD", "conversion_rates": {"EUR": 0.8, "GBP": 0.6}}
    assert server.queries[0][1] == ("2024-02-29",)


def test_historical_without_data_gives_404(client, server, pool):
    server.rows = []
    response = client.get(HISTORICAL)
    assert response.status_code == 404
    assert response.get_json() == {"error": "No data available for 2026-12-01"}


def test_history_response(client, server, pool):
    response = client.get(HISTORY)
    assert response.status_code == 200
    assert response.get_json() == {
        "base": "EUR", "symbol": "GBP", "from": "2026-12-01", "to": "2026-12-02",
        "rates": {"2026-12-01": 0.75},  # 0.6 / 0.8
    }
    assert server.queries[0][1] == ("2026-12-01", "2026-12-02", ["EUR", "GBP"])


def test_history_default_dates(client, pool):
    response = client.get("/history?symbol=GBP")
    assert response.status_code == 200
    body = response.get_json()
    assert (date.fromisoformat(body["to"]) - date.fromisoformat(body["from"])).days == 90


@pytest.mark.parametrize("url", ENDPOINTS)
def test_missing_database_url_gives_503(client, monkeypatch, capsys, url):
    monkeypatch.delenv("DATABASE_URL")
    for _ in range(POOL_MAX + 1):
        response = client.get(url)
        assert response.status_code == 503
        assert "endpoint unavailable: RuntimeError" in capsys.readouterr().out
        assert response.get_json() == {"error": "Historical data is not available right now."}
