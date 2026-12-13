#!/usr/bin/env python3
"""
PYQVerse email-OTP login tests (raw flow, no auto-verify helper).

Founder decision 13 Dec 2026 (final): Google login hidden. Signup EK
hi screen par: name -> email Verify button (sahi email par active)
-> OTP wahi screen par -> password + confirm
password (live same check) + math captcha -> account created +
welcome email -> login page. Login = email + password,
direct (no OTP every time), email must be verified; a legacy
unverified account gets a one-time OTP verification at login.

Covers: signup OTP step returns NO token and creates NO account yet,
wrong OTP rejected, 5 wrong attempts kill the OTP, expired OTP
rejected, resend invalidates the old OTP, weak password rejected at
set-password, confirm-password mismatch rejected, wrong/reused captcha
rejected, correct flow creates account (NO token) + welcome email via
mock SMTP, then login gives a working token with the name saved,
login after signup is direct (no OTP), legacy unverified login asks
OTP once then direct, OTP stored hashed, Google hidden by default, and
production (no SMTP, no dev flag) answers honestly with 503.

Run:  python3 tests/otp_login_test.py
Exit code 0 = all passed.
"""
import json
import os
import sqlite3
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


class Server:
    def __init__(self, port, extra_env=None):
        self.port = port
        self.db = tempfile.NamedTemporaryFile(suffix=".db", delete=False).name
        env = dict(os.environ, PORT=str(port), PYQVERSE_DB=self.db,
                   PYQVERSE_SECRET="test-secret")
        for k in ("DATABASE_URL", "SMTP_HOST", "BREVO_API_KEY",
                  "BREVO_API_URL", "GOOGLE_CLIENT_ID",
                  "GOOGLE_LOGIN_ENABLED", "PYQVERSE_DEV_UNLOCK"):
            env.pop(k, None)
        if extra_env:
            env.update(extra_env)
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
        os.unlink(self.db)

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
                return resp.status, json.loads(resp.read() or b"{}")
        except urllib.error.HTTPError as e:
            try:
                return e.code, json.loads(e.read() or b"{}")
            except json.JSONDecodeError:
                return e.code, {}


def solve_captcha(srv):
    status, cap = srv.call("GET", "/api/register/captcha")
    assert status == 200 and cap.get("captcha_id"), cap
    ans = eval(cap["question"].replace("=", "").replace("?", "").strip())
    return cap["captcha_id"], str(ans)


def wrong_otp(otp):
    return "000000" if otp != "000000" else "111111"


def main():
    print("[dev instance] OTP returned as dev_otp (no SMTP)")
    srv = Server(5082, {"PYQVERSE_DEV_OTP": "1"})
    try:
        # --- signup step 1: name + email -> OTP, NO token, NO account ---
        status, r = srv.call("POST", "/api/register",
                             {"name": "OTP Tester", "email": "otp@test.in"})
        check("register -> OTP step, no token",
              status == 200 and r.get("otp_required") is True
              and not r.get("token") and bool(r.get("dev_otp")), str(r))
        otp = r["dev_otp"]
        check("OTP is 6 digits", len(otp) == 6 and otp.isdigit(), otp)
        status, _ = srv.call("POST", "/api/login",
                             {"email": "otp@test.in", "password": "secret123"})
        check("no account before OTP verify + password", status == 401)
        status, _ = srv.call("POST", "/api/register",
                             {"name": "", "email": "x@test.in"})
        check("empty name rejected", status == 400)

        # --- wrong OTP rejected, right OTP -> signup token (not session) ---
        status, r = srv.call("POST", "/api/register/verify-otp",
                             {"email": "otp@test.in", "otp": wrong_otp(otp)})
        check("wrong OTP rejected", status == 401 and not r.get("signup_token"))
        status, r = srv.call("POST", "/api/register/verify-otp",
                             {"email": "otp@test.in", "otp": otp})
        check("correct OTP -> signup token, still no session token",
              status == 200 and bool(r.get("signup_token"))
              and not r.get("token"), str(r))
        signup_token = r["signup_token"]
        status, _ = srv.call("POST", "/api/register/verify-otp",
                             {"email": "otp@test.in", "otp": otp})
        check("OTP single-use", status == 401)

        # --- set password: weak/mismatch/captcha rejected, good -> account
        status, _ = srv.call("POST", "/api/register/set-password",
                             {"signup_token": signup_token,
                              "password": "12345678",
                              "confirm_password": "12345678"})
        check("common password rejected at set-password", status == 400)
        cap_id, cap_ans = solve_captcha(srv)
        status, r = srv.call("POST", "/api/register/set-password",
                             {"signup_token": signup_token,
                              "password": "secret123",
                              "confirm_password": "secret124",
                              "captcha_id": cap_id,
                              "captcha_answer": cap_ans})
        check("confirm password mismatch rejected",
              status == 400 and "do not match" in r.get("error", ""), str(r))
        status, r = srv.call("POST", "/api/register/set-password",
                             {"signup_token": signup_token,
                              "password": "secret123",
                              "confirm_password": "secret123",
                              "captcha_id": cap_id,
                              "captcha_answer": str(int(cap_ans) + 1)})
        check("wrong captcha rejected",
              status == 400 and r.get("captcha_error") is True, str(r))
        status, r = srv.call("POST", "/api/register/set-password",
                             {"signup_token": signup_token,
                              "password": "secret123",
                              "confirm_password": "secret123",
                              "captcha_id": cap_id,
                              "captcha_answer": cap_ans})
        check("captcha one-time (reuse rejected)",
              status == 400 and r.get("captcha_error") is True, str(r))
        cap_id, cap_ans = solve_captcha(srv)
        status, r = srv.call("POST", "/api/register/set-password",
                             {"signup_token": signup_token,
                              "password": "secret123",
                              "confirm_password": "secret123",
                              "captcha_id": cap_id,
                              "captcha_answer": cap_ans})
        check("set password -> account created, NO token (login page next)",
              status == 201 and r.get("account_created") is True
              and not r.get("token")
              and r.get("welcome_email_sent") is False, str(r))
        status, r = srv.call("POST", "/api/login",
                             {"email": "otp@test.in", "password": "secret123"})
        check("login after signup -> token, name saved, verified",
              status == 200 and bool(r.get("token"))
              and r["user"]["name"] == "OTP Tester"
              and r["user"]["email_verified"] is True, str(r))
        token = r["token"]
        status, r = srv.call("GET", "/api/me", token=token)
        check("token works on /api/me", status == 200)
        cap_id, cap_ans = solve_captcha(srv)
        status, _ = srv.call("POST", "/api/register/set-password",
                             {"signup_token": signup_token,
                              "password": "secret123",
                              "confirm_password": "secret123",
                              "captcha_id": cap_id,
                              "captcha_answer": cap_ans})
        check("signup token cannot create a second account (single-use)", status in (401, 409))
        status, r = srv.call("POST", "/api/register",
                             {"name": "OTP Tester", "email": "otp@test.in"})
        check("duplicate register -> Account already exists, no OTP",
              status == 409 and r.get("account_exists") is True
              and r.get("error") == "Account already exists"
              and not r.get("dev_otp") and not r.get("otp_required"), str(r))
        status, r = srv.call("POST", "/api/register",
                             {"name": "OTP Tester", "email": "otp@test.in",
                              "lang": "hi"})
        check("duplicate register Hindi me khata pehle se maujood",
              status == 409 and r.get("account_exists") is True
              and r.get("error") == "खाता पहले से मौजूद है", str(r))

        # --- login: direct, NO OTP ---
        status, r = srv.call("POST", "/api/login",
                             {"email": "otp@test.in", "password": "secret123"})
        check("login direct (verified email, no OTP)",
              status == 200 and bool(r.get("token"))
              and not r.get("otp_required")
              and r["user"]["email"] == "otp@test.in", str(r))
        status, _ = srv.call("POST", "/api/login",
                             {"email": "otp@test.in", "password": "wrong-pass"})
        check("login bad password -> 401", status == 401)

        # --- resend invalidates old OTP (fresh signup) ---
        status, r = srv.call("POST", "/api/register",
                             {"name": "Second User", "email": "two@test.in"})
        otp_a = r["dev_otp"]
        status, r = srv.call("POST", "/api/register/resend-otp",
                             {"email": "two@test.in"})
        check("resend gives new OTP", status == 200 and bool(r.get("dev_otp")))
        otp_b = r["dev_otp"]
        if otp_b != otp_a:
            status, _ = srv.call("POST", "/api/register/verify-otp",
                                 {"email": "two@test.in", "otp": otp_a})
            check("old OTP dead after resend", status == 401)

        # --- 5 wrong attempts kill the OTP ---
        for _ in range(5):
            status, _ = srv.call("POST", "/api/register/verify-otp",
                                 {"email": "two@test.in",
                                  "otp": wrong_otp(otp_b)})
        check("5th wrong attempt rejected", status == 401)
        status, _ = srv.call("POST", "/api/register/verify-otp",
                             {"email": "two@test.in", "otp": otp_b})
        check("correct OTP dead after 5 wrong attempts", status == 401)

        # --- expired OTP rejected (backdate in DB) ---
        status, r = srv.call("POST", "/api/register",
                             {"name": "Second User", "email": "two@test.in"})
        otp_c = r["dev_otp"]
        conn = sqlite3.connect(srv.db)
        conn.execute("UPDATE pending_signups SET "
                     "expires_at='2000-01-01T00:00:00+00:00'")
        conn.commit(); conn.close()
        status, r = srv.call("POST", "/api/register/verify-otp",
                             {"email": "two@test.in", "otp": otp_c})
        check("expired OTP rejected", status == 401
              and not r.get("signup_token"), f"{status} {r}")

        # --- OTP stored hashed, never plaintext ---
        status, r = srv.call("POST", "/api/register",
                             {"name": "Second User", "email": "two@test.in"})
        otp_d = r["dev_otp"]
        conn = sqlite3.connect(srv.db)
        hashes = [row[0] for row in conn.execute(
            "SELECT otp_hash FROM pending_signups")]
        conn.close()
        check("OTP stored hashed (no plaintext in DB)",
              bool(hashes) and otp_d not in hashes
              and all(len(h) == 64 for h in hashes), str(hashes))

        # --- legacy unverified account: one-time OTP at login ---
        conn = sqlite3.connect(srv.db)
        conn.execute("UPDATE users SET email_verified=0 "
                     "WHERE email='otp@test.in'")
        conn.commit(); conn.close()
        status, r = srv.call("POST", "/api/login",
                             {"email": "otp@test.in", "password": "secret123"})
        check("unverified legacy login -> one-time OTP, no token",
              status == 200 and r.get("otp_required") is True
              and r.get("email_verification_required") is True
              and not r.get("token") and bool(r.get("dev_otp")), str(r))
        status, r = srv.call("POST", "/api/login/verify-otp",
                             {"email": "otp@test.in", "otp": r["dev_otp"]})
        check("legacy OTP verify -> token", status == 200
              and bool(r.get("token")))
        status, r = srv.call("POST", "/api/login",
                             {"email": "otp@test.in", "password": "secret123"})
        check("after verification, login direct again",
              status == 200 and bool(r.get("token"))
              and not r.get("otp_required"))

        # --- Google hidden by default ---
        status, cfg = srv.call("GET", "/api/auth/config")
        check("google hidden by default (flag off)",
              status == 200 and cfg["google_enabled"] is False
              and cfg["google_client_id"] is None, str(cfg))
        status, _ = srv.call("POST", "/api/auth/google",
                             {"credential": "anything"})
        check("google endpoint refuses while flag off", status == 503)
    finally:
        srv.stop()

    print("\n[production instance] no SMTP, no dev flag -> honest 503")
    srv = Server(5081)
    try:
        status, r = srv.call("POST", "/api/register",
                             {"name": "Prod User", "email": "prod@test.in"})
        check("register without SMTP -> honest 503, no fake success",
              status == 503 and not r.get("token")
              and not r.get("dev_otp"), str(r))
        status, r = srv.call("POST", "/api/login",
                             {"email": "prod@test.in", "password": "secret123"})
        check("login unknown user still 401 (no enumeration)",
              status == 401, str(r))
    finally:
        srv.stop()

    print("\n[mock SMTP instance] OTP + welcome email really sent")
    import socket
    import threading
    received = []
    listener = socket.socket()
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind(("127.0.0.1", 0))
    listener.listen(5)
    smtp_port = listener.getsockname()[1]

    def fake_smtp():
        listener.settimeout(30)
        try:
            while True:
                conn, _ = listener.accept()
                f = conn.makefile("rb")
                conn.sendall(b"220 fake ESMTP\r\n")
                data_mode = False
                buf = []
                while True:
                    line = f.readline()
                    if not line:
                        break
                    if data_mode:
                        if line.strip() == b".":
                            received.append(b"".join(buf).decode(
                                "utf-8", "replace"))
                            data_mode = False
                            conn.sendall(b"250 OK\r\n")
                        else:
                            buf.append(line)
                        continue
                    cmd = line[:4].upper()
                    if cmd in (b"EHLO", b"HELO"):
                        conn.sendall(b"250-fake\r\n250 OK\r\n")
                    elif cmd == b"DATA":
                        data_mode = True
                        buf = []
                        conn.sendall(b"354 go\r\n")
                    elif cmd == b"QUIT":
                        conn.sendall(b"221 bye\r\n")
                        break
                    else:
                        conn.sendall(b"250 OK\r\n")
                conn.close()
        except Exception:
            pass

    threading.Thread(target=fake_smtp, daemon=True).start()
    srv = Server(5083, {"SMTP_HOST": "127.0.0.1",
                        "SMTP_PORT": str(smtp_port), "SMTP_TLS": "0",
                        "SMTP_FROM": "PYQVerse <otp@pyqverse.test>"})
    try:
        status, r = srv.call("POST", "/api/register",
                             {"name": "Welcome User",
                              "email": "welcome@test.in"})
        check("mock SMTP register -> OTP sent, no dev_otp leak",
              status == 200 and r.get("otp_required") is True
              and not r.get("dev_otp"), str(r))
        otp_mail = next((m for m in received
                         if "verification code" in m), "")
        import re as _re
        m = _re.search(r"verification code is: (\d{6})", otp_mail)
        check("OTP email captured by mock SMTP", bool(m), otp_mail[:200])
        status, r = srv.call("POST", "/api/register/verify-otp",
                             {"email": "welcome@test.in", "otp": m.group(1)})
        cap_id, cap_ans = solve_captcha(srv)
        status, r = srv.call("POST", "/api/register/set-password",
                             {"signup_token": r["signup_token"],
                              "password": "secret123",
                              "confirm_password": "secret123",
                              "captcha_id": cap_id,
                              "captcha_answer": cap_ans})
        check("account created + welcome_email_sent true",
              status == 201 and r.get("account_created") is True
              and r.get("welcome_email_sent") is True
              and not r.get("token"), str(r))
        welcome = next((x for x in received
                        if "account is ready" in x), "")
        check("welcome email captured (subject + login email)",
              "Subject: Your PYQVerse account is ready" in welcome
              and "welcome@test.in" in welcome, welcome[:300])
        status, r = srv.call("POST", "/api/login",
                             {"email": "welcome@test.in",
                              "password": "secret123"})
        check("welcome user can log in", status == 200
              and bool(r.get("token")))
    finally:
        srv.stop()
        listener.close()



    # --- Brevo HTTPS API instance (Render free blocks SMTP ports) ---
    print("\n[mock Brevo API] OTP + welcome + reset via HTTPS API")
    from http.server import BaseHTTPRequestHandler, HTTPServer
    brevo_calls = []

    class FakeBrevo(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            brevo_calls.append({
                "path": self.path,
                "api_key": self.headers.get("api-key"),
                "payload": json.loads(body or b"{}")})
            self.send_response(201)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"messageId":"mock-1"}')

        def log_message(self, *a):
            pass

    brevo_srv = HTTPServer(("127.0.0.1", 0), FakeBrevo)
    threading.Thread(target=brevo_srv.serve_forever, daemon=True).start()
    srv = Server(5084, {
        "BREVO_API_KEY": "mock-brevo-key",
        "BREVO_API_URL": f"http://127.0.0.1:{brevo_srv.server_port}/v3/smtp/email",
        "SMTP_FROM": "PYQVerse <akarshdpandey@gmail.com>",
        "APP_BASE_URL": "https://pyqverse.example"})
    try:
        status, r = srv.call("POST", "/api/register",
                             {"name": "Brevo User",
                              "email": "brevo@test.in"})
        check("Brevo register -> OTP sent, no dev_otp leak",
              status == 200 and r.get("otp_required") is True
              and not r.get("dev_otp"), str(r))
        check("Brevo API called with api-key + sender/to/subject",
              len(brevo_calls) == 1
              and brevo_calls[0]["api_key"] == "mock-brevo-key"
              and brevo_calls[0]["payload"]["sender"] ==
                  {"name": "PYQVerse", "email": "akarshdpandey@gmail.com"}
              and brevo_calls[0]["payload"]["to"] ==
                  [{"email": "brevo@test.in"}]
              and brevo_calls[0]["payload"]["subject"] ==
                  "Your PYQVerse verification code"
              and bool(brevo_calls[0]["payload"].get("htmlContent")),
              str(brevo_calls[:1]))
        import re as _re2
        m = _re2.search(r"verification code is: (\d{6})",
                        brevo_calls[0]["payload"]["textContent"])
        check("OTP in Brevo textContent", bool(m))
        status, r = srv.call("POST", "/api/register/verify-otp",
                             {"email": "brevo@test.in", "otp": m.group(1)})
        cap_id, cap_ans = solve_captcha(srv)
        status, r = srv.call("POST", "/api/register/set-password",
                             {"signup_token": r["signup_token"],
                              "password": "secret123",
                              "confirm_password": "secret123",
                              "captcha_id": cap_id,
                              "captcha_answer": cap_ans})
        check("Brevo welcome email sent",
              status == 201 and r.get("welcome_email_sent") is True
              and any(c["payload"]["subject"] ==
                      "Your PYQVerse account is ready"
                      for c in brevo_calls), str(r))
        status, r = srv.call("POST", "/api/forgot-password",
                             {"email": "brevo@test.in"})
        for _ in range(30):
            if any("Reset your PYQVerse password" ==
                   c["payload"]["subject"] for c in brevo_calls):
                break
            time.sleep(0.2)
        reset = next((c for c in brevo_calls
                      if c["payload"]["subject"] ==
                      "Reset your PYQVerse password"), None)
        check("Brevo reset email sent with link",
              status == 200 and reset is not None
              and "https://pyqverse.example/#/reset?token=" in
              reset["payload"]["textContent"], str(brevo_calls))
    finally:
        srv.stop()
        brevo_srv.shutdown()

    # --- Single-screen signup frontend (static checks on app.js) ---
    js = open(os.path.join(ROOT, "static", "app.js")).read()
    reg = js[js.index("function viewRegister()"):js.index("/* OTP screen")]
    order = [reg.index(x) for x in
             ('id="suName"', 'id="suEmail"', 'id="suVerifyBtn"',
              'id="suOtpBox"', 'id="suPass"', 'id="suPass2"',
              'id="suCaptchaAns"', 'id="suBtn"')]
    check("signup single screen: fields upar-se-neeche sahi order me",
          order == sorted(order))
    check("verify button shuru me disabled, sahi email par active logic",
          'id="suVerifyBtn" disabled' in reg
          and "verifyBtn.disabled = !emailOk" in reg)
    check("OTP box shuru me hidden, verify par wahi khulta hai",
          'id="suOtpBox" hidden' in reg and "otpBox.hidden = false" in reg)
    check("verified par badge + email lock",
          "✓ Email verified" in reg and "emailEl.disabled = true" in reg)
    check("password mismatch live message",
          "Passwords do not match" in reg)
    check("account button shuru me disabled, sab-ready par hi active",
          'id="suBtn" disabled' in reg
          and "btn.disabled = !(nameEl.value.trim() && signupToken" in reg)
    check("purani multi-step screens gayab (no Step 1/2/3)",
          "viewSetPassword" not in js and "Step 1" not in js
          and "Step 2" not in js and "Step 3" not in js)
    check("sign up / sign in tabs dono hain",
          "Sign up" in js and "Sign in / Login" in js)
    check("existing account par Sign in + Forgot password options",
          "Account already exists" in reg and 'id="suExistsLogin"' in reg
          and 'id="suExistsForgot"' in reg
          and "Forgot password / Reset password" in reg
          and "खाता पहले से मौजूद है" in js)
    check("paise wala UI gayab (no pricing/rupee/upgrade)",
          "pricing" not in js.lower() and "₹" not in js
          and "upgrade" not in js.lower()
          and "viewPricing" not in js and "planbadge" not in js)

    # --- Language EN/HI (no Hinglish) ---
    check("language toggle EN/Hindi in frontend",
          "pyqverse-lang" in js and "हिंदी" in js and "I18N_HI" in js)
    check("no Hinglish strings in frontend",
          not any(w in js for w in ("Account banao", "Password same nahi",
                                    "Phir bhejo", "Tumhara naam")))
    app_py = open(os.path.join(ROOT, "app.py")).read()
    check("backend bilingual messages + Hindi email subjects",
          "आपका PYQVerse सत्यापन कोड" in app_py
          and "Your PYQVerse account is ready" in app_py
          and "account ban gaya" not in app_py)

    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
