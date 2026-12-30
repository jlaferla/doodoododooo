"""
The backup rates source and the daily comparison of the two sources.

Uses the same stand-ins as test_rate_updates.py. Run from the repo root: python -m pytest back/tests
"""
import json
import logging
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
import requests

from test_db_connections import backend
from test_rate_updates import (  # noqa: F401 (setup, db, client, stored and local_provider are fixtures)
    DAY, EXCEPTIONS, GOOD, KEY, MINUTE, NORMAL, TODAY, Boot, Reply, assert_output_neutral, client, db,
    local_provider, poll, set_clock, setup, stored, use)
import usage

NOON = TODAY + DAY // 2  # the tests' clock: 2026-12-01 12:00 UTC
FRONT = os.path.join(os.path.dirname(__file__), "..", "..", "front", "src")
DOWN = EXCEPTIONS["connection"]
CRYPTO_AND_METALS = ["ADA", "BTC", "ETH", "SOL", "XRP", "XAU", "XAG", "XPD", "XPT", "CMD", "XDR", "SVC"]
SPECIAL = {"USD": 1, "EUR": 0.8, "GBP": 0.6}


def iso(seconds):
    return time.strftime("%Y-%m-%d", time.gmtime(seconds))


def row(quote, rate, day=TODAY - DAY, base="USD"):
    return {"date": iso(day), "base": base, "quote": quote, "rate": rate}


def backup_rows(day=TODAY - DAY, without=(), **rates):
    """What the backup sends: every currency we use, and many that we don't."""
    all_rates = {**dict.fromkeys(sorted(backend.BACKUP_CURRENCIES), 2.5),
                 **dict.fromkeys(CRYPTO_AND_METALS, 7), **SPECIAL, **rates}
    return [row(code, rate, day) for code, rate in all_rates.items() if code not in without]


def main_reply(updated=TODAY, without=(), **rates):
    """The main provider's reply with real codes, agreeing with backup_rows()."""
    all_rates = {**dict.fromkeys(sorted(backend.BACKUP_CURRENCIES), 2.5), "CLF": 0.02, **SPECIAL, **rates}
    return {"result": "success", "base_code": "USD", "time_last_update_unix": updated,
            "conversion_rates": {code: rate for code, rate in all_rates.items() if code not in without}}


def rates_of(client):
    return client.get("/rates").get_json()["conversion_rates"]


# ── The backup's list and reply ─────────────────────────────────

def test_currencies_match_the_site():
    """The site's own list, without what it leaves out of tables and charts."""
    with open(os.path.join(FRONT, "currencyMapping.json"), encoding="utf-8") as file:
        codes = set(json.load(file))
    with open(os.path.join(FRONT, "fx.js"), encoding="utf-8") as file:
        fx = file.read()
    for name in ("EXCLUDED", "UNCHARTED"):
        listed = re.search(rf"const {name}\s*= \[([^\]]+)\]", fx).group(1)
        codes -= set(re.findall("[A-Z]{3}", listed))
    assert backend.BACKUP_CURRENCIES == codes
    assert not codes & set(CRYPTO_AND_METALS)


def test_backup_reply_has_the_usual_shape(monkeypatch, client):
    use(monkeypatch, DOWN, backup=[Reply(backup_rows())])
    poll(monkeypatch)
    response = client.get("/rates")
    assert response.status_code == 200
    body = response.get_json()
    assert set(body.pop("conversion_rates")) == backend.BACKUP_CURRENCIES
    assert body == {"result": "success", "base_code": "USD", "source": "Frankfurter",
                    "time_last_update_unix": TODAY - DAY,
                    "time_last_update_utc": "Mon, 30 Nov 2026 00:00:00 +0000"}


def test_only_recent_usable_rows_count(monkeypatch, client):
    rows = backup_rows(without=["AED", "ALL", "KWD", "INR", "JPY", "CHF", "SEK", "NOK", "DKK"]) + [
        row("AED", 3.6, TODAY - 7 * DAY),
        row("ALL", 90, TODAY - 8 * DAY),
        row("KWD", "0.3"), row("KWD", -1), row("KWD", True), row("KWD", None),
        row("INR", 80, TODAY - 3 * DAY), row("INR", 90, TODAY - 2 * DAY), row("INR", 70, TODAY - 4 * DAY),
        row("JPY", 150, TODAY + 2 * DAY),
        row("CHF", 0.9, TODAY + DAY),
        row("SEK", 9, base="EUR"),
        {**row("NOK", 10), "date": "2026-11-31"}, {**row("NOK", 10), "date": None},
        None, "DKK", ["DKK", 6], {}, row(["DKK"], 6), row(None, 6), {"quote": "DKK", "rate": 6},
    ]
    use(monkeypatch, DOWN, backup=[Reply(rows)])
    poll(monkeypatch)
    rates = rates_of(client)
    assert (rates["AED"], rates["INR"], rates["CHF"]) == (3.6, 90, 0.9)
    assert not {"ALL", "KWD", "JPY", "SEK", "NOK", "DKK"} & rates.keys()


@pytest.mark.parametrize("newer, expected", [(10, TODAY - 2 * DAY), (140, TODAY)])
def test_update_time_is_one_that_most_rates_reach(monkeypatch, client, newer, expected):
    rows = backup_rows(TODAY - 2 * DAY)
    usable = [r for r in rows if r["quote"] in backend.BACKUP_CURRENCIES]
    for r in usable[:newer]:
        r["date"] = iso(TODAY)
    use(monkeypatch, DOWN, backup=[Reply(rows)])
    poll(monkeypatch)
    assert client.get("/rates").get_json()["time_last_update_unix"] == expected


def test_update_time_is_never_in_the_future(monkeypatch, client):
    use(monkeypatch, DOWN, backup=[Reply(backup_rows(TODAY + DAY))])
    poll(monkeypatch)
    assert client.get("/rates").get_json()["time_last_update_unix"] == NOON


OTHERS = sorted(backend.BACKUP_CURRENCIES - set(SPECIAL))
BAD_BACKUPS = {
    "timeout": requests.ReadTimeout("slow"),
    "http-503": Reply(backup_rows(), 503),
    "http-302": Reply(backup_rows(), 302),
    "bad-json": Reply("<html>"),
    "deeply-nested": Reply("[" * 200000),
    "too-large": Reply("[" + " " * 1_100_000 + "]"),
    "null": Reply("null"),
    "object": Reply({"rates": {"EUR": 0.8}}),
    "empty": Reply([]),
    "few-currencies": Reply(backup_rows(without=OTHERS[:60])),
    "mostly-old": Reply(backup_rows(TODAY - 8 * DAY)),
    "no-usd": Reply(backup_rows(without=["USD"])),
    "usd-not-1": Reply(backup_rows(USD=1.1)),
    "no-eur": Reply(backup_rows(without=["EUR"])),
    "bad-gbp": Reply(backup_rows(GBP=0)),
    "infinite-eur": Reply(backup_rows(EUR=float("inf"))),
    "other-base": Reply([{**entry, "base": "EUR"} for entry in backup_rows()]),
}
each_bad_backup = pytest.mark.parametrize("bad", BAD_BACKUPS.values(), ids=BAD_BACKUPS.keys())


@each_bad_backup
def test_bad_backup_leaves_things_as_they_were(monkeypatch, capfd, caplog, client, bad):
    """With nothing held, with late rates held, and when only comparing."""
    caplog.set_level(logging.DEBUG)
    use(monkeypatch, DOWN, backup=[bad])
    assert poll(monkeypatch) == [5 * MINUTE]
    assert client.get("/rates").status_code == 503
    held = main_reply(TODAY - 3 * DAY)
    monkeypatch.setattr(backend, "exchange_data", held)
    assert poll(monkeypatch) == [5 * MINUTE]
    assert client.get("/rates").get_json() == held
    use(monkeypatch, Reply(main_reply()), backup=[bad])
    assert poll(monkeypatch) == [NORMAL]
    assert client.get("/rates").get_json() == main_reply()
    assert "Backup rates update failed" in assert_output_neutral(capfd, caplog)


def test_bad_backup_keeps_the_last_good_one(monkeypatch, client):
    provider = use(monkeypatch, DOWN, backup=[Reply(backup_rows()), Reply([])])
    poll(monkeypatch)
    set_clock(monkeypatch, NOON + NORMAL)
    poll(monkeypatch)
    assert len(provider.backup.calls) == 2
    assert client.get("/rates").get_json()["source"] == "Frankfurter"


@pytest.mark.parametrize("mode", ["drip-headers", "drip-body", "stall", "redirect", "drop"])
def test_slow_or_broken_backup_connection(monkeypatch, capfd, caplog, client, local_provider, mode):
    local_provider.mode = mode
    monkeypatch.setattr(backend, "BACKUP_API_URL", backend.EXCHANGE_API_URL.replace("/v6/", "/backup/"))
    monkeypatch.setattr(backend, "EXCHANGE_API_URL", f"http://127.0.0.1:1/v6/{KEY}/latest/USD")
    monkeypatch.setattr(backend, "PROVIDER_TOTAL_SECONDS", 0.5)
    started = time.monotonic()
    assert poll(monkeypatch) == [5 * MINUTE]
    assert time.monotonic() - started < 2
    assert len(local_provider.paths) == 1  # asked, and any redirect not followed
    assert client.get("/rates").status_code == 503
    assert "Backup rates update failed" in assert_output_neutral(capfd, caplog)


# ── When the backup is used ─────────────────────────────────────

@pytest.mark.parametrize("hours, source", [(24, None), (30, None), (36, None), (36.1, "Frankfurter"), (72, "Frankfurter")])
def test_backup_replaces_late_rates_only(monkeypatch, client, hours, source):
    monkeypatch.setattr(backend, "exchange_data", main_reply(TODAY - 3 * DAY))
    set_clock(monkeypatch, TODAY - 3 * DAY + hours * 3600)
    use(monkeypatch, DOWN, backup=[Reply(backup_rows(TODAY - 3 * DAY))])
    poll(monkeypatch)
    assert client.get("/rates").get_json().get("source") == source


def test_backup_older_than_the_held_rates_is_not_used(monkeypatch, client):
    held = main_reply(TODAY - 2 * DAY)
    monkeypatch.setattr(backend, "exchange_data", held)
    use(monkeypatch, DOWN, backup=[Reply(backup_rows(TODAY - 3 * DAY))])
    poll(monkeypatch)
    assert client.get("/rates").get_json() == held


def test_main_provider_returns_with_an_earlier_time_than_the_backup(monkeypatch, client):
    set_clock(monkeypatch, TODAY + 3600)
    yesterday = main_reply(TODAY - DAY, EUR=0.81)
    use(monkeypatch, DOWN, Reply(yesterday), backup=[Reply(backup_rows(TODAY))])
    poll(monkeypatch)
    assert client.get("/rates").get_json()["source"] == "Frankfurter"
    poll(monkeypatch)
    assert client.get("/rates").get_json() == yesterday


def test_late_reply_from_the_main_provider_does_not_replace_newer_backup(monkeypatch, client):
    """It answers again, but still with the rates from before the outage."""
    old = main_reply(TODAY - 3 * DAY)
    use(monkeypatch, Reply(old), Reply(old), Reply(main_reply()), backup=[Reply(backup_rows())])
    for _ in range(2):
        assert poll(monkeypatch) == [NORMAL]
        assert client.get("/rates").get_json()["source"] == "Frankfurter"
    poll(monkeypatch)
    assert client.get("/rates").get_json() == main_reply()


def test_undated_rates_become_late_too(monkeypatch, client):
    undated = {name: value for name, value in main_reply().items() if name != "time_last_update_unix"}
    use(monkeypatch, Reply(undated), DOWN, backup=[Reply(backup_rows(TODAY + DAY))])
    poll(monkeypatch)
    assert client.get("/rates").get_json() == undated
    set_clock(monkeypatch, NOON + DAY + 1)
    poll(monkeypatch)
    assert client.get("/rates").get_json()["source"] == "Frankfurter"


def test_backup_is_refreshed_every_two_hours_while_needed(monkeypatch):
    provider = use(monkeypatch, DOWN, backup=[Reply(backup_rows())])
    now, calls = NOON, []
    for wait in poll(monkeypatch, 12):  # the real gaps between tries
        set_clock(monkeypatch, now)
        poll(monkeypatch)
        calls.append(len(provider.backup.calls))
        now += wait
    # One before the clock starts, then tries at 0, 5, 15, 35, 75, 155 minutes and every 2 hours
    assert calls == [1, 1, 1, 1, 1, 2, 3, 4, 5, 6, 7, 8]


def test_backup_far_from_the_held_rates_is_not_used(monkeypatch, client):
    held = main_reply(TODAY - 3 * DAY)
    monkeypatch.setattr(backend, "exchange_data", held)
    use(monkeypatch, DOWN, backup=[Reply(backup_rows(EUR=80))])
    poll(monkeypatch)
    assert client.get("/rates").get_json() == held


@pytest.mark.parametrize("rates, used", [
    ({"EUR": 0.95}, True), ({"EUR": 0.97}, False), ({"EUR": 0.66}, False),
    ({"GBP": 0.71}, True), ({"GBP": 0.73}, False), ({"GBP": 0.49}, False), ({"JPY": 4}, False)])
def test_backup_replaces_held_rates_only_if_close(monkeypatch, capfd, client, rates, used):
    """The euro and pound are held to a closer limit; any popular currency far off means no switch."""
    held = main_reply(TODAY - 3 * DAY)
    monkeypatch.setattr(backend, "exchange_data", held)
    use(monkeypatch, DOWN, backup=[Reply(backup_rows(**rates))])
    poll(monkeypatch)
    body = client.get("/rates").get_json()
    if used:
        assert body["source"] == "Frankfurter"
    else:
        assert body == held
        assert f"from ExchangeRate-API. Comparison ignored: 1 too far apart, such as {next(iter(rates))}." in capfd.readouterr().out


def test_single_wrong_backup_rate_is_left_out(monkeypatch, client):
    monkeypatch.setattr(backend, "exchange_data", main_reply(TODAY - 3 * DAY))
    use(monkeypatch, DOWN, backup=[Reply(backup_rows(ALL=2500))])
    poll(monkeypatch)
    assert client.get("/rates").get_json()["source"] == "Frankfurter"
    assert set(rates_of(client)) == backend.BACKUP_CURRENCIES - {"ALL"}


# ── The daily comparison ────────────────────────────────────────

def test_far_apart_rate_is_left_out_and_logged(monkeypatch, capfd, caplog, client, db, stored):
    use(monkeypatch, Reply(main_reply(ZWG=2, SDG=3.5, AED=3.75, INR=2.6)),
        backup=[Reply(backup_rows(ZWG=26))])
    poll(monkeypatch)
    expected = main_reply(without=["ZWG"], SDG=3.5, AED=3.75, INR=2.6)
    assert client.get("/rates").get_json() == expected  # AED is exactly 1.5 apart
    backend.retry_daily_store()
    assert stored == {("2026-12-01", c): rate for c, rate in expected["conversion_rates"].items()}
    lines = [line for line in assert_output_neutral(capfd, caplog).splitlines() if line.startswith("Serving")]
    assert lines == ["Serving 153 rates from ExchangeRate-API. Left out, as the two sources are far apart: ZWG. "
                     "More than 5% apart: AED, SDG."]


def test_left_out_rate_stays_out_until_the_sources_agree(monkeypatch, client, db, stored):
    wrong, right = Reply(main_reply(ZWG=2)), Reply(main_reply(ZWG=2.4))
    provider = use(monkeypatch, wrong, wrong, wrong, right, backup=[Reply(backup_rows()), Reply(backup_rows(ZWG=26))])
    provider.backup.outcomes.pop(0)
    poll(monkeypatch)
    set_clock(monkeypatch, NOON + NORMAL)
    poll(monkeypatch)
    assert "ZWG" not in rates_of(client)
    backend.store_daily_rates()
    assert ("2026-12-01", "EUR") in stored and ("2026-12-01", "ZWG") not in stored
    assert len(provider.backup.calls) == 1
    provider.backup.outcomes = [Reply(backup_rows())]
    set_clock(monkeypatch, NOON + DAY)
    poll(monkeypatch)
    assert rates_of(client)["ZWG"] == 2.4


@pytest.mark.parametrize("count, kept", [(5, False), (6, True)])
def test_many_far_apart_rates_are_not_judged(monkeypatch, capfd, client, count, kept):
    codes = ["ALL", "JPY", "KWD", "SEK", "THB", "ZWG"][:count]  # popular ones count too
    main = main_reply(**dict.fromkeys(codes, 50))
    use(monkeypatch, Reply(main), backup=[Reply(backup_rows())])
    poll(monkeypatch)
    assert (client.get("/rates").get_json() == main) == kept
    assert ("Comparison ignored: 6 too far apart" in capfd.readouterr().out) == kept


@pytest.mark.parametrize("code", ["EUR", "GBP"])
def test_main_currencies_are_never_left_out(monkeypatch, client, code):
    main = main_reply(**{code: 0.3, "ZWG": 50})
    use(monkeypatch, Reply(main), backup=[Reply(backup_rows())])
    poll(monkeypatch)
    assert client.get("/rates").get_json() == main


@pytest.mark.parametrize("days, left_out", [(2.9, True), (3, False)])
def test_last_good_comparison_lasts_three_days(monkeypatch, client, days, left_out):
    later = NOON + int(days * DAY)
    use(monkeypatch, Reply(main_reply(ZWG=2)), Reply(main_reply(later - 3600, ZWG=2)),
        backup=[Reply(backup_rows(ZWG=26)), DOWN])
    poll(monkeypatch)
    set_clock(monkeypatch, later)
    poll(monkeypatch)
    assert ("ZWG" not in rates_of(client)) == left_out


def test_comparison_is_fetched_once_a_day(monkeypatch):
    """And the main provider is called exactly as often as without it."""
    times = [NOON + update * NORMAL for update in range(36)]  # three days
    provider = use(monkeypatch, *(Reply(main_reply(now - now % DAY)) for now in times),
                   backup=[Reply(backup_rows())])
    for now in times:
        set_clock(monkeypatch, now)
        assert poll(monkeypatch) == [NORMAL]
    assert len(provider.calls) == 36
    assert len(provider.backup.calls) == 3


def test_same_situation_is_logged_once(monkeypatch, capfd):
    use(monkeypatch, Reply(main_reply(ZWG=2)), backup=[Reply(backup_rows(ZWG=26))])
    poll(monkeypatch, 5)
    assert capfd.readouterr().out.count("Left out") == 1


@pytest.mark.parametrize("code", ["JPY", "CHF", "CAD", "AUD", "NZD", "CNY", "INR", "AED", "SAR", "ZAR", "SGD", "HKD"])
def test_popular_currency_is_kept_and_logged(monkeypatch, capfd, client, db, stored, code):
    main = main_reply(**{code: 50, "ZWG": 50})
    use(monkeypatch, Reply(main), backup=[Reply(backup_rows())])
    poll(monkeypatch)
    rates = rates_of(client)
    assert rates[code] == 50 and "ZWG" not in rates
    backend.retry_daily_store()
    assert stored[("2026-12-01", code)] == 50
    assert f"far apart: ZWG. Kept, though the two sources are far apart: {code}." in capfd.readouterr().out


def test_log_holds_no_text_from_a_reply(monkeypatch, capfd):
    text = "text from a reply"
    main = {**main_reply(ZWG=2), "source": text, "note": text}
    use(monkeypatch, Reply({**main, "source": "Frankfurter"}), Reply(main),
        backup=[DOWN, Reply([{**entry, "source": text, "note": text} for entry in backup_rows(ZWG=26)])])
    poll(monkeypatch)
    assert "Serving 154 rates from ExchangeRate-API.\n" in capfd.readouterr().out
    poll(monkeypatch)
    out = capfd.readouterr().out
    assert "Serving 153 rates from ExchangeRate-API. Left out" in out
    assert text not in out


def test_error_in_the_comparison_changes_nothing(monkeypatch, capfd, client, db, stored):
    def broken(*args):
        raise KeyError(KEY)

    monkeypatch.setattr(backend, "compare_rates", broken)
    use(monkeypatch, Reply(main_reply()), backup=[Reply(backup_rows())])
    assert poll(monkeypatch, 3) == [NORMAL] * 3
    assert client.get("/rates").get_json() == main_reply()
    backend.retry_daily_store()
    assert len(stored) == len(main_reply()["conversion_rates"])
    out = capfd.readouterr().out
    assert "Comparison failed: KeyError." in out and KEY not in out


def test_backup_calls_have_the_same_limits(monkeypatch):
    provider = use(monkeypatch, Reply(main_reply()), backup=[Reply(backup_rows())])
    poll(monkeypatch)
    assert provider.backup.calls == provider.calls  # time limits, no redirects, read in pieces


# ── History ─────────────────────────────────────────────────────

def test_backup_rates_are_never_stored(monkeypatch, db, stored):
    """Not with nothing held, nor with late rates held; the main provider's are once it returns."""
    use(monkeypatch, DOWN, DOWN, Reply(main_reply(TODAY - 3 * DAY, EUR=0.7)), DOWN, DOWN, Reply(main_reply()),
        backup=[Reply(backup_rows(TODAY))])
    poll(monkeypatch)
    assert backend.choose_rates()[0]["source"] == "Frankfurter"
    backend.store_daily_rates()
    backend.retry_daily_store()
    assert db.queries == [] and stored == {}
    backend.store_daily_rates()  # late, but the main provider's own, under their own date
    late = main_reply(TODAY - 3 * DAY, EUR=0.7)["conversion_rates"]
    assert stored == {("2026-11-28", code): rate for code, rate in late.items()}
    stored.clear()
    poll(monkeypatch)
    assert backend.choose_rates()[0]["source"] == "Frankfurter"
    backend.store_daily_rates()
    backend.retry_daily_store()
    assert stored == {}
    poll(monkeypatch)
    backend.retry_daily_store()
    assert stored == {("2026-12-01", c): rate for c, rate in main_reply()["conversion_rates"].items()}


# ── Startup ─────────────────────────────────────────────────────

def test_boot_on_backup_then_main_provider_returns(monkeypatch, capfd, caplog, db, stored):
    use(monkeypatch, DOWN, Reply(main_reply()), backup=[Reply(backup_rows())])
    boot = Boot(monkeypatch)
    boot.run()
    assert boot.get("/rates").get_json()["source"] == "Frankfurter"  # as soon as it serves
    boot.next_update()
    assert boot.waits == [5 * MINUTE, NORMAL]
    assert stored == {}
    assert boot.get("/rates").get_json() == main_reply()
    boot.jobs["retry_daily_store"][0]()
    assert len(stored) == len(main_reply()["conversion_rates"])
    out = assert_output_neutral(capfd, caplog)
    assert "Serving 153 rates from Frankfurter." in out
    assert "Serving 154 rates from ExchangeRate-API." in out


def test_boot_with_both_down(monkeypatch, db, stored):
    use(monkeypatch, DOWN, DOWN, Reply(main_reply()))
    boot = Boot(monkeypatch)
    boot.run()
    assert boot.get("/rates").status_code == 503
    boot.next_update()
    boot.next_update()
    assert boot.waits == [5 * MINUTE, 10 * MINUTE, NORMAL]
    assert boot.get("/rates").get_json() == main_reply()


@pytest.fixture
def slow_backup(monkeypatch):
    """A backup that answers only once this event is set."""
    release = threading.Event()
    provider = use(monkeypatch, Reply(main_reply(ZWG=2)), backup=[Reply(backup_rows(ZWG=26))])
    answer = provider.backup.get

    def slow(url, **kwargs):
        assert release.wait(20)
        return answer(url, **kwargs)

    provider.backup.get = slow
    yield release
    release.set()


def test_first_store_waits_a_minute_at_most(monkeypatch, db, stored, slow_backup):
    limits = []
    wait = threading.Event.wait

    def short_wait(self, timeout=None):
        if timeout == 60:
            limits.append(timeout)
            timeout = 0.05
        return wait(self, timeout)

    monkeypatch.setattr(threading.Event, "wait", short_wait)
    boot = Boot(monkeypatch)
    boot.run()
    boot.first_store()
    assert limits == [60]
    assert stored[("2026-12-01", "ZWG")] == 2  # not compared, so as it came


def test_boot_does_not_wait_for_the_comparison(monkeypatch, db, stored, slow_backup):
    """The site is served at once; the first store waits, so a wrong rate is not written."""
    boot = Boot(monkeypatch)
    started = time.monotonic()
    boot.run()
    assert time.monotonic() - started < 3
    assert boot.get("/rates").get_json() == main_reply(ZWG=2)
    assert stored == {}
    slow_backup.set()
    boot.first_store()
    assert len(stored) == 153 and ("2026-12-01", "ZWG") not in stored
    assert "ZWG" not in boot.get("/rates").get_json()["conversion_rates"]


# ── Requests during updates, and usage counts ───────────────────

def test_requests_never_see_a_mix(monkeypatch, client, db, stored):
    """Both sources are replaced over and over while requests and stores read them."""
    mains = [main_reply(TODAY, EUR=0.8), main_reply(TODAY, EUR=0.81), main_reply(TODAY - 3 * DAY, EUR=0.82)]
    backups = [backend.convert_backup(backup_rows(EUR=rate)) for rate in (0.83, 0.84)]
    allowed = [json.dumps(reply, sort_keys=True) for reply in [mains[0], mains[1], *backups]]
    done = threading.Event()
    use(monkeypatch, DOWN)
    monkeypatch.setattr(backend, "exchange_data", mains[0])
    monkeypatch.setattr(backend, "_rates_date", backend.utc_today())

    def swap():
        turn = 0
        while not done.is_set():
            turn += 1
            with backend._rates_lock:
                backend.exchange_data = mains[turn % 3]
            with backend._rates_lock:
                backend.backup_data, backend._backup_fetched = backups[turn % 2], NOON

    def read(_):
        body = backend.app.test_client().get("/rates").get_json()
        payload, _, _ = backend.choose_rates(for_store=True)
        return json.dumps(body, sort_keys=True), "source" in payload

    with ThreadPoolExecutor(9) as pool:
        swapping = pool.submit(swap)
        try:
            results = list(pool.map(read, range(300)))
        finally:
            done.set()
        swapping.result(5)
    assert all(body in allowed + [json.dumps(mains[2], sort_keys=True)] for body, _ in results)
    assert not any(from_backup for _, from_backup in results)


def test_usage_counts_still_know_left_out_currencies(monkeypatch):
    """Their own page still works, so its visits count."""
    known = backend.usage_totals.known_codes
    use(monkeypatch, DOWN, Reply(main_reply(ZWG=2)), backup=[Reply(backup_rows(ZWG=26))])
    body = json.dumps({"events": [["convert", "USD-EUR"], ["convert", "USD-BTC"], ["page", "chart:ZWG"]]})
    assert known() == {}
    for _ in range(2):  # on the backup, then on the main provider
        poll(monkeypatch)
        assert "BTC" not in known() and "ZWG" in known()
        assert [item for _, item, *_ in usage.read_events(body, known())] == ["USD-EUR", "chart:ZWG"]
