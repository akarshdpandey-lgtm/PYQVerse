#!/usr/bin/env python3
"""
PYQVerse Postgres-dialect regression tests.

Production runs on Postgres (Neon via DATABASE_URL); local dev and the
rest of the suite run on SQLite. Two SQLite-isms slipped through and
500'd only in production (found 13 Dec 2026, live user reports):

1. Tests would not start: bump_usage() used
   `ON CONFLICT ... DO UPDATE SET count = count + 1`. Postgres rejects
   the bare RHS `count` as ambiguous (target row vs excluded row), so
   POST /api/mock, /api/custom-test and /api/papers/start all 500'd.
2. Leaderboard server error: the daily board filters with
   `date(datetime(a.ts, '+5 hours', '30 minutes'))`, but _translate_pg
   only rewrote the un-aliased `ts` spelling, so Postgres got a call
   to the non-existent datetime() function.

This file pins both: unit checks on the translator / bump SQL, plus a
real-Postgres end-to-end run (guest + logged-in leaderboard, mock and
custom test start/submit, daily-challenge points) when pgserver is
available in the venv. Without pgserver the e2e part is skipped
loudly; the unit checks still run.

Run:  .venv/bin/python tests/postgres_regression_test.py
Exit code 0 = all passed (or e2e skipped for missing pgserver).
"""
import base64
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VENV_PY = os.path.join(ROOT, ".venv", "bin", "python")
PYTHON = VENV_PY if os.path.exists(VENV_PY) else sys.executable

PASS, FAIL = [], []


def check(name, cond, extra=""):
    (PASS if cond else FAIL).append(name)
    print(("  ok  " if cond else " FAIL ") + name +
          (f"  [{extra}]" if extra and not cond else ""))


def unit_checks():
    print("[unit] SQL translation + bump_usage spelling")
    # Import app against a throwaway SQLite DB (import runs init_db).
    tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp.close()
    os.environ["PYQVERSE_DB"] = tmp.name
    os.environ["PYQVERSE_SECRET"] = "test-secret"
    os.environ.pop("DATABASE_URL", None)
    sys.path.insert(0, ROOT)
    try:
        import app as appmod
    finally:
        sys.path.pop(0)

    daily_sql = ("SELECT * FROM attempts a WHERE "
                 "date(datetime(a.ts, '+5 hours', '30 minutes')) = ?")
    out = appmod._translate_pg(daily_sql)
    check("aliased a.ts IST-date translated for Postgres",
          "a.ts::timestamp" in out and "datetime(" not in out, out)
    bare_sql = ("SELECT * FROM attempts WHERE "
                "date(datetime(ts, '+5 hours', '30 minutes')) = ?")
    out = appmod._translate_pg(bare_sql)
    check("bare ts IST-date still translated for Postgres",
          "ts::timestamp" in out and "datetime(" not in out, out)

    recorded = {}

    class FakeDB:
        def execute(self, sql, params=()):
            recorded["sql"] = sql
            recorded["params"] = params

    appmod.bump_usage(FakeDB(), 1, "mock")
    check("bump_usage qualifies count (no PG AmbiguousColumn)",
          "usage_counters.count + 1" in recorded["sql"]
          and "SET count = count" not in recorded["sql"],
          recorded["sql"])
    os.unlink(tmp.name)


class Server:
    def __init__(self, port, database_url):
        env = dict(os.environ, PORT=str(port), DATABASE_URL=database_url,
                   PYQVERSE_SECRET="test-secret-test-secret-test-secret-1234")
        for k in ("PYQVERSE_DEV_OTP", "PYQVERSE_DEV_UNLOCK",
                  "SMTP_HOST", "PAYMENTS_ENABLED"):
            env.pop(k, None)
        self.proc = subprocess.Popen(
            [PYTHON, os.path.join(ROOT, "app.py")], env=env,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.base = f"http://127.0.0.1:{port}"
        deadline = time.time() + 60
        while time.time() < deadline:
            try:
                self.call("GET", "/api/exams")
                return
            except Exception:
                time.sleep(0.3)
        raise RuntimeError("server did not start")

    def stop(self):
        self.proc.terminate()
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()

    def call(self, method, path, body=None, token=None):
        req = urllib.request.Request(self.base + path, method=method)
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            req.add_header("Content-Type", "application/json")
        if token:
            req.add_header("Authorization", "Bearer " + token)
        try:
            with urllib.request.urlopen(req, data=data, timeout=20) as resp:
                return resp.status, json.loads(resp.read() or b"{}")
        except urllib.error.HTTPError as e:
            try:
                return e.code, json.loads(e.read() or b"{}")
            except json.JSONDecodeError:
                return e.code, {}


def submit(srv, token, started, kind, title):
    items = [{"question_id": q["id"],
              "chosen": 0 if q["type"] == "MCQ" else 1,
              "seconds": 5} for q in started["questions"]]
    return srv.call("POST", "/api/mock/submit",
                    {"items": items, "session_id": started["session_id"],
                     "seconds_taken": 25, "kind": kind, "title": title},
                    token)


def pg_checks():
    try:
        import pgserver
        import psycopg
    except ImportError:
        print("[postgres e2e] SKIP - pgserver/psycopg not in this venv; "
              "unit checks above still pin the two regressions")
        return
    print("[postgres e2e] real Postgres, production dialect")
    pg = pgserver.get_server(tempfile.mkdtemp(prefix="pyqpg-test-"),
                             cleanup_mode="delete")
    srv = None
    try:
        uri = pg.get_uri()
        srv = Server(5221, uri)

        status, _ = srv.call("GET", "/api/leaderboard")
        check("guest leaderboard overall 200 on PG", status == 200)
        status, _ = srv.call("GET", "/api/leaderboard?period=daily")
        check("guest leaderboard daily 200 on PG (was 500)",
              status == 200)

        # Verified user seeded directly: dev OTP is (correctly) banned
        # whenever DATABASE_URL makes the app think it is production.
        salt = os.urandom(16)
        digest = hashlib.pbkdf2_hmac("sha256", b"secret123", salt, 600_000)
        passhash = "pbkdf2$600000$%s$%s" % (
            base64.b64encode(salt).decode(),
            base64.b64encode(digest).decode())
        with psycopg.connect(uri) as conn:
            conn.execute(
                "INSERT INTO users(email, passhash, name, email_verified)"
                " VALUES (%s, %s, %s, 1)",
                ("pg-regression@test.in", passhash, "PG Regression"))
            conn.commit()
        status, r = srv.call("POST", "/api/login",
                             {"email": "pg-regression@test.in",
                              "password": "secret123"})
        check("login on PG", status == 200 and bool(r.get("token")), str(r))
        token = r["token"]

        _, exams = srv.call("GET", "/api/exams")
        exam_id = exams["exams"][0]["id"]

        status, _ = srv.call("POST", "/api/leaderboard/join",
                             {"display_name": "PGRegression"}, token)
        check("join leaderboard on PG", status == 200)

        # Mock start twice: 1st bump inserts the counter row, 2nd hits
        # the ON CONFLICT DO UPDATE branch that used to 500.
        for n in (1, 2):
            status, r = srv.call("POST", "/api/mock",
                                 {"exam_id": exam_id, "count": 5}, token)
            check(f"mock start #{n} on PG (was 500)",
                  status == 200 and len(r.get("questions", [])) == 5,
                  str(r)[:200])
            if status == 200:
                status, r = submit(srv, token, r, "mock", "Mock test")
                check(f"mock submit #{n} on PG",
                      status == 200 and r.get("total") == 5
                      and r.get("result_id") is not None, str(r)[:200])

        for n in (1, 2):
            status, r = srv.call("POST", "/api/custom-test",
                                 {"exam_id": exam_id, "count": 5}, token)
            check(f"custom test start #{n} on PG (was 500)",
                  status == 200 and len(r.get("questions", [])) == 5,
                  str(r)[:200])
            if status == 200:
                status, r = submit(srv, token, r, "custom", "Custom test")
                check(f"custom test submit #{n} on PG",
                      status == 200 and r.get("total") == 5,
                      str(r)[:200])

        # Daily challenge attempt -> daily board must return the row,
        # not just an empty 200.
        status, daily = srv.call("GET", "/api/daily", token=token)
        qs = (daily.get("challenge") or {}).get("questions") or []
        check("daily challenge loads on PG", status == 200 and bool(qs))
        if qs:
            q = qs[0]
            status, _ = srv.call(
                "POST", "/api/attempt",
                {"question_id": q["id"],
                 "chosen": 0 if q["type"] == "MCQ" else 1}, token)
            check("daily attempt on PG", status == 200)
        status, lb = srv.call("GET", "/api/leaderboard?period=daily",
                              token=token)
        check("logged-in daily leaderboard has my points on PG",
              status == 200 and lb.get("me")
              and lb["me"]["attempted"] >= 1
              and lb["me"]["points"] in (2, 10), str(lb)[:300])
        status, lb = srv.call("GET", "/api/leaderboard", token=token)
        check("logged-in overall leaderboard has my entry on PG",
              status == 200 and lb.get("me")
              and lb["me"]["attempted"] >= 1, str(lb)[:300])
    finally:
        if srv:
            srv.stop()
        pg.cleanup()


def main():
    unit_checks()
    pg_checks()
    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("FAILED:", ", ".join(FAIL))
        sys.exit(1)


if __name__ == "__main__":
    main()
