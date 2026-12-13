#!/usr/bin/env python3
"""Security regression tests for SECURITY-AUDIT.md fixes (13 Dec 2026).
Run: python3 tests/security_test.py"""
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


class Server:
    def __init__(self, port, extra_env=None):
        self.port = port
        self.db = tempfile.NamedTemporaryFile(suffix=".db", delete=False).name
        env = dict(os.environ, PORT=str(port), PYQVERSE_DB=self.db,
                   PYQVERSE_SECRET="security-test-secret-0123456789abcdef")
        for k in ("DATABASE_URL", "SMTP_HOST", "APP_BASE_URL", "RENDER"):
            env.pop(k, None)
        env["PYQVERSE_DEV_OTP"] = "1"
        env["PAYMENTS_ENABLED"] = "1"  # exercise paid-plan gating
        if extra_env:
            env.update(extra_env)
        self.proc = subprocess.Popen(
            [PYTHON, os.path.join(ROOT, "app.py")], env=env,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.base = f"http://127.0.0.1:{port}"
        deadline = time.time() + 90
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

    def call(self, method, path, body=None, token=None, headers=None):
        req = urllib.request.Request(self.base + path, method=method)
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            req.add_header("Content-Type", "application/json")
        if token:
            req.add_header("Authorization", "Bearer " + token)
        for k, v in (headers or {}).items():
            req.add_header(k, v)
        try:
            with urllib.request.urlopen(req, data=data, timeout=30) as r:
                return r.status, json.loads(r.read() or b"{}"), r.headers
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}"), e.headers

    def signup(self, email, password="Str0ng!pass9", name="Sec User"):
        _, r, _ = self.call("POST", "/api/register",
                            {"name": name, "email": email})
        _, v, _ = self.call("POST", "/api/register/verify-otp",
                            {"email": email, "otp": r["dev_otp"]})
        _, cap, _ = self.call("GET", "/api/register/captcha")
        q = cap["question"].replace("×", "*").replace("=", "").replace("?", "")
        ans = str(eval(q.strip()))
        self.call("POST", "/api/register/set-password",
                  {"signup_token": v["signup_token"], "password": password,
                   "confirm_password": password,
                   "captcha_id": cap["captcha_id"], "captcha_answer": ans})
        _, done, _ = self.call("POST", "/api/login",
                               {"email": email, "password": password})
        return done["token"]


def main():
    srv = Server(5211)
    try:
        # H1: XFF rotation cannot bypass login rate limit. ProxyFix
        # x_for=1 takes the last entry (the one the trusted proxy
        # appended); rotating the first (attacker) entry changes nothing.
        codes = []
        for i in range(12):
            code, _, _ = srv.call(
                "POST", "/api/login",
                {"email": "victim@test.in", "password": "wrong-pass"},
                headers={"X-Forwarded-For": f"10.0.0.{i}, 203.0.113.7"})
            codes.append(code)
        check("H1 XFF rotation still rate-limited", 429 in codes, str(codes))

        # H2: forgot without APP_BASE_URL (and no DEV_UNLOCK) -> 503,
        # same for existing/non-existing, no host-poisoned link.
        tok = srv.signup("sec@test.in")
        c1, r1, _ = srv.call("POST", "/api/forgot-password",
                             {"email": "sec@test.in"},
                             headers={"Host": "evil.example"})
        c2, r2, _ = srv.call("POST", "/api/forgot-password",
                             {"email": "nobody@test.in"},
                             headers={"Host": "evil.example"})
        check("H2 forgot 503 without APP_BASE_URL, no enumeration",
              c1 == 503 and c2 == 503 and "dev_reset_link" not in r1)

        # M11 headers
        _, _, h = srv.call("GET", "/api/me", token=tok)
        check("M11 API no-store", h.get("Cache-Control") == "no-store")
        check("M11 Permissions-Policy", bool(h.get("Permissions-Policy")))
        csp = h.get("Content-Security-Policy") or ""
        check("M11 CSP base-uri/form-action/object-src",
              "base-uri 'self'" in csp and "object-src 'none'" in csp
              and "accounts.google.com" not in csp, csp)

        # Founder decision: duplicate register clearly says the
        # account already exists (UI: Sign in / Forgot password);
        # still no OTP is issued for an existing account.
        code, r, _ = srv.call("POST", "/api/register",
                              {"name": "Sec", "email": "sec@test.in"})
        check("duplicate register -> account exists, no OTP issued",
              code == 409 and r.get("account_exists") is True
              and r.get("error") == "Account already exists"
              and not r.get("dev_otp") and not r.get("otp_required"))

        # M1/L3 weak password + strict email
        _, r, _ = srv.call("POST", "/api/register",
                           {"name": "Weak", "email": "weak@test.in"})
        _, v, _ = srv.call("POST", "/api/register/verify-otp",
                           {"email": "weak@test.in", "otp": r["dev_otp"]})
        _, cap, _ = srv.call("GET", "/api/register/captcha")
        q = cap["question"].replace("×", "*").replace("=", "").replace("?", "")
        code, _, _ = srv.call("POST", "/api/register/set-password",
                              {"signup_token": v["signup_token"],
                               "password": "123456789",
                               "confirm_password": "123456789",
                               "captcha_id": cap["captcha_id"],
                               "captcha_answer": str(eval(q.strip()))})
        check("M1 weak password 123456789 rejected", code == 400)
        code, _, _ = srv.call("POST", "/api/register",
                              {"name": "X", "email": "<script>@x.com"})
        check("L3 junk email rejected", code == 400)

        # M6 guest attempt only demo
        _, ov, _ = srv.call("GET", "/api/overview")
        demo_id = ov["demo_question"]["id"]
        _, qs, _ = srv.call("GET", "/api/questions?limit=5")
        other = next(q["id"] for q in qs["questions"] if q["id"] != demo_id)
        code, r, _ = srv.call("POST", "/api/guest/attempt",
                              {"question_id": other, "chosen": 0})
        check("M6 guest non-demo reveal blocked",
              code == 401 and "question" not in r)
        code, r, _ = srv.call("POST", "/api/guest/attempt",
                              {"question_id": demo_id, "chosen": 0})
        check("M6 guest demo still works", code == 200 and "solution" in r["question"])

        # M7 flashcards/notes filter harvest capped to preview set
        seen = set()
        for exam in ("GATE-EC", "GATE-CS", "JEE", "NEET", "SSC", "UPSC"):
            _, fc, _ = srv.call("GET", f"/api/flashcards?exam={exam}", token=tok)
            seen.update(c["id"] for c in fc["cards"])
        check("M7 flashcard harvest <= free cap 60", len(seen) <= 60, str(len(seen)))
        seen_n = set()
        for exam in ("GATE-EC", "GATE-CS", "JEE", "NEET"):
            _, nt, _ = srv.call("GET", f"/api/notes?exam={exam}", token=tok)
            seen_n.update(n["title"] for n in nt["notes"])
        check("notes free for all subjects (founder decision)", len(seen_n) > 15, str(len(seen_n)))

        # M8 mistakes analysis basic for free
        code, an, _ = srv.call("GET", "/api/mistakes/analysis", token=tok)
        check("M8 mistakes analysis basic on free",
              an.get("analysis_level") == "basic" and an["weak_topics"] == [])

        # M9 mock submit unattempted -> no solutions
        _, exams, _ = srv.call("GET", "/api/exams")
        ec = next(e for e in exams["exams"] if e["code"] == "GATE-EC")
        _, mock, _ = srv.call("POST", "/api/mock",
                              {"exam_id": ec["id"], "count": 5}, token=tok)
        items = [{"question_id": mock["questions"][0]["id"], "chosen": 0}]
        code, r, _ = srv.call("POST", "/api/mock/submit",
                              {"items": items,
                               "session_id": mock["session_id"]}, token=tok)
        revealed = [i for i in r["review"] if "solution" in i["question"]]
        check("M9 only attempted question solution revealed",
              code == 200 and len(revealed) == 1, str(len(revealed)))

        # M4 logout revokes token; change-password works
        code, _, _ = srv.call("POST", "/api/logout", {}, token=tok)
        code2, _, _ = srv.call("GET", "/api/me", token=tok)
        check("M4 logout revokes session", code == 200 and code2 == 401)
        _, done, _ = srv.call("POST", "/api/login",
                              {"email": "sec@test.in",
                               "password": "Str0ng!pass9"})
        tok = done["token"]
        code, r, _ = srv.call("POST", "/api/change-password",
                              {"current_password": "Str0ng!pass9",
                               "new_password": "NewStr0ng!pass9"}, token=tok)
        check("M4 change-password returns fresh token",
              code == 200 and bool(r.get("token")) and r["token"] != tok)
        code, _, _ = srv.call("GET", "/api/me", token=tok)
        check("M4 old token dead after change-password", code == 401)

        # L18 soft-404 for file-like paths
        code, _, _ = srv.call("GET", "/preview.html")
        check("L18 preview.html 404", code == 404)
        code, _, _ = srv.call("GET", "/seed/questions.json")
        check("L12 seed not served", code == 404)
    finally:
        srv.stop()

    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("FAILED:", FAIL)
        sys.exit(1)


if __name__ == "__main__":
    main()
