#!/usr/bin/env python3
"""Competitor-unique features: topic flashcards, short notes, diagrams,
previous-year paper mode, topic weightage, study planner.
Run: python3 tests/competitor_features_test.py"""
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
    def __init__(self, port):
        self.port = port
        self.db = tempfile.NamedTemporaryFile(suffix=".db", delete=False).name
        env = dict(os.environ, PORT=str(port), PYQVERSE_DB=self.db,
                   PYQVERSE_SECRET="test-secret", PYQVERSE_DEV_OTP="1")
        env.pop("DATABASE_URL", None)
        env.pop("SMTP_HOST", None)
        env["PYQVERSE_DEV_OTP"] = "1"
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
    srv = Server(5199)
    try:
        _, reg = srv.call("POST", "/api/register",
                          {"email": "comp@test.in", "password": "secret123",
                           "name": "Comp"})
        tok = reg.get("token")
        check("register", bool(tok))

        _, fc = srv.call("GET", "/api/flashcards")
        check("flashcards expanded >300", fc.get("total", 0) > 300,
              str(fc.get("total")))
        check("flashcard decks present", len(fc.get("decks", [])) > 30)
        topic_cards = [c for c in fc["cards"] if c.get("topic")]
        check("topic flashcards present (free cap 60)", len(topic_cards) >= 50
              and fc.get("capped") is True)

        _, notes = srv.call("GET", "/api/notes")
        check("notes >=90", notes.get("total", 0) >= 90, str(notes.get("total")))
        n0 = notes["notes"][0]
        check("note has points/formulas/traps",
              bool(n0.get("points")) and "formulas" in n0 and "traps" in n0)
        _, searched = srv.call("GET", "/api/notes?q=network")
        check("notes search works", searched.get("count", 0) >= 1)

        _, exams = srv.call("GET", "/api/exams")
        gate = next(e for e in exams["exams"] if e["code"] == "GATE-EC")
        _, papers = srv.call("GET", f"/api/papers?exam_id={gate['id']}")
        check("papers listed by year", len(papers.get("papers", [])) >= 3)
        year = papers["papers"][0]["year"]
        code, started = srv.call("POST", "/api/papers/start",
                                 {"exam_id": gate["id"], "year": year}, tok)
        check("paper starts", code == 200 and started.get("count", 0) > 0)
        qs = started.get("questions", [])
        check("paper questions gated (no answer/solution)",
              all("answer" not in q and "solution" not in q for q in qs))
        check("paper questions all same year",
              all(q["year"] == year for q in qs))

        _, w = srv.call("GET", f"/api/weightage?exam_id={gate['id']}")
        check("weightage topics", len(w.get("topics", [])) > 10)
        check("weightage share sums ~100",
              abs(sum(t["share_pct"] for t in w["topics"]) - 100) < 2)

        code, added = srv.call("POST", "/api/planner",
                               {"title": "Networks 20 PYQs",
                                "date": "2026-12-14"}, tok)
        check("planner add", code == 200 and added.get("id"))
        _, lst = srv.call("GET", "/api/planner", token=tok)
        check("planner list", len(lst.get("tasks", [])) == 1)
        tid = lst["tasks"][0]["id"]
        _, tog = srv.call("POST", f"/api/planner/{tid}/toggle", {}, tok)
        check("planner toggle", tog.get("done") is True)
        srv.call("DELETE", f"/api/planner/{tid}", token=tok)
        _, lst2 = srv.call("GET", "/api/planner", token=tok)
        check("planner delete", len(lst2.get("tasks", [])) == 0)

        # diagram attachment: search library for a diagram-bearing question
        found = False
        for exam_code in ("GATE-EC", "JEE-MAIN", "NEET", "GATE-CS"):
            ex = next(e for e in exams["exams"] if e["code"] == exam_code)
            _, lib = srv.call("GET", f"/api/questions?exam={ex['id']}&limit=100")
            for q in lib.get("questions", []):
                if q.get("diagram", {}).get("svg", "").startswith("<svg"):
                    found = True
                    check("diagram has no answer leak",
                          "answer" not in q and "solution" not in q)
                    break
            if found:
                break
        check("diagram attached to some question", found)
    finally:
        srv.stop()
    print(f"\n{len(PASS)}/{len(PASS) + len(FAIL)} passed")
    sys.exit(1 if FAIL else 0)


if __name__ == "__main__":
    main()
