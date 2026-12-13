#!/usr/bin/env python3
"""
PYQVerse mistake-analysis tests: exam -> chapter -> topic breakdown,
weak-topic threshold, notes/flashcards + revision card from own attempts,
improvement tracking, and the opt-in real-user leaderboard.

Boots the real server on a throwaway SQLite DB.
Run: python3 tests/mistake_analysis_test.py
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
    def __init__(self, port):
        self.port = port
        self.db = tempfile.NamedTemporaryFile(suffix=".db", delete=False).name
        env = dict(os.environ, PORT=str(port), PYQVERSE_DB=self.db,
                   PYQVERSE_SECRET="test-secret-mistake-analysis",
                   PYQVERSE_DEV_OTP="1")
        env.pop("DATABASE_URL", None)
        env.pop("SMTP_HOST", None)
        env["PYQVERSE_DEV_OTP"] = "1"
        env.pop("PAYMENTS_ENABLED", None)
        env.pop("GOOGLE_CLIENT_ID", None)
        self.proc = subprocess.Popen(
            [PYTHON, os.path.join(ROOT, "app.py")], env=env,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.base = f"http://127.0.0.1:{port}"
        deadline = time.time() + 30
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
            with urllib.request.urlopen(req, data=data, timeout=10) as resp:
                status, payload = resp.status, json.loads(resp.read() or b"{}")
                return status, self._otp_finish(path, body, payload)
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw or b"{}")
            except json.JSONDecodeError:
                return e.code, {}


def main():
    # The app seeds from seed/parts/*.json (load_seed_items); the merged
    # questions.json has independently shuffled option order, so its
    # answer indexes do not match the served questions.
    items = []
    parts_dir = os.path.join(ROOT, "seed", "parts")
    for name in sorted(os.listdir(parts_dir)):
        if name.endswith(".json"):
            items.extend(json.load(open(os.path.join(parts_dir, name))))
    answers = {(it["exam"], it["question"]): it["answer"] for it in items}
    srv = Server(5093)
    try:
        def register(email):
            _, r = srv.call("POST", "/api/register",
                            {"email": email, "password": "secret123",
                             "name": "Tester"})
            if "token" in r:
                return r["token"]
            # OTP auth: dev mode returns the OTP for testing.
            _, r = srv.call("POST", "/api/login/verify-otp",
                            {"email": email, "otp": r["dev_otp"]})
            return r["token"]

        token_a = register("analysis-a@test.in")
        token_b = register("analysis-b@test.in")
        token_c = register("analysis-c@test.in")

        status, _ = srv.call("GET", "/api/mistakes/analysis")
        check("analysis requires login", status == 401)

        # Pick a GATE-EC topic with >=12 MCQ questions.
        _, r = srv.call("GET", "/api/chapters")
        ec = next(e for e in r["exams"] if e["code"] == "GATE-EC")
        chapters = [c for s in ec["subjects"] for c in s["chapters"]]
        big = max(chapters, key=lambda c: c["questions"])
        _, r = srv.call("GET", f"/api/chapters/{big['id']}/questions",
                        token=token_a)
        mcqs = [q for q in r["questions"] if q["type"] == "MCQ"][:10]
        check("picked a topic with 10 MCQs", len(mcqs) == 10, str(big))

        def attempt(token, q, correct):
            ans = int(answers[(q["exam"], q["question"])])
            chosen = ans if correct else (ans + 1) % 4
            return srv.call("POST", "/api/attempt",
                            {"question_id": q["id"], "chosen": chosen}, token)

        # 10 days ago: 5 wrong. Today: 4 correct + 1 wrong.
        # Accuracy 40% (weak), improvement 0% -> 80% (+80).
        for q in mcqs[:5]:
            attempt(token_a, q, correct=False)
        con = sqlite3.connect(srv.db)
        old = (datetime.now(timezone.utc) - timedelta(days=10)).strftime(
            "%Y-%m-%d %H:%M:%S")
        con.execute("UPDATE attempts SET ts=?", (old,))
        con.commit()
        con.close()
        for q in mcqs[5:9]:
            attempt(token_a, q, correct=True)
        attempt(token_a, mcqs[9], correct=False)

        # A second topic with only 2 wrong attempts: must NOT be weak.
        other = next(c for c in chapters
                     if c["id"] != big["id"] and c["questions"] >= 2)
        _, r = srv.call("GET", f"/api/chapters/{other['id']}/questions",
                        token=token_a)
        for q in [q for q in r["questions"] if q["type"] == "MCQ"][:2]:
            attempt(token_a, q, correct=False)

        # ---- analysis ----
        status, an = srv.call("GET", "/api/mistakes/analysis", token=token_a)
        check("analysis totals from real attempts",
              status == 200 and an["totals"]["attempted"] == 12
              and an["totals"]["correct"] == 4
              and an["totals"]["wrong"] == 8, str(an.get("totals")))
        weak_ids = [w["topic_id"] for w in an["weak_topics"]]
        check("weak topic ranked (40% after 10 attempts)",
              big["id"] in weak_ids
              and an["weak_topics"][0]["accuracy"] == 40.0,
              str(an["weak_topics"]))
        check("2 galti par topic weak nahi banta",
              other["id"] not in weak_ids)
        w = next(x for x in an["weak_topics"] if x["topic_id"] == big["id"])
        check("weak row has attempted/correct/wrong",
              w["attempted"] == 10 and w["correct"] == 4 and w["wrong"] == 6)
        imp = w["improvement"]
        check("improvement tracking 0% -> 80% (+80)",
              imp and imp["before_accuracy"] == 0.0
              and imp["now_accuracy"] == 80.0
              and imp["change_pp"] == 80.0, str(imp))
        check("weekly trend buckets present",
              imp and len(imp["weekly"]) == 8
              and sum(x["attempts"] for x in imp["weekly"]) == 10)
        exam_node = next(e for e in an["exams"] if e["exam"] == "GATE-EC")
        topic_node = next(tp for ch in exam_node["chapters"]
                          for tp in ch["topics"]
                          if tp["topic_id"] == big["id"])
        check("exam -> chapter -> topic breakdown nested",
              topic_node["accuracy"] == 40.0 and topic_node["is_weak"])

        # ---- weak topic detail ----
        status, d = srv.call("GET", f"/api/mistakes/topic/{big['id']}",
                             token=token_a)
        check("topic detail stats + improvement",
              status == 200 and d["stats"]["accuracy"] == 40.0
              and d["stats"]["improvement"]["change_pp"] == 80.0)
        check("topic detail has notes or flashcards",
              bool(d["notes"]) or bool(d["flashcards"]),
              f"notes={len(d['notes'])} cards={len(d['flashcards'])}")
        check("practice questions gated (no answer/solution)",
              d["practice_questions"]
              and all("answer" not in q and "solution" not in q
                      for q in d["practice_questions"]))
        check("practice questions are this topic only",
              all(q["topic_id"] == big["id"]
                  for q in d["practice_questions"]))
        attempted_ids = {q["id"] for q in mcqs}
        check("revision card only from own attempted questions",
              d["revision_card"]["points"]
              and all(p["question_id"] in attempted_ids
                      for p in d["revision_card"]["points"]))
        status, _ = srv.call("GET", "/api/mistakes/topic/999999",
                             token=token_a)
        check("unknown topic 404", status == 404)

        # ---- leaderboard: opt-in, real users only ----
        status, lb = srv.call("GET", "/api/leaderboard")
        check("leaderboard empty before anyone joins (no fake names)",
              status == 200 and lb["entries"] == []
              and lb["total_joined"] == 0, str(lb))
        status, _ = srv.call("POST", "/api/leaderboard/join",
                             {"display_name": "a@test.in"}, token_a)
        check("email as display name rejected", status == 400)
        status, r = srv.call("POST", "/api/leaderboard/join",
                             {"display_name": "AspirantA"}, token_a)
        check("join leaderboard with display name",
              status == 200 and r["leaderboard_opt_in"] is True)
        status, _ = srv.call("POST", "/api/leaderboard/join",
                             {"display_name": "aspiranta"}, token_b)
        check("duplicate display name rejected", status == 409)
        srv.call("POST", "/api/leaderboard/join",
                 {"display_name": "AspirantB"}, token_b)
        # B attempts 3 questions, all correct: 30 points.
        _, r = srv.call("GET", f"/api/chapters/{big['id']}/questions",
                        token=token_b)
        for q in [q for q in r["questions"] if q["type"] == "MCQ"][:3]:
            attempt(token_b, q, correct=True)
        status, lb = srv.call("GET", "/api/leaderboard", token=token_a)
        # A: 4 correct + 8 wrong first attempts = 40 + 16 = 56 points.
        check("overall points from first attempts only",
              lb["me"] and lb["me"]["points"] == 56
              and lb["me"]["rank"] == 1, str(lb.get("me")))
        check("leaderboard shows display names, never emails",
              all("@" not in e["display_name"] and "email" not in e
                  for e in lb["entries"])
              and lb["total_joined"] == 2)
        # Re-attempting a known question cannot farm points.
        attempt(token_a, mcqs[5], correct=True)
        _, lb2 = srv.call("GET", "/api/leaderboard", token=token_a)
        check("re-attempt does not farm points",
              lb2["me"]["points"] == 56, str(lb2.get("me")))

        # Daily board: fresh user C joins, does today's challenge.
        srv.call("POST", "/api/leaderboard/join",
                 {"display_name": "AspirantC"}, token_c)
        _, daily = srv.call("GET", "/api/daily", token=token_c)
        cqs = [q for q in daily["challenge"]["questions"]
               if q["type"] == "MCQ"][:3]
        attempt(token_c, cqs[0], correct=True)
        attempt(token_c, cqs[1], correct=True)
        attempt(token_c, cqs[2], correct=False)
        status, lb = srv.call("GET", "/api/leaderboard?period=daily",
                              token=token_c)
        check("daily leaderboard from today's challenge (10+10+2)",
              lb["me"] and lb["me"]["points"] == 22, str(lb.get("me")))
        status, _ = srv.call("GET", "/api/leaderboard?period=weekly")
        check("bad period rejected", status == 400)

        # Leaving removes the user from the board.
        srv.call("POST", "/api/leaderboard/join", {"opt_in": False}, token_b)
        _, lb = srv.call("GET", "/api/leaderboard")
        check("leave leaderboard removes entry",
              all(e["display_name"] != "AspirantB" for e in lb["entries"])
              and lb["total_joined"] == 2, str(lb["entries"]))

        # /api/me carries leaderboard state for the UI.
        _, me = srv.call("GET", "/api/me", token=token_a)
        check("me exposes display name + opt-in",
              me["user"]["display_name"] == "AspirantA"
              and me["user"]["leaderboard_opt_in"] is True)
    finally:
        srv.stop()
    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("FAILED:", ", ".join(FAIL))
        sys.exit(1)


if __name__ == "__main__":
    main()
