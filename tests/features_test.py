#!/usr/bin/env python3
"""
PYQVerse feature tests: chapters, daily challenge/goal, custom tests,
notebooks, flashcards, score analysis, Google-auth config, forgot/reset.

Boots the real server on a throwaway SQLite DB (dev-unlock on, so the
password-reset link is returned for testing). Run: python3 tests/features_test.py
"""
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
                   PYQVERSE_SECRET="test-secret", PYQVERSE_DEV_UNLOCK="1")
        env.pop("DATABASE_URL", None)
        env.pop("SMTP_HOST", None)
        env["PYQVERSE_DEV_UNLOCK"] = "1"
        env["PYQVERSE_DEV_OTP"] = "1"
        env["PAYMENTS_ENABLED"] = "1"  # these suites exercise paid-plan caps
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


def seed_answer(q, items):
    """API payloads are gated (no answer before attempt); look it up."""
    for it in items:
        if it["exam"] == q["exam"] and it["question"] == q["question"]:
            return it["answer"]
    raise AssertionError("question not in seed: " + q["question"][:60])


def main():
    items = seed_items()
    srv = Server(5096)
    try:
        _, r = srv.call("POST", "/api/register",
                        {"email": "feat@test.in", "password": "secret123",
                         "name": "Feature Tester"})
        token = r["token"]
        check("register stores name + default goal 20",
              r["user"]["name"] == "Feature Tester"
              and r["user"]["daily_goal"] == 20, str(r["user"]))

        # ---- chapters ----
        status, r = srv.call("GET", "/api/chapters")
        total = sum(e["questions"] for e in r["exams"])
        check("chapters tree covers whole bank",
              status == 200 and total == len(items),
              f"total={total} seed={len(items)}")
        ec = next(e for e in r["exams"] if e["code"] == "GATE-EC")
        subj = ec["subjects"][0]
        chapter = subj["chapters"][0]
        check("chapter has real count + difficulty split",
              chapter["questions"] > 0
              and chapter["easy"] + chapter["hard"] <= chapter["questions"])
        status, r = srv.call("GET", f"/api/chapters/{chapter['id']}/questions",
                             token=token)
        check("chapter practice questions match count, gated pre-attempt",
              status == 200 and r["count"] == chapter["questions"]
              and all("answer" not in q and "solution" not in q
                      for q in r["questions"]))
        q0 = r["questions"][0]
        srv.call("POST", "/api/attempt",
                 {"question_id": q0["id"],
                  "chosen": seed_answer(q0, items)}, token)
        status, r = srv.call("GET", f"/api/chapters?exam_id={ec['id']}", token=token)
        ch2 = next(c for s in r["exams"][0]["subjects"] for c in s["chapters"]
                   if c["id"] == chapter["id"])
        check("chapter progress tracks attempt",
              ch2["attempted"] == 1 and ch2["correct"] == 1, str(ch2))
        status, _ = srv.call("GET", "/api/chapters/999999/questions")
        check("unknown chapter 404", status == 404)

        # ---- daily goal + challenge ----
        status, r = srv.call("GET", "/api/daily", token=token)
        check("daily challenge has 10 questions",
              status == 200 and r["challenge"]["total"] == 10, str(r["challenge"]))
        check("daily goal defaults + done_today counts attempts",
              r["goal"] == 20 and r["done_today"] == 1)
        challenge_qs = r["challenge"]["questions"]
        status, r = srv.call("GET", "/api/daily", token=token)
        check("challenge stable within the day",
              [q["id"] for q in r["challenge"]["questions"]]
              == [q["id"] for q in challenge_qs])
        check("daily challenge questions gated pre-attempt",
              all("answer" not in q and "solution" not in q
                  for q in challenge_qs))
        for q in challenge_qs:
            srv.call("POST", "/api/attempt",
                     {"question_id": q["id"],
                      "chosen": seed_answer(q, items)}, token)
        status, r = srv.call("GET", "/api/daily", token=token)
        check("challenge completes after all attempted",
              r["challenge"]["completed"] is True
              and r["challenge"]["correct"] == 10)
        status, r = srv.call("POST", "/api/goal", {"daily_goal": 10}, token)
        check("set daily goal", status == 200 and r["user"]["daily_goal"] == 10)
        status, r = srv.call("GET", "/api/daily", token=token)
        check("goal met after 11 attempts vs goal 10", r["goal_met"] is True)

        # ---- custom test ----
        big = sorted((c for s in ec["subjects"] for c in s["chapters"]),
                     key=lambda c: -c["questions"])[:2]
        topic_ids = [c["id"] for c in big]
        status, r = srv.call("POST", "/api/custom-test",
                             {"exam_id": ec["id"], "topic_ids": topic_ids,
                              "count": 5, "minutes": 10}, token)
        check("custom test builds from chosen chapters",
              status == 200 and r["count"] == 5
              and all(q["topic_id"] in topic_ids for q in r["questions"]),
              f"status={status}")
        check("custom test hides answers/solutions + honours minutes",
              all("answer" not in q and "solution" not in q
                  for q in r["questions"])
              and r["total_seconds"] == 600)
        items = [{"question_id": q["id"], "chosen": 0, "seconds": 30}
                 for q in r["questions"]]
        status, r = srv.call("POST", "/api/mock/submit",
                             {"items": items, "kind": "custom", "session_id": r["session_id"],
                              "title": "Custom test · GATE-EC",
                              "seconds_taken": 150}, token)
        an = r.get("analysis") or {}
        check("submit returns score analysis",
              status == 200 and an.get("by_subject") and an.get("by_chapter")
              and an.get("seconds_taken") == 150
              and an.get("avg_seconds_per_question") == 30.0, str(an)[:200])
        status, r = srv.call("POST", "/api/custom-test",
                             {"exam_id": ec["id"], "difficulty": 3, "count": 5},
                             token)
        check("custom test difficulty filter",
              status == 200
              and all(q["difficulty"] == 3 for q in r["questions"]))

        # ---- notebooks ----
        status, r = srv.call("POST", "/api/notebooks",
                             {"name": "Weak Topics"}, token)
        nb_id = r["notebook"]["id"]
        check("create notebook", status == 201 and nb_id)
        status, r = srv.call("POST", f"/api/notebooks/{nb_id}/questions",
                             {"question_id": q0["id"]}, token)
        check("add question to notebook", status == 200 and r["questions"] == 1)
        status, r = srv.call("POST", f"/api/notebooks/{nb_id}/questions",
                             {"question_id": q0["id"]}, token)
        check("re-adding is idempotent", r["questions"] == 1)
        status, r = srv.call("GET", f"/api/notebooks/{nb_id}", token=token)
        check("notebook detail lists question",
              r["notebook"]["name"] == "Weak Topics"
              and [q["id"] for q in r["questions"]] == [q0["id"]])
        status, r = srv.call("PATCH", f"/api/notebooks/{nb_id}",
                             {"name": "Last Week Revision"}, token)
        check("rename notebook", status == 200
              and r["notebook"]["name"] == "Last Week Revision")
        status, r = srv.call("GET", "/api/bookmarks", token=token)
        check("notebook save also bookmarks",
              any(q["id"] == q0["id"] for q in r["questions"]))
        status, r = srv.call("DELETE",
                             f"/api/notebooks/{nb_id}/questions/{q0['id']}",
                             token=token)
        check("remove from notebook", status == 200)
        status, r = srv.call("GET", "/api/notebooks", token=token)
        check("notebook list counts", r["notebooks"][0]["questions"] == 0)
        status, _ = srv.call("DELETE", f"/api/notebooks/{nb_id}", token=token)
        check("delete notebook", status == 200)
        status, _ = srv.call("GET", f"/api/notebooks/{nb_id}", token=token)
        check("deleted notebook 404", status == 404)

        # ---- flashcards ----
        status, r = srv.call("GET", "/api/flashcards")
        total_cards = r["count"]
        check("flashcards deck served", status == 200 and total_cards >= 60,
              f"count={total_cards}")
        status, r = srv.call("GET", "/api/flashcards?exam=GATE-EC", token=token)
        check("flashcards filter by exam",
              r["count"] > 0 and all(c["exam"] == "GATE-EC" for c in r["cards"]))
        card = r["cards"][0]
        status, _ = srv.call("POST", "/api/flashcards/review",
                             {"card_id": card["id"], "known": True}, token)
        check("flashcard review saved", status == 200)
        status, r = srv.call("GET", "/api/flashcards?exam=GATE-EC", token=token)
        check("flashcard known state persists",
              next(c for c in r["cards"] if c["id"] == card["id"])["known"] is True)

        # ---- analysis ----
        status, r = srv.call("GET", "/api/analysis", token=token)
        check("analysis: subjects + recent tests + trend",
              status == 200 and len(r["by_subject"]) >= 1
              and len(r["recent_tests"]) == 1
              and r["recent_tests"][0]["kind"] == "custom"
              and len(r["trend_14d"]) == 14, str(r)[:200])
        check("analysis: basic level on free plan",
              r.get("analysis_level") == "basic"
              and r["avg_seconds_per_question"] is None
              and r["weak_chapters"] == [])

        # ---- google auth config (not configured in test env) ----
        status, r = srv.call("GET", "/api/auth/config")
        check("auth config reports google disabled without client id",
              status == 200 and r["google_enabled"] is False)
        status, r = srv.call("POST", "/api/auth/google",
                             {"credential": "fake-token"})
        check("google login refuses when not configured (no fake login)",
              status == 503, f"status={status}")

        # ---- forgot / reset password ----
        status, r = srv.call("POST", "/api/forgot-password",
                             {"email": "feat@test.in"})
        check("forgot returns dev reset link (dev mode)",
              status == 200 and bool(r.get("dev_reset_link")), str(r))
        reset_token = r["dev_reset_link"].split("token=")[1]
        status, r = srv.call("POST", "/api/forgot-password",
                             {"email": "nobody@test.in"})
        check("forgot does not enumerate accounts",
              status == 200 and not r.get("dev_reset_link"))
        status, r = srv.call("POST", "/api/reset-password",
                             {"token": reset_token, "password": "newpass1"})
        check("reset password gives no token (OTP login next)",
              status == 200 and not r.get("token"))
        status, _ = srv.call("POST", "/api/login",
                             {"email": "feat@test.in", "password": "secret123"})
        check("old password no longer works", status == 401)
        status, _ = srv.call("POST", "/api/login",
                             {"email": "feat@test.in", "password": "newpass1"})
        check("new password works", status == 200)
        status, _ = srv.call("POST", "/api/reset-password",
                             {"token": reset_token, "password": "another1"})
        check("reset token single-use", status == 400)
    finally:
        srv.stop()

    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("Failed:", *FAIL, sep="\n  - ")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
