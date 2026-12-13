#!/usr/bin/env python3
"""QA regression tests (2026-12-13 audit fixes): session-bound test submit,
guest/attempt choice validation, pagination + LIKE escape, rate limiting,
free paper cap, auth hardening, reseed top-up, IST dates.
Run: python3 tests/qa_regression_test.py"""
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
    def __init__(self, port, db=None, secret="qa-test-secret"):
        self.port = port
        self.db = db or tempfile.NamedTemporaryFile(suffix=".db", delete=False).name
        env = dict(os.environ, PORT=str(port), PYQVERSE_DB=self.db,
                   PYQVERSE_SECRET=secret)
        env.pop("DATABASE_URL", None)
        env.pop("SMTP_HOST", None)
        env["PYQVERSE_DEV_OTP"] = "1"
        env["PAYMENTS_ENABLED"] = "1"  # these suites exercise paid-plan caps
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

    def stop(self, keep_db=False):
        self.proc.terminate()
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        if not keep_db:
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
            with urllib.request.urlopen(req, data=data, timeout=30) as r:
                status, payload = r.status, json.loads(r.read() or b"{}")
                return status, self._otp_finish(path, body, payload)
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"{}")


def main():
    srv = Server(5198)
    try:
        # --- auth hardening ---
        code, _ = srv.call("POST", "/api/register",
                           {"email": "x@", "name": "QA"})
        check("invalid email rejected", code == 400, str(code))
        code, _ = srv.call("POST", "/api/register",
                           {"email": "weak@test.in", "name": ""})
        check("empty name rejected", code == 400, str(code))
        code, _ = srv.call("POST", "/api/register",
                           {"email": 123, "name": "QA"})
        check("non-string email is 400 not 500", code == 400, str(code))
        _, reg = srv.call("POST", "/api/register",
                          {"email": "qa@test.in", "password": "secret123", "name": "QA User"})
        tok = reg["token"]

        # --- pagination + LIKE escape ---
        code, r = srv.call("GET", "/api/questions")
        check("questions paginated by default",
              code == 200 and r["returned"] == 50 and r["count"] > 10000
              and r["has_more"], str({k: r.get(k) for k in ("count", "returned")}))
        code, r = srv.call("GET", "/api/questions?q=%25")
        check("LIKE % is literal, not wildcard", r["count"] < 1000, str(r["count"]))

        # --- guest attempt validation ---
        _, ov = srv.call("GET", "/api/overview")
        demo = ov["demo_question"]
        for bad in (99, -1, 1.9, True, {"x": 1}):
            code, r = srv.call("POST", "/api/guest/attempt",
                               {"question_id": demo["id"], "chosen": bad})
            check(f"guest junk choice {bad!r} blocked, no reveal",
                  code == 400 and "question" not in r, str(code))
        code, r = srv.call("POST", "/api/guest/attempt",
                           {"question_id": demo["id"], "chosen": 0})
        check("guest real attempt reveals", code == 200 and "solution" in r["question"])

        # --- mock submit session binding ---
        _, exams = srv.call("GET", "/api/exams")
        ec = next(e for e in exams["exams"] if e["code"] == "GATE-EC")
        code, r = srv.call("POST", "/api/mock/submit",
                           {"items": [{"question_id": demo["id"], "chosen": 0}]}, tok)
        check("submit without session blocked (no harvest)",
              code == 400 and "review" not in r, str(code))
        code, mock = srv.call("POST", "/api/mock",
                              {"exam_id": ec["id"], "count": 5}, tok)
        items = [{"question_id": q["id"], "chosen": 0} for q in mock["questions"]]
        items.append({"question_id": demo["id"], "chosen": 0})  # not in session
        code, r = srv.call("POST", "/api/mock/submit",
                           {"items": items, "session_id": mock["session_id"]}, tok)
        check("submit bound to served questions only",
              code == 200 and r["total"] == 5, str(r.get("total")))
        code, r = srv.call("POST", "/api/mock/submit",
                           {"items": items, "session_id": mock["session_id"]}, tok)
        check("double submit blocked", code == 409, str(code))

        # --- free paper cap (fresh user: mock quota untouched) ---
        _, reg2 = srv.call("POST", "/api/register",
                           {"email": "qa2@test.in", "password": "secret123", "name": "QA Two"})
        tok2 = reg2["token"]
        _, papers = srv.call("GET", f"/api/papers?exam_id={ec['id']}")
        big = max(papers["papers"], key=lambda p: p["n"])
        code, r = srv.call("POST", "/api/papers/start",
                           {"exam_id": ec["id"], "year": big["year"]}, tok2)
        check("free paper capped at 15 with honest flag",
              code == 200 and r["count"] == 15 and r["truncated"]
              and r["full_total"] == big["n"], str({k: r.get(k) for k in
              ("count", "full_total", "truncated")}))

        # --- mock subject mismatch does not eat quota ---
        _, reg3 = srv.call("POST", "/api/register",
                           {"email": "qa3@test.in", "password": "secret123", "name": "QA Three"})
        tok3 = reg3["token"]
        other = next(e for e in exams["exams"] if e["code"] == "NEET")
        code, _ = srv.call("POST", "/api/mock",
                           {"exam_id": ec["id"],
                            "subject_id": other["subjects"][0]["id"]}, tok3)
        check("subject of another exam rejected", code == 400, str(code))
        code, _ = srv.call("POST", "/api/mock", {"exam_id": ec["id"], "count": 5}, tok3)
        check("quota intact after mismatch", code == 200, str(code))

        # --- planner / weightage / flashcard minors ---
        code, _ = srv.call("POST", "/api/planner",
                           {"title": "x", "date": "2026-99-99"}, tok)
        check("invalid planner date rejected", code == 400, str(code))
        code, _ = srv.call("DELETE", "/api/planner/999999", token=tok)
        check("planner delete unknown is 404", code == 404, str(code))
        code, r = srv.call("GET", "/api/weightage?exam_id=999999")
        check("weightage unknown exam total 0", r.get("total") == 0, str(r.get("total")))

        # --- rate limiting on login ---
        codes = [srv.call("POST", "/api/login",
                          {"email": "qa@test.in", "password": "wrong-pass"})[0]
                 for _ in range(12)]
        check("login brute force rate-limited", 429 in codes, str(codes))

        # --- auth config honest ---
        _, cfg = srv.call("GET", "/api/auth/config")
        check("email_enabled reflects SMTP config",
              cfg["email_enabled"] is False)
    finally:
        db_path = srv.db
        srv.stop(keep_db=True)

    # --- reseed top-up: delete 100 questions, restart, they come back ---
    conn = sqlite3.connect(db_path)
    before = conn.execute("SELECT COUNT(*) FROM questions").fetchone()[0]
    conn.execute("DELETE FROM questions WHERE id IN "
                 "(SELECT id FROM questions ORDER BY id LIMIT 100)")
    conn.commit(); conn.close()
    srv2 = Server(5197, db=db_path)
    try:
        _, ov = srv2.call("GET", "/api/overview")
        check("reseed tops up missing questions on restart",
              ov["total_questions"] == before,
              f"{ov['total_questions']} vs {before}")
    finally:
        srv2.stop()

    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
