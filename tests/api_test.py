#!/usr/bin/env python3
"""
PYQVerse API test-suite.

Boots the real server (subprocess) on a test port with a throwaway SQLite DB
and exercises the whole product surface over HTTP:
  register/login, catalogue counts vs the seed bank, the study -> revision
  flow (5 questions, difficulty mix, SM-2-lite card scheduling), bookmarks,
  mistakes, stats math, mock generation, and the Free-plan gates - including
  that Pro unlock (dev flag instance) removes them.

Run:  python3 tests/api_test.py
Exit code 0 = all passed.
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VENV_PY = os.path.join(ROOT, ".venv", "bin", "python")
PYTHON = VENV_PY if os.path.exists(VENV_PY) else sys.executable

PASS = []
FAIL = []


def check(name, cond, extra=""):
    (PASS if cond else FAIL).append(name)
    print(("  ok  " if cond else " FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))


def seed_items():
    # Mirror app.load_seed_items: parts are the source of truth,
    # merged questions.json only as fallback.
    items = []
    parts = os.path.join(ROOT, "seed", "parts")
    if os.path.isdir(parts):
        for name in sorted(os.listdir(parts)):
            if name.endswith(".json"):
                items.extend(json.load(open(os.path.join(parts, name))))
    if items:
        return items
    merged = os.path.join(ROOT, "seed", "questions.json")
    return json.load(open(merged)) if os.path.exists(merged) else []


class Server:
    def __init__(self, port, extra_env=None):
        self.port = port
        self.db = tempfile.NamedTemporaryFile(suffix=".db", delete=False).name
        env = dict(os.environ, PORT=str(port), PYQVERSE_DB=self.db,
                   PYQVERSE_SECRET="test-secret", PYQVERSE_DEV_OTP="1",
                   PAYMENTS_ENABLED="1")
        env.pop("SMTP_HOST", None)
        env.pop("DATABASE_URL", None)
        if extra_env:
            env.update(extra_env)
        self.proc = subprocess.Popen(
            [PYTHON, os.path.join(ROOT, "app.py")],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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


def seed_answer(q, items):
    """Correct answer from the seed bank. API payloads must NOT carry it
    before an attempt (solution gating), so tests look it up here."""
    for it in items:
        if it["exam"] == q["exam"] and it["question"] == q["question"]:
            return it["answer"]
    raise AssertionError("question not in seed: " + q["question"][:60])


def wrong_choice(q, answer):
    if q["type"] == "MCQ":
        return (answer + 1) % len(q["options"])
    return answer + 7.5


def main():
    items = seed_items()
    expected_total = len(items)
    expected_per_exam = {}
    for it in items:
        expected_per_exam[it["exam"]] = expected_per_exam.get(it["exam"], 0) + 1
    print(f"Seed bank: {expected_total} questions across {sorted(expected_per_exam)}")

    # ------------------------------------------------------------------
    print("\n[instance A] free plan, payments locked")
    srv = Server(5099)
    try:
        status, exams = srv.call("GET", "/api/exams")
        check("GET /api/exams 200", status == 200)
        got = {e["code"]: e["questions"] for e in exams["exams"]}
        check("exam question counts match seed", got == expected_per_exam, f"{got} vs {expected_per_exam}")
        nested = sum(t["questions"] for e in exams["exams"] for s in e["subjects"] for t in s["topics"])
        check("topic counts sum to seed total", nested == expected_total)

        status, r = srv.call("POST", "/api/register",
                             {"email": "aspirant@test.in", "password": "secret123", "name": "Aspirant"})
        check("register OTP step, token after verify+password", status == 200 and bool(r.get("token")))
        token = r["token"]
        check("new user starts on free plan", r["user"]["plan"] == "free")
        status, r = srv.call("POST", "/api/register",
                             {"email": "aspirant@test.in", "password": "secret123", "name": "Aspirant"})
        check("duplicate register -> Account already exists, no OTP",
              status == 409 and r.get("account_exists") is True
              and r.get("error") == "Account already exists"
              and not r.get("dev_otp"))
        status, r = srv.call("POST", "/api/login",
                             {"email": "aspirant@test.in", "password": "wrong-pass"})
        check("bad password rejected", status == 401)
        status, r = srv.call("POST", "/api/login",
                             {"email": "aspirant@test.in", "password": "secret123", "name": "Aspirant"})
        check("login direct ok (verified email, no OTP)", status == 200 and r["user"]["email"] == "aspirant@test.in")
        status, r = srv.call("GET", "/api/me", token=token)
        check("GET /api/me", status == 200 and r["user"]["plan"] == "free")
        status, _ = srv.call("GET", "/api/me")
        check("me without token -> 401", status == 401)

        status, r = srv.call("GET", "/api/overview")
        check("overview total matches seed", status == 200
              and r["total_questions"] == expected_total, str(r.get("total_questions")))
        check("overview per-exam counts match seed",
              {e["code"]: e["questions"] for e in r["exams"]} == expected_per_exam)
        demo = r.get("demo_question") or {}
        check("overview demo question is a real MCQ, gated (no answer/solution)",
              demo.get("type") == "MCQ" and "answer" not in demo
              and "solution" not in demo, str(sorted(demo)))
        status, r2 = srv.call("POST", "/api/guest/attempt",
                              {"question_id": demo["id"],
                               "chosen": seed_answer(demo, items)})
        check("guest attempt on demo reveals answer + solution after answering",
              status == 200 and r2["correct"] is True
              and isinstance(r2["question"].get("answer"), int)
              and bool(r2["question"].get("solution")))
        status, r2 = srv.call("POST", "/api/guest/attempt",
                              {"question_id": demo["id"]})
        check("guest attempt without a choice reveals nothing (400)",
              status == 400 and "question" not in r2)
        check("overview difficulty split sums to total",
              sum(r["difficulty"].values()) == expected_total)

        status, r = srv.call("GET", "/api/questions?q=thevenin")
        check("library text search responds", status == 200 and "questions" in r)

        # Study a topic (first GATE-EC subject/topic), then the revision flow.
        ec = next(e for e in exams["exams"] if e["code"] == "GATE-EC")
        subj = ec["subjects"][0]
        topic = subj["topics"][0]
        status, r = srv.call("POST", "/api/study", {"topic_id": topic["id"]}, token)
        check("POST /api/study", status == 200 and r["ok"])
        status, r = srv.call("GET", "/api/study/today", token=token)
        check("studied topic listed for today", any(t["id"] == topic["id"] for t in r["topics"]))

        status, r = srv.call("GET", "/api/revision/today", token=token)
        check("revision/today 200", status == 200)
        fresh = r["fresh"]
        check("fresh set has exactly 5 questions", len(fresh) == 5, f"got {len(fresh)}")
        diffs = {q["difficulty"] for q in fresh}
        check("fresh set has a difficulty mix (>=2 levels, incl. Easy & Medium)",
              len(diffs) >= 2 and 1 in diffs and 2 in diffs, f"diffs={diffs}")
        check("fresh items are gated (no answer/solution before attempt)",
              all("answer" not in q and "solution" not in q for q in fresh))

        q_ok, q_bad = fresh[0], fresh[1]
        q_ok = dict(q_ok, answer=seed_answer(q_ok, items))
        q_bad_answer = seed_answer(q_bad, items)
        tomorrow = (date.today() + timedelta(days=1)).isoformat()
        status, r = srv.call("POST", "/api/attempt",
                             {"question_id": q_ok["id"], "chosen": q_ok["answer"]}, token)
        check("correct attempt flagged correct", status == 200 and r["correct"] is True)
        check("card after 1st correct: interval 1, due tomorrow",
              r["card"]["interval_days"] == 1 and r["card"]["due_date"] == tomorrow,
              str(r["card"]))
        status, r = srv.call("POST", "/api/attempt",
                             {"question_id": q_ok["id"], "chosen": q_ok["answer"]}, token)
        in3 = (date.today() + timedelta(days=3)).isoformat()
        check("card after 2nd correct: interval 3, due in 3 days",
              r["card"]["interval_days"] == 3 and r["card"]["due_date"] == in3, str(r["card"]))
        status, r = srv.call("POST", "/api/attempt",
                             {"question_id": q_bad["id"], "chosen": wrong_choice(q_bad, q_bad_answer)}, token)
        check("wrong attempt flagged wrong", status == 200 and r["correct"] is False)
        check("wrong answer: due tomorrow, reps reset",
              r["card"]["due_date"] == tomorrow and r["card"]["reps"] == 0, str(r["card"]))
        ease_after_wrong = r["card"]["ease"]
        status, r = srv.call("POST", "/api/attempt",
                             {"question_id": q_bad["id"], "chosen": wrong_choice(q_bad, q_bad_answer)}, token)
        check("ease drops on repeated wrong", r["card"]["ease"] < ease_after_wrong,
              f"{ease_after_wrong} -> {r['card']['ease']}")

        status, r = srv.call("POST", "/api/bookmarks", {"question_id": q_ok["id"]}, token)
        check("bookmark on", status == 200 and r["bookmarked"] is True)
        status, r = srv.call("GET", "/api/bookmarks", token=token)
        check("bookmark listed", any(q["id"] == q_ok["id"] for q in r["questions"]))
        status, r = srv.call("POST", "/api/bookmarks", {"question_id": q_ok["id"]}, token)
        check("bookmark toggles off", status == 200 and r["bookmarked"] is False)

        status, r = srv.call("GET", "/api/mistakes", token=token)
        check("mistakes contain the wrongly-answered question",
              any(q["id"] == q_bad["id"] for q in r["questions"]))
        check("mistakes exclude the correctly-answered question",
              all(q["id"] != q_ok["id"] for q in r["questions"]))

        status, r = srv.call("GET", "/api/stats", token=token)
        check("stats: 4 attempts, 2 correct", r["attempts"] == 4 and r["correct"] == 2,
              str(r))
        check("stats: accuracy math = 50.0", r["accuracy"] == 50.0)
        check("stats: streak >= 1", r["streak"] >= 1)
        check("stats: per-subject present", len(r["per_subject"]) >= 1)
        check("stats: 7-day activity present, today has the 4 attempts",
              len(r.get("activity_7d", [])) == 7 and r["activity_7d"][-1]["attempts"] == 4,
              str(r.get("activity_7d")))
        check("stats: mistakes count = 1, bookmarks = 0 after toggle off",
              r.get("mistakes") == 1 and r.get("bookmarks") == 0,
              f"mistakes={r.get('mistakes')} bookmarks={r.get('bookmarks')}")

        # Fresh-set gating: set #1 was auto-served by revision/today.
        status, r = srv.call("POST", "/api/revision/new", {}, token)
        check("2nd fresh set allowed on free", status == 200 and len(r["fresh"]) == 5)
        status, r = srv.call("POST", "/api/revision/new", {}, token)
        check("3rd fresh set blocked on free (403 + upgrade flag)",
              status == 403 and r.get("upgrade") is True, f"status={status} body={r}")

        status, r = srv.call("POST", "/api/mock", {"exam_id": ec["id"], "count": 5}, token)
        check("mock returns requested count", status == 200 and r["count"] == 5)
        check("mock hides answers/solutions",
              all("answer" not in q and "solution" not in q for q in r["questions"]))
        mock_items = [{"question_id": q["id"], "chosen": 0} for q in r["questions"]]
        status, r = srv.call("POST", "/api/mock/submit",
                             {"items": mock_items, "session_id": r["session_id"]}, token)
        check("mock submit scores + reviews", status == 200 and r["total"] == 5
              and 0 <= r["score"] <= 5 and len(r["review"]) == 5)
        status, r = srv.call("POST", "/api/mock", {"exam_id": ec["id"], "count": 5}, token)
        check("2nd mock same day blocked on free", status == 403, f"status={status}")

        status, r = srv.call("POST", "/api/upgrade", {}, token)
        check("upgrade refuses without payment/dev flag (402)", status == 402,
              f"status={status}")
        status, r = srv.call("GET", "/api/plans")
        check("plans list free + pro only, no other paid plan", status == 200
              and r["plans"]["free"]["price_inr"] == 0
              and r["plans"]["pro49"]["price_inr"] == 49
              and set(r["plans"]) == {"free", "pro49"})
    finally:
        srv.stop()

    # ------------------------------------------------------------------
    print("\n[instance B] dev-unlock instance: Pro removes the gates")
    srv = Server(5098, {"PYQVERSE_DEV_UNLOCK": "1"})
    try:
        status, r = srv.call("POST", "/api/register",
                             {"email": "pro@test.in", "password": "secret123", "name": "Pro User"})
        token = r["token"]
        status, r = srv.call("POST", "/api/upgrade", {}, token)
        check("dev-unlock upgrade activates pro", status == 200 and r["user"]["plan"] == "pro49")
        status, exams = srv.call("GET", "/api/exams")
        ec = next(e for e in exams["exams"] if e["code"] == "GATE-EC")
        topic = ec["subjects"][0]["topics"][0]
        srv.call("POST", "/api/study", {"topic_id": topic["id"]}, token)
        srv.call("GET", "/api/revision/today", token=token)
        ok_sets = 0
        for _ in range(3):
            status, r = srv.call("POST", "/api/revision/new", {}, token)
            if status == 200:
                ok_sets += 1
        check("pro: 3 extra fresh sets all allowed", ok_sets == 3)
        status, r = srv.call("POST", "/api/mock", {"exam_id": ec["id"], "count": 30}, token)
        check("pro: 30-question mock allowed", status == 200 and r["count"] == 30)
        status, r = srv.call("POST", "/api/mock", {"exam_id": ec["id"], "count": 10}, token)
        check("pro: 2nd mock same day allowed", status == 200)
    finally:
        srv.stop()

    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("Failed:", *FAIL, sep="\n  - ")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
