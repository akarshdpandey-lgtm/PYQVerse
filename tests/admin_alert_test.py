#!/usr/bin/env python3
"""
PYQVerse admin-alert email tests.

Server-side problems (500, database error, OTP email failure, login
failure spike) must mail the founder via the same route as OTP email
(Brevo HTTPS API, SMTP fallback), subject "PYQVerse alert: <problem>",
with IST time + endpoint + short detail. Same problem alerts at most
once per 30 minutes; a different problem still alerts. Alert delivery
failure must never crash the app or leak detail to the user.

Brevo is mocked with a local HTTP server (BREVO_API_URL override);
PYQVERSE_ALERT_SYNC=1 makes delivery deterministic in tests.

Run:  python3 tests/admin_alert_test.py
Exit code 0 = all passed.
"""
import json
import os
import sqlite3
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

PASS, FAIL = [], []


def check(name, cond, extra=""):
    (PASS if cond else FAIL).append(name)
    print(("  ok  " if cond else " FAIL ") + name +
          (f"  [{extra}]" if extra and not cond else ""))


# --- mock Brevo -----------------------------------------------------------
brevo_calls = []
brevo_status = [201]


class FakeBrevo(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        brevo_calls.append({"api_key": self.headers.get("api-key"),
                            "payload": json.loads(body or b"{}")})
        self.send_response(brevo_status[0])
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"messageId":"mock-alert"}')

    def log_message(self, *a):
        pass


brevo_srv = HTTPServer(("127.0.0.1", 0), FakeBrevo)
threading.Thread(target=brevo_srv.serve_forever, daemon=True).start()

# --- app under test (fresh temp DB, Brevo mock, sync alerts) --------------
os.environ["PYQVERSE_DB"] = tempfile.NamedTemporaryFile(
    suffix=".db", delete=False).name
os.environ["PYQVERSE_SECRET"] = "admin-alert-test-secret-0123456789abcdef"
os.environ["BREVO_API_KEY"] = "mock-brevo-key"
os.environ["BREVO_API_URL"] = (
    f"http://127.0.0.1:{brevo_srv.server_port}/v3/smtp/email")
os.environ["SMTP_FROM"] = "PYQVerse <akarshdpandey@gmail.com>"
os.environ["PYQVERSE_ALERT_SYNC"] = "1"
for k in ("DATABASE_URL", "SMTP_HOST", "RESEND_API_KEY", "ADMIN_EMAIL",
          "ADMIN_ALERT_EMAIL", "APP_BASE_URL"):
    os.environ.pop(k, None)

import app as appmod  # noqa: E402

flask_app = appmod.app
flask_app.config["TESTING"] = False
flask_app.config["PROPAGATE_EXCEPTIONS"] = False


@flask_app.get("/api/__boom")
def __boom():
    raise RuntimeError("kaboom-secret-detail")


@flask_app.get("/api/__boom2")
def __boom2():
    raise ValueError("second problem detail")


@flask_app.get("/api/__dbboom")
def __dbboom():
    raise sqlite3.OperationalError("database is locked")


client = flask_app.test_client()


def alerts():
    return [c for c in brevo_calls
            if c["payload"].get("subject", "").startswith("PYQVerse alert:")]


# --- 1. 500 -> alert email via mock Brevo ---------------------------------
r = client.get("/api/__boom")
check("500 response is generic (no detail leak)",
      r.status_code == 500
      and b"kaboom" not in r.data and b"alert" not in r.data.lower(),
      r.data[:200])
a = alerts()
check("500 par alert email gaya (mock Brevo)", len(a) == 1, str(brevo_calls))
if a:
    p = a[0]["payload"]
    check("alert recipient = founder, api-key sent",
          p["to"] == [{"email": "akarshdpandey@gmail.com"}]
          and a[0]["api_key"] == "mock-brevo-key", str(p))
    check("alert subject saaf hai",
          p["subject"] == "PYQVerse alert: Server error (500)", p["subject"])
    body = p.get("textContent", "")
    check("alert body: problem + IST time + endpoint + detail",
          "Server error (500)" in body and "IST" in body
          and "GET /api/__boom" in body
          and "kaboom-secret-detail" in body, body[:300])

# --- 2. same problem again within 30 min -> no second alert ---------------
r = client.get("/api/__boom")
check("dusra same 500 bhi generic 500", r.status_code == 500)
check("30 min ke andar dusra same alert NAHI gaya", len(alerts()) == 1,
      str(len(alerts())))

# --- 3. different problem -> alert goes ------------------------------------
r = client.get("/api/__boom2")
check("alag problem ka alert gaya", r.status_code == 500
      and len(alerts()) == 2, str(len(alerts())))

# --- 4. database error classified separately -------------------------------
r = client.get("/api/__dbboom")
a = alerts()
check("database error alert (alag subject)",
      r.status_code == 500 and len(a) == 3
      and a[-1]["payload"]["subject"] == "PYQVerse alert: Database error"
      and "database is locked" in a[-1]["payload"]["textContent"],
      str([c["payload"]["subject"] for c in a]))

# --- 5. login failure spike -------------------------------------------------
for i in range(appmod.LOGIN_FAIL_SPIKE):
    r = client.post("/api/login", json={
        "email": f"spike{i}@test.in", "password": "wrong-password"})
    assert r.status_code == 401, r.status_code
a = alerts()
check("login fail spike alert gaya",
      any(c["payload"]["subject"] == "PYQVerse alert: Login failure spike"
          for c in a), str([c["payload"]["subject"] for c in a]))
spike = [c for c in a if "Login failure spike" in c["payload"]["subject"]]
check("spike alert me koi email/password nahi",
      spike and "spike0@test.in" not in spike[0]["payload"]["textContent"]
      and "wrong-password" not in spike[0]["payload"]["textContent"])

# --- 6. OTP email failure ----------------------------------------------------
brevo_status[0] = 500  # Brevo down: OTP send fails, alert send also fails
before = len(brevo_calls)
r = client.post("/api/register", json={
    "name": "Otp Fail", "email": "otpfail@test.in"})
check("OTP email fail -> honest 502, app crash nahi",
      r.status_code == 502, f"{r.status_code} {r.data[:150]}")
check("OTP fail par alert bhejne ki koshish hui",
      any(c["payload"].get("subject") ==
          "PYQVerse alert: OTP email failed to send"
          for c in brevo_calls[before:]),
      str([c["payload"].get("subject") for c in brevo_calls[before:]]))
brevo_status[0] = 201

# --- 7. alert delivery failure never crashes --------------------------------
brevo_status[0] = 500
appmod._ALERT_LAST.clear()
r = client.get("/api/__boom")
check("alert fail hone par bhi app zinda, generic 500",
      r.status_code == 500 and b"kaboom" not in r.data)
r = client.get("/api/exams")
check("alert fail ke baad normal API theek", r.status_code == 200)
brevo_status[0] = 201

# --- 8. dedupe window expiry (simulate 31 min later) -------------------------
appmod._ALERT_LAST.clear()
before = len(alerts())
client.get("/api/__boom")
check("dedupe window ke baad alert phir gaya",
      len(alerts()) == before + 1)

print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILED:", FAIL)
sys.exit(1 if FAIL else 0)
