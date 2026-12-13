#!/usr/bin/env python3
"""PYQVerse UPI QR + UTR payment tests.

Boots the real server twice: once with UPI_ID + ADMIN_EMAIL set (full flow:
order -> QR amount server-fixed -> UTR -> admin approve/reject -> plan +
expiry) and once without UPI_ID (honest "payments opening soon").

Run:  python3 tests/payments_test.py   (exit 0 = all passed)
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VENV_PY = os.path.join(ROOT, ".venv", "bin", "python")
PYTHON = VENV_PY if os.path.exists(VENV_PY) else sys.executable
PASS, FAIL = [], []


def check(name, cond, extra=""):
    (PASS if cond else FAIL).append(name)
    print(("  ok  " if cond else " FAIL ") + name +
          (f"  [{extra}]" if extra and not cond else ""))


class Server:
    def __init__(self, port, extra_env=None):
        self.port = port
        self.db = tempfile.NamedTemporaryFile(suffix=".db", delete=False).name
        env = dict(os.environ, PORT=str(port), PYQVERSE_DB=self.db,
                   PYQVERSE_SECRET="test-secret")
        env.pop("UPI_ID", None)
        env.pop("ADMIN_EMAIL", None)
        env.pop("DATABASE_URL", None)
        env.pop("SMTP_HOST", None)
        env["PYQVERSE_DEV_OTP"] = "1"
        if extra_env:
            env.update(extra_env)
        self.proc = subprocess.Popen(
            [PYTHON, os.path.join(ROOT, "app.py")], env=env,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.base = f"http://127.0.0.1:{port}"
        deadline = time.time() + 60
        while time.time() < deadline:
            try:
                self.call("GET", "/api/plans")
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
        os.unlink(self.db)

    def _otp_finish(self, path, body, payload):
        """Dev-mode signup: register returns dev_otp; verify it and set the
        password here, merging token/user so suites keep working.
        Raw flow is covered in otp_login_test.py."""
        if path == "/api/register" and payload.get("dev_otp"):
            _, v = self.call("POST", "/api/register/verify-otp",
                             {"email": body["email"], "otp": payload["dev_otp"]})
            _, cap = self.call("GET", "/api/register/captcha")
            ans = str(eval(cap["question"].replace("=", "").replace("?", "").strip()))
            pw = body.get("password", "secret123")
            self.call("POST", "/api/register/set-password",
                      {"signup_token": v["signup_token"], "password": pw,
                       "confirm_password": pw,
                       "captcha_id": cap["captcha_id"],
                       "captcha_answer": ans})
            _, done = self.call("POST", "/api/login",
                                {"email": body["email"], "password": pw})
            payload = {**payload, **done}
        elif path == "/api/login" and payload.get("dev_otp"):
            # legacy unverified account: one-time OTP verification
            _, v = self.call("POST", "/api/login/verify-otp",
                             {"email": body["email"], "otp": payload["dev_otp"]})
            payload = {**payload, **v}
        return payload

    def call(self, method, path, body=None, token=None):
        req = urllib.request.Request(self.base + path, method=method)
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            req.add_header("Content-Type", "application/json")
        if token:
            req.add_header("Authorization", "Bearer " + token)
        try:
            with urllib.request.urlopen(req, data=data, timeout=15) as resp:
                status, payload = resp.status, json.loads(resp.read() or b"{}")
                return status, self._otp_finish(path, body, payload)
        except urllib.error.HTTPError as e:
            try:
                return e.code, json.loads(e.read() or b"{}")
            except json.JSONDecodeError:
                return e.code, {}


def register(srv, email):
    status, r = srv.call("POST", "/api/register",
                         {"email": email, "password": "StudyHard2026!",
                          "name": "Test User"})
    assert status in (200, 201), (status, r)
    return r["token"]


def main():
    print("\n[instance A] UPI_ID + ADMIN_EMAIL set")
    srv = Server(5111, {"PAYMENTS_ENABLED": "1",
                        "UPI_ID": "pyqverse@okhdfcbank",
                        "ADMIN_EMAIL": "admin@test.in"})
    try:
        buyer = register(srv, "buyer@test.in")
        admin = register(srv, "admin@test.in")
        other = register(srv, "other@test.in")

        status, r = srv.call("GET", "/api/plans", token=buyer)
        check("plans: payments_live true, single paid plan at 49",
              r["payments_live"] is True
              and r["plans"]["pro49"]["price_inr"] == 49
              and set(r["plans"]) == {"free", "pro49"}, str(r)[:200])
        status, r = srv.call("GET", "/api/me", token=admin)
        check("admin flag only for ADMIN_EMAIL",
              r["user"]["is_admin"] is True)
        status, r = srv.call("GET", "/api/me", token=buyer)
        check("buyer is not admin", r["user"]["is_admin"] is False)

        status, _ = srv.call("POST", "/api/payments/orders",
                             {"plan": "pro49"})
        check("order without login -> 401", status == 401)
        status, _ = srv.call("POST", "/api/payments/orders",
                             {"plan": "free"}, buyer)
        check("free plan order -> 400", status == 400)

        # Client tries to tamper the amount: server must ignore it.
        status, r = srv.call("POST", "/api/payments/orders",
                             {"plan": "pro49", "amount": 1}, buyer)
        o = r.get("order", {})
        check("order created, amount server-fixed at 49",
              status == 201 and o.get("amount") == 49, f"{status} {r}")
        check("UPI URI carries pa/am=49.00/cu/tr",
              "pa=pyqverse%40okhdfcbank" in o.get("upi_uri", "")
              and "am=49.00" in o["upi_uri"] and "cu=INR" in o["upi_uri"]
              and o["ref"] in o["upi_uri"], o.get("upi_uri", ""))
        check("QR SVG present", bool(o.get("qr_svg"))
              and "<svg" in o["qr_svg"])
        ref = o["ref"]

        status, r2 = srv.call("POST", "/api/payments/orders",
                              {"plan": "pro49"}, buyer)
        check("re-opening pricing reuses the unpaid order",
              r2["order"]["ref"] == ref)

        status, _ = srv.call("POST", f"/api/payments/orders/{ref}/utr",
                             {"utr": "123"}, buyer)
        check("short UTR -> 400", status == 400)
        status, _ = srv.call("POST", f"/api/payments/orders/{ref}/utr",
                             {"utr": "512345678901"}, other)
        check("someone else's order -> 404", status == 404)
        status, r = srv.call("POST", f"/api/payments/orders/{ref}/utr",
                             {"utr": "5123 4567 8901"}, buyer)
        check("UTR accepted, status pending",
              status == 200 and r["order"]["status"] == "pending"
              and r["order"]["utr"] == "512345678901", f"{status} {r}")
        oid = r["order"]["id"]

        status, _ = srv.call("POST", "/api/payments/orders",
                             {"plan": "pro49"}, buyer)
        check("second order while one pending -> 409", status == 409)

        status, _ = srv.call("GET", "/api/admin/payment-orders", token=buyer)
        check("non-admin cannot list orders -> 403", status == 403)
        status, r = srv.call("GET", "/api/admin/payment-orders", token=admin)
        check("admin sees pending order with buyer email + UTR",
              status == 200 and len(r["orders"]) == 1
              and r["orders"][0]["user_email"] == "buyer@test.in"
              and r["orders"][0]["utr"] == "512345678901", str(r)[:300])

        status, r = srv.call("POST",
                             f"/api/admin/payment-orders/{oid}/approve",
                             {}, admin)
        check("approve -> approved + plan_until ~30 days",
              status == 200 and r["order"]["status"] == "approved"
              and r["plan_until"], f"{status} {r}")
        until = datetime.fromisoformat(r["plan_until"])
        check("plan_until is ~30 days out",
              timedelta(days=29) < until - datetime.now(timezone.utc)
              < timedelta(days=31))
        status, r = srv.call("GET", "/api/me", token=buyer)
        check("buyer now Pro with expiry",
              r["user"]["plan"] == "pro49" and r["user"]["plan_until"])
        status, _ = srv.call("POST",
                             f"/api/admin/payment-orders/{oid}/approve",
                             {}, admin)
        check("double approve -> 409", status == 409)

        # Duplicate UTR across users must be rejected.
        status, r = srv.call("POST", "/api/payments/orders",
                             {"plan": "pro49"}, other)
        ref2 = r["order"]["ref"]
        check("second buyer order amount 49", r["order"]["amount"] == 49)
        status, _ = srv.call("POST", f"/api/payments/orders/{ref2}/utr",
                             {"utr": "512345678901"}, other)
        check("duplicate UTR -> 409", status == 409)
        status, r = srv.call("POST", f"/api/payments/orders/{ref2}/utr",
                             {"utr": "612345678901"}, other)
        oid2 = r["order"]["id"]
        status, r = srv.call("POST",
                             f"/api/admin/payment-orders/{oid2}/reject",
                             {}, admin)
        check("reject works", status == 200
              and r["order"]["status"] == "rejected")
        status, r = srv.call("GET", "/api/payments/orders", token=other)
        check("user sees own rejected status",
              r["orders"][0]["status"] == "rejected"
              and r["plan"] == "free")
        status, r = srv.call("GET", "/api/payments/orders", token=buyer)
        check("buyer order history shows approved",
              r["orders"][0]["status"] == "approved"
              and r["plan"] == "pro49" and r["plan_until"])
    finally:
        srv.stop()

    print("\n[instance B] dormant: UPI_ID set but PAYMENTS_ENABLED off - sab free")
    srv = Server(5112, {"UPI_ID": "pyqverse@okhdfcbank",
                        "ADMIN_EMAIL": "admin@test.in"})
    try:
        tok = register(srv, "buyer2@test.in")
        adm = register(srv, "admin@test.in")
        status, r = srv.call("GET", "/api/plans", token=tok)
        check("early access: payments dormant, note says free",
              r["payments_live"] is False and r["early_access"] is True
              and "Everything is free" in r["note"])
        status, r = srv.call("POST", "/api/payments/orders",
                             {"plan": "pro49"}, tok)
        check("order while dormant -> 503 everything free",
              status == 503 and "free" in r["error"])
        status, r = srv.call("GET", "/api/me", token=tok)
        lim = r["user"]["limits"]
        check("free user gets full unlimited limits in early access",
              r["user"]["plan"] == "free" and r["user"]["early_access"] is True
              and lim["fresh_sets_per_day"] is None
              and lim["mocks_per_day"] is None
              and lim["mock_max_questions"] == 100
              and lim["full_paper"] is True and lim["full_analysis"] is True
              and lim["flashcards_shown"] is None
              and lim["notes_shown"] is None)
        status, r = srv.call("GET", "/api/flashcards", token=tok)
        check("flashcards uncapped for logged-in early user",
              r.get("capped") is False, str(r)[:160])
        status, r = srv.call("GET", "/api/notes", token=tok)
        check("notes uncapped for logged-in early user",
              r.get("capped") is False)
        status, r = srv.call("GET", "/api/admin/stats", token=adm)
        check("admin stats: user count + dormant",
              status == 200 and r["total_users"] == 2
              and r["payments_enabled"] is False, str(r))
        status, _ = srv.call("GET", "/api/admin/stats", token=tok)
        check("admin stats non-admin -> 403", status == 403)
    finally:
        srv.stop()

    print(f"\n{len(PASS)}/{len(PASS) + len(FAIL)} payment tests passed")
    if FAIL:
        print("FAILED:", FAIL)
        sys.exit(1)


if __name__ == "__main__":
    main()
