#!/usr/bin/env python3
"""PYQVerse free-services integration tests (Resend / Sentry / PostHog /
UptimeRobot health endpoint). See FREE-SERVICES-SETUP.md.

Boots the real server twice:
  A) no keys at all - app must run exactly as before (no PostHog
     snippet, no PostHog CSP hosts, dev-OTP signup still works,
     /health answers ok).
  B) RESEND_API_KEY pointed at a local mock + POSTHOG_KEY + SENTRY_DSN
     - OTP/welcome/reset emails go through the Resend API shape with
     EMAIL_FROM sender and branded HTML, index.html carries the
     PostHog snippet, CSP allows the PostHog hosts, /health ok.
Plus a unit check that Sentry's before_send scrubs personal data.

Run:  python3 tests/free_services_test.py   (exit 0 = all passed)
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VENV_PY = os.path.join(ROOT, ".venv", "bin", "python")
PYTHON = VENV_PY if os.path.exists(VENV_PY) else sys.executable
PASS, FAIL = [], []


def check(name, cond, extra=""):
    (PASS if cond else FAIL).append(name)
    print(("  ok  " if cond else " FAIL ") + name +
          (f"  [{extra}]" if extra and not cond else ""))


class MockResend:
    """Captures Resend API calls instead of sending real email."""

    def __init__(self, port):
        self.emails = []
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(
                    int(self.headers.get("Content-Length", 0)))
                outer.emails.append({
                    "path": self.path,
                    "auth": self.headers.get("Authorization", ""),
                    "payload": json.loads(body or b"{}"),
                })
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"id":"mock-email-id"}')

            def log_message(self, *args):
                pass

        self.server = HTTPServer(("127.0.0.1", port), Handler)
        threading.Thread(target=self.server.serve_forever,
                         daemon=True).start()
        self.url = f"http://127.0.0.1:{port}/emails"

    def wait_for(self, subject_part, timeout=6):
        deadline = time.time() + timeout
        while time.time() < deadline:
            for e in self.emails:
                if subject_part.lower() in \
                        e["payload"].get("subject", "").lower():
                    return e
            time.sleep(0.2)
        return None


class Server:
    def __init__(self, port, extra_env=None):
        self.port = port
        self.db = tempfile.NamedTemporaryFile(suffix=".db",
                                              delete=False).name
        env = dict(os.environ, PORT=str(port), PYQVERSE_DB=self.db,
                   PYQVERSE_SECRET="test-secret-" + "x" * 40,
                   APP_BASE_URL="https://pyqverse.dpdns.org")
        for key in ("DATABASE_URL", "SMTP_HOST", "BREVO_API_KEY",
                    "RESEND_API_KEY", "RESEND_API_URL", "EMAIL_FROM",
                    "POSTHOG_KEY", "POSTHOG_HOST", "SENTRY_DSN",
                    "UPI_ID", "ADMIN_EMAIL"):
            env.pop(key, None)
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
                self.call("GET", "/health")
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

    def raw(self, path):
        with urllib.request.urlopen(self.base + path, timeout=15) as resp:
            return resp.status, dict(resp.headers), \
                resp.read().decode("utf-8", "replace")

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


def finish_signup(srv, email, otp):
    _, v = srv.call("POST", "/api/register/verify-otp",
                    {"email": email, "otp": otp})
    _, cap = srv.call("GET", "/api/register/captcha")
    ans = str(eval(cap["question"].replace("=", "").replace("?", "")
                   .strip()))
    status, r = srv.call("POST", "/api/register/set-password", {
        "signup_token": v["signup_token"], "password": "StudyHard2026!",
        "confirm_password": "StudyHard2026!",
        "captcha_id": cap["captcha_id"], "captcha_answer": ans})
    return status, r


def main():
    print("\n[instance A] no free-service keys")
    srv = Server(5121)
    try:
        status, headers, body = srv.raw("/health")
        health = json.loads(body)
        check("health: 200 ok + db ok without keys",
              status == 200 and health == {"status": "ok", "db": "ok"},
              f"{status} {body[:120]}")
        check("health: no-store cache header",
              headers.get("Cache-Control") == "no-store")
        status, headers, html = srv.raw("/")
        check("index: no PostHog snippet without key",
              status == 200 and "posthog" not in html.lower())
        check("CSP: no PostHog hosts without key",
              "posthog" not in headers.get("Content-Security-Policy", ""))
        # Signup still works via dev OTP (no email service configured).
        status, r = srv.call("POST", "/api/register",
                             {"email": "nokey@test.in", "name": "No Key"})
        check("signup: dev OTP returned when email unconfigured",
              status in (200, 201) and bool(r.get("dev_otp")),
              f"{status} {r}")
        status, r = finish_signup(srv, "nokey@test.in", r["dev_otp"])
        check("signup: account created without email service",
              status in (200, 201), f"{status} {r}")
        check("signup: welcome_email_sent honestly False",
              r.get("welcome_email_sent") is False, str(r)[:160])
        status, r = srv.call("POST", "/api/forgot-password",
                             {"email": "nokey@test.in"})
        check("forgot-password: generic ok, no crash, no fake detail",
              status == 200 and r.get("ok") is True, f"{status} {r}")
    finally:
        srv.stop()

    print("\n[instance B] Resend mock + PostHog key + Sentry DSN")
    mock = MockResend(5123)
    srv = Server(5122, {
        "RESEND_API_KEY": "re_test_key_123",
        "RESEND_API_URL": mock.url,
        "EMAIL_FROM": "hello@pyqverse.dpdns.org",
        "POSTHOG_KEY": "phc_testkey123456",
        "SENTRY_DSN": "https://abc123publickey@127.0.0.1:9/1",
    })
    try:
        status, headers, body = srv.raw("/health")
        check("health: 200 ok with keys set (Sentry init no crash)",
              status == 200 and json.loads(body)["status"] == "ok")
        status, headers, html = srv.raw("/")
        check("index: PostHog snippet + key + host injected",
              "posthog.init('phc_testkey123456'" in html
              and "https://us.i.posthog.com" in html)
        check("index: session recording + autocapture off in snippet",
              "disable_session_recording:true" in html
              and "autocapture:false" in html)
        csp = headers.get("Content-Security-Policy", "")
        check("CSP: PostHog script + connect hosts allowed",
              "https://us-assets.i.posthog.com" in csp
              and "https://us.i.posthog.com" in csp, csp[:200])

        # Signup OTP must arrive through the Resend API shape.
        status, r = srv.call("POST", "/api/register",
                             {"email": "resend@test.in", "name": "Re Send"})
        check("signup: no dev OTP leaked when Resend configured",
              status in (200, 201) and not r.get("dev_otp"),
              f"{status} {r}")
        otp_mail = mock.wait_for("verification code")
        check("resend: OTP email captured", otp_mail is not None)
        if otp_mail:
            p = otp_mail["payload"]
            check("resend: Bearer auth + EMAIL_FROM sender + recipient",
                  otp_mail["auth"] == "Bearer re_test_key_123"
                  and p["from"] == "PYQVerse <hello@pyqverse.dpdns.org>"
                  and p["to"] == ["resend@test.in"], str(p)[:200])
            m = re.search(r"\b(\d{6})\b", p.get("text", ""))
            check("resend: OTP present in email text", bool(m))
            status, r = finish_signup(srv, "resend@test.in", m.group(1))
            check("signup: account created with emailed OTP",
                  status in (200, 201), f"{status} {r}")
            check("signup: welcome_email_sent True via Resend",
                  r.get("welcome_email_sent") is True, str(r)[:160])
        welcome = mock.wait_for("account is ready")
        check("resend: welcome email captured, branded HTML",
              welcome is not None
              and "#0b7a5c" in welcome["payload"].get("html", "")
              and "PYQVerse" in welcome["payload"].get("html", ""))

        status, r = srv.call("POST", "/api/forgot-password",
                             {"email": "resend@test.in"})
        check("forgot-password: generic ok", status == 200
              and r.get("ok") is True)
        reset = mock.wait_for("Reset your PYQVerse password")
        check("resend: reset email captured", reset is not None)
        if reset:
            p = reset["payload"]
            check("reset email: link + 1-hour expiry + branding",
                  "https://pyqverse.dpdns.org/#/reset?token="
                  in p.get("text", "")
                  and "1 hour" in p.get("text", "")
                  and "#0b7a5c" in p.get("html", ""), str(p)[:240])
    finally:
        srv.stop()
        mock.server.shutdown()

    print("\n[sentry scrub unit check]")
    code = (
        "import json, app\n"
        "event = {'request': {'data': {'password': 'hunter2'},"
        " 'headers': {'Authorization': 'Bearer x'},"
        " 'cookies': 'session=1', 'query_string': 'token=abc'},"
        " 'user': {'email': 'a@b.in'},"
        " 'extra': {'otp': '123456', 'nested': {'email': 'a@b.in',"
        " 'exam': 'GATE-EC'}}}\n"
        "out = app._sentry_before_send(event, {})\n"
        "print(json.dumps({'enabled': app.SENTRY_ENABLED,"
        " 'event': out}))\n")
    env = dict(os.environ, PYQVERSE_DB=tempfile.NamedTemporaryFile(
        suffix=".db", delete=False).name,
        PYQVERSE_SECRET="test-secret-" + "x" * 40,
        SENTRY_DSN="https://abc123publickey@127.0.0.1:9/1")
    env.pop("DATABASE_URL", None)
    out = subprocess.run([PYTHON, "-c", code], cwd=ROOT, env=env,
                         capture_output=True, text=True, timeout=60)
    result = json.loads(out.stdout.strip().splitlines()[-1]) \
        if out.returncode == 0 else {}
    blob = json.dumps(result.get("event", {}))
    check("sentry: enabled when DSN set", result.get("enabled") is True,
          out.stderr[-300:])
    check("sentry: password/token/otp/email scrubbed, exam kept",
          "hunter2" not in blob and "123456" not in blob
          and "a@b.in" not in blob and "Bearer x" not in blob
          and "GATE-EC" in blob, blob[:240])

    env.pop("SENTRY_DSN", None)
    out = subprocess.run(
        [PYTHON, "-c", "import app; print(app.SENTRY_ENABLED)"],
        cwd=ROOT, env=env, capture_output=True, text=True, timeout=60)
    check("sentry: disabled without DSN",
          out.stdout.strip().splitlines()[-1] == "False",
          out.stderr[-300:])

    print(f"\n{len(PASS)}/{len(PASS) + len(FAIL)} passed")
    if FAIL:
        print("FAILED:", ", ".join(FAIL))
        sys.exit(1)


if __name__ == "__main__":
    main()
