#!/usr/bin/env python3
"""
PYQVerse solution-gating + exam-categories tests.

Hard rule under test: the correct answer / solution must NEVER appear in a
question-fetch API response before the user submits an attempt - in every
mode (landing demo, library list/detail/search, chapter practice, daily
challenge, revision due+fresh, mock, custom test, bookmarks, notebooks).
They appear only after attempt submission (attempt / guest attempt /
mock-submit review), plus the mistakes notebook (already attempted).

Categories under test: Engineering / Medical / Govt Jobs / Banking /
Defence / Law / Teaching / Boards / Management / University / State PSC
(India exams only - no International) with the exact exam codes, real
counts only (zero-question exams = coming soon), and generic behaviour
for a newly-seeded exam code (CAT inserted directly, plus an unknown code).

Run: python3 tests/gating_categories_test.py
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

EXPECTED_CATEGORIES = [('Engineering', ['GATE-EC', 'GATE-CS', 'GATE-ME', 'GATE-EE', 'GATE-CE', 'GATE-DA', 'JEE-MAIN', 'JEE-ADVANCED']), ('Medical', ['NEET']), ('Govt Jobs · Central', ['UPSC-CSE']), ('Govt Jobs · SSC', ['SSC-CGL', 'SSC-CHSL', 'SSC-MTS', 'SSC-GD', 'SSC-JE']), ('Govt Jobs · Railway', ['RRB-NTPC', 'RRB-GROUP-D', 'RRB-JE']), ('Banking', ['BANKING', 'IBPS-CLERK', 'SBI-CLERK', 'RBI-ASSISTANT', 'LIC-AAO']), ('Police & Defence', ['NDA', 'CDS', 'AFCAT', 'AGNIVEER', 'DELHI-POLICE', 'UP-POLICE', 'MP-POLICE', 'BIHAR-POLICE']), ('State PSC', ['MPPSC', 'UPPSC', 'BPSC', 'RAS', 'UKPSC', 'JPSC', 'CGPSC', 'ODISHA-PSC', 'WBPSC', 'MPSC', 'GPSC', 'KPSC', 'TNPSC', 'KERALA-PSC', 'APPSC', 'TSPSC', 'PUNJAB-PSC', 'HIMACHAL-PSC', 'ASSAM-PSC']), ('State Govt Jobs', ['BIHAR-SSC', 'HARYANA-SSC', 'PATWARI', 'LEKHPAL', 'FOREST-GUARD', 'ANGANWADI']), ('Law', ['CLAT']), ('Teaching & Research', ['CTET', 'DSSSB', 'KVS-NVS', 'UGC-NET', 'CSIR-NET']), ('Boards', ['CBSE-BOARD']), ('Management', ['CAT']), ('University', ['CUET'])]
INTERNATIONAL_REMOVED = ["SAT", "GRE", "GMAT", "IELTS", "TOEFL", "MCAT",
                         "LSAT", "CFA"]


def check(name, cond, extra=""):
    (PASS if cond else FAIL).append(name)
    print(("  ok  " if cond else " FAIL ") + name +
          (f"  [{extra}]" if extra and not cond else ""))


def gated(q):
    return "answer" not in q and "solution" not in q


def revealed(q):
    return "answer" in q and bool(q.get("solution"))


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
    def __init__(self, port):
        self.port = port
        self.db = tempfile.NamedTemporaryFile(suffix=".db", delete=False).name
        env = dict(os.environ, PORT=str(port), PYQVERSE_DB=self.db,
                   PYQVERSE_SECRET="gating-test-secret",
                   PYQVERSE_DEV_UNLOCK="1")
        env.pop("DATABASE_URL", None)
        env.pop("SMTP_HOST", None)
        env["PYQVERSE_DEV_UNLOCK"] = "1"
        env["PYQVERSE_DEV_OTP"] = "1"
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
    items = seed_items()
    answers = {(it["exam"], it["question"]): it["answer"] for it in items}
    per_exam = {}
    for it in items:
        per_exam[it["exam"]] = per_exam.get(it["exam"], 0) + 1

    def ans(q):
        return answers[(q["exam"], q["question"])]

    srv = Server(5094)
    try:
        _, r = srv.call("POST", "/api/register",
                        {"email": "gate@test.in", "password": "secret123", "name": "Gate User"})
        token = r["token"]
        srv.call("POST", "/api/upgrade", {}, token)  # pro: no daily caps

        # ---------------- categories ----------------
        print("\n[categories]")
        status, r = srv.call("GET", "/api/exams")
        cats = r.get("categories") or []
        check("category names + order exact",
              [c["name"] for c in cats] ==
              [name for name, _ in EXPECTED_CATEGORIES],
              str([c["name"] for c in cats]))
        flat = {e["code"]: e for c in cats for e in c["exams"]}
        check("no International category or exams remain (India only)",
              "International" not in [c["name"] for c in cats]
              and not any(code in flat for code in INTERNATIONAL_REMOVED)
              and not any(code in per_exam
                          for code in INTERNATIONAL_REMOVED))
        check("exam codes per category exact",
              all([e["code"] for e in c["exams"]] == codes
                  for c, (_, codes) in zip(cats, EXPECTED_CATEGORIES)))
        check("category counts are real DB counts (0 = coming soon, no fakes)",
              all(e["questions"] == per_exam.get(code, 0)
                  and e["available"] == (e["questions"] > 0)
                  and e["coming_soon"] == (e["questions"] == 0)
                  and (e["id"] is not None or e["questions"] == 0)
                  for code, e in flat.items()))
        check("flat exam list carries category + only real exams",
              all(e.get("category") for e in r["exams"])
              and {e["code"]: e["questions"] for e in r["exams"]} == per_exam)
        ec = next(e for e in r["exams"] if e["code"] == "GATE-EC")

        status, ov = srv.call("GET", "/api/overview")
        check("landing counts from real DB",
              ov["total_questions"] == len(items)
              and {e["code"]: e["questions"] for e in ov["exams"]} == per_exam
              and sum(c["questions"] for c in ov["categories"]) == len(items))
        status, ch = srv.call("GET", "/api/chapters")
        check("chapter tree carries category per exam",
              all(e.get("category") for e in ch["exams"])
              and bool(ch.get("categories")))

        # ---------------- landing demo ----------------
        print("\n[landing demo]")
        demo = ov["demo_question"]
        check("demo question gated pre-attempt", gated(demo), str(sorted(demo)))
        status, r = srv.call("POST", "/api/guest/attempt",
                             {"question_id": demo["id"]})
        check("guest attempt without choice -> 400, nothing revealed",
              status == 400 and "question" not in r)
        wrong = (ans(demo) + 1) % len(demo["options"])
        status, r = srv.call("POST", "/api/guest/attempt",
                             {"question_id": demo["id"], "chosen": wrong})
        check("guest attempt (wrong) reveals answer+solution after answering",
              status == 200 and r["correct"] is False and revealed(r["question"]))
        status, r = srv.call("POST", "/api/guest/attempt",
                             {"question_id": demo["id"], "chosen": ans(demo)})
        check("guest attempt (correct) flagged correct",
              status == 200 and r["correct"] is True)

        # ---------------- library ----------------
        print("\n[library]")
        status, r = srv.call("GET", f"/api/questions?exam={ec['id']}")
        lib = r["questions"]
        check("library list gated for guests",
              status == 200 and lib and all(gated(q) for q in lib))
        status, r = srv.call("GET", f"/api/questions?exam={ec['id']}",
                             token=token)
        check("library list gated for logged-in users too",
              all(gated(q) for q in r["questions"]))
        # Search must not be a solution oracle: a word that occurs only in
        # some solution must not pull that question up.
        oracle_word = None
        for it in items:
            qwords = set(it["question"].lower().split())
            for w in (it.get("solution") or "").lower().split():
                w = "".join(c for c in w if c.isalpha())
                if len(w) >= 9 and w not in qwords:
                    oracle_word = w
                    break
            if oracle_word:
                break
        if oracle_word:
            status, r = srv.call("GET", f"/api/questions?q={oracle_word}")
            check("library search matches question text only (no solution oracle)",
                  all(oracle_word in q["question"].lower()
                      for q in r["questions"])
                  and all(gated(q) for q in r["questions"]),
                  f"word={oracle_word} hits={r['count']}")
        q0 = lib[0]
        status, r = srv.call("GET", f"/api/questions/{q0['id']}")
        check("question detail gated (guest)", gated(r["question"]))
        status, r = srv.call("GET", f"/api/questions/{q0['id']}", token=token)
        check("question detail gated (logged in)", gated(r["question"]))
        status, r = srv.call("POST", "/api/attempt",
                             {"question_id": q0["id"]}, token)
        check("attempt without choice -> 400, nothing revealed",
              status == 400 and "question" not in r)
        status, r = srv.call("POST", "/api/attempt",
                             {"question_id": q0["id"], "chosen": ans(q0)}, token)
        check("attempt submission reveals answer+solution",
              status == 200 and r["correct"] is True and revealed(r["question"]))
        status, r = srv.call("GET", f"/api/questions/{q0['id']}", token=token)
        check("re-fetch after attempt is still gated (fetch != attempt)",
              gated(r["question"]))

        # ---------------- chapter practice ----------------
        print("\n[chapter practice]")
        topic = ec["subjects"][0]["topics"][0]
        status, r = srv.call("GET", f"/api/chapters/{topic['id']}/questions")
        check("chapter questions gated (guest)",
              r["questions"] and all(gated(q) for q in r["questions"]))
        status, r = srv.call("GET", f"/api/chapters/{topic['id']}/questions",
                             token=token)
        check("chapter questions gated (logged in)",
              all(gated(q) for q in r["questions"]))
        cq = r["questions"][0]
        status, r = srv.call("POST", "/api/attempt",
                             {"question_id": cq["id"], "chosen": ans(cq)}, token)
        check("chapter attempt reveals solution",
              r["correct"] is True and revealed(r["question"]))

        # ---------------- daily challenge ----------------
        print("\n[daily challenge]")
        status, r = srv.call("GET", "/api/daily", token=token)
        dq = r["challenge"]["questions"]
        check("daily challenge gated pre-attempt",
              dq and all(gated(q) for q in dq))
        status, r = srv.call("POST", "/api/attempt",
                             {"question_id": dq[0]["id"],
                              "chosen": ans(dq[0])}, token)
        check("daily attempt reveals solution", revealed(r["question"]))
        status, r = srv.call("GET", "/api/daily", token=token)
        check("daily re-fetch still gated for every question",
              all(gated(q) for q in r["challenge"]["questions"]))

        # ---------------- revision ----------------
        print("\n[revision]")
        srv.call("POST", "/api/study", {"topic_id": topic["id"]}, token)
        status, r = srv.call("GET", "/api/revision/today", token=token)
        fresh = r["fresh"]
        check("revision fresh set gated pre-attempt",
              len(fresh) == 5 and all(gated(q) for q in fresh))
        status, r = srv.call("POST", "/api/attempt",
                             {"question_id": fresh[0]["id"],
                              "chosen": ans(fresh[0])}, token)
        check("revision attempt reveals solution", revealed(r["question"]))
        status, r = srv.call("POST", "/api/revision/new", {}, token)
        check("revision/new fresh set gated pre-attempt",
              r["fresh"] and all(gated(q) for q in r["fresh"]))
        # Force the attempted card due today, then due list must be gated.
        conn = sqlite3.connect(srv.db)
        conn.execute("UPDATE revision_cards SET due_date=date('now') "
                     "WHERE question_id=?", (fresh[0]["id"],))
        conn.commit()
        conn.close()
        status, r = srv.call("GET", "/api/revision/today", token=token)
        check("revision due list gated pre-attempt",
              any(q["id"] == fresh[0]["id"] for q in r["due"])
              and all(gated(q) for q in r["due"]))

        # ---------------- mock + custom test ----------------
        print("\n[mock / custom test]")
        status, r = srv.call("POST", "/api/mock",
                             {"exam_id": ec["id"], "count": 5}, token)
        check("mock questions gated pre-submit",
              r["questions"] and all(gated(q) for q in r["questions"]))
        items_payload = [{"question_id": q["id"], "chosen": ans(q)}
                         for q in r["questions"]]
        status, r = srv.call("POST", "/api/mock/submit",
                             {"items": items_payload, "kind": "mock", "session_id": r["session_id"]}, token)
        check("mock review reveals answer+solution only after submit",
              r["score"] == r["total"] == 5
              and all(revealed(i["question"]) for i in r["review"]))
        status, r = srv.call("POST", "/api/custom-test",
                             {"exam_id": ec["id"], "count": 5}, token)
        check("custom test questions gated pre-submit",
              r["questions"] and all(gated(q) for q in r["questions"]))
        items_payload = [{"question_id": q["id"], "chosen": None}
                         for q in r["questions"]]
        status, r = srv.call("POST", "/api/mock/submit",
                             {"items": items_payload, "kind": "custom", "session_id": r["session_id"]}, token)
        check("custom test review: skipped questions stay gated (M9)",
              all(gated(i["question"]) for i in r["review"]))

        # ---------------- bookmarks / notebooks / mistakes ----------------
        print("\n[bookmarks / notebooks / mistakes]")
        saved = lib[5]
        srv.call("POST", "/api/bookmarks", {"question_id": saved["id"]}, token)
        status, r = srv.call("GET", "/api/bookmarks", token=token)
        check("bookmarks list gated (saved != attempted)",
              r["questions"] and all(gated(q) for q in r["questions"]))
        _, r = srv.call("POST", "/api/notebooks", {"name": "Gate Test"}, token)
        nb_id = r["notebook"]["id"]
        srv.call("POST", f"/api/notebooks/{nb_id}/questions",
                 {"question_id": saved["id"]}, token)
        status, r = srv.call("GET", f"/api/notebooks/{nb_id}", token=token)
        check("notebook questions gated pre-attempt",
              r["questions"] and all(gated(q) for q in r["questions"]))
        status, r = srv.call("POST", "/api/attempt",
                             {"question_id": saved["id"],
                              "chosen": ans(saved)}, token)
        check("attempt from bookmarks/notebook reveals solution",
              revealed(r["question"]))

        mq = lib[10]
        wrong = (ans(mq) + 1) % len(mq["options"]) if mq["type"] == "MCQ" \
            else ans(mq) + 7.5
        srv.call("POST", "/api/attempt",
                 {"question_id": mq["id"], "chosen": wrong}, token)
        status, r = srv.call("GET", "/api/mistakes", token=token)
        mine = [q for q in r["questions"] if q["id"] == mq["id"]]
        check("mistakes notebook MAY show solution (already attempted)",
              bool(mine) and revealed(mine[0]))
        srv.call("POST", "/api/attempt",
                 {"question_id": mq["id"], "chosen": ans(mq)}, token)
        status, r = srv.call("GET", "/api/mistakes", token=token)
        check("correct re-attempt graduates out of mistakes",
              all(q["id"] != mq["id"] for q in r["questions"]))

        # ---------------- generic new exam (CAT + unknown code) ----------------
        print("\n[generic new exam codes]")
        conn = sqlite3.connect(srv.db)
        cur = conn.cursor()

        def insert_exam(code, name, n):
            cur.execute("INSERT OR IGNORE INTO exams(code, name) VALUES (?, ?)",
                        (code, name))
            exam_id = cur.execute(
                "SELECT id FROM exams WHERE code = ?", (code,)).fetchone()[0]
            cur.execute("INSERT INTO subjects(exam_id, name) VALUES (?, ?)",
                        (exam_id, "Quantitative Aptitude"))
            subject_id = cur.lastrowid
            cur.execute("INSERT INTO topics(subject_id, name) VALUES (?, ?)",
                        (subject_id, "Percentages"))
            topic_id = cur.lastrowid
            for i in range(n):
                cur.execute(
                    """INSERT INTO questions(exam_id, subject_id, topic_id,
                       year, type, text, options, answer, solution,
                       difficulty, source)
                       VALUES (?, ?, ?, 2025, 'MCQ', ?, ?, '1', ?, 2, 'test')""",
                    (exam_id, subject_id, topic_id,
                     f"{code} gating test question {i}: 10% of 200 is?",
                     json.dumps(["10", "20", "30", "40"]),
                     "10% of 200 = 20."))
            return exam_id, topic_id

        cat_id, cat_topic = insert_exam("CAT", "CAT (MBA)", 2)
        xyz_id, _ = insert_exam("TEST-XYZ", "Test XYZ", 1)
        conn.commit()
        conn.close()

        status, r = srv.call("GET", "/api/exams")
        cats = {c["name"]: {e["code"]: e for e in c["exams"]}
                for c in r["categories"]}
        check("newly seeded CAT becomes available under Management, real count",
              cats["Management"]["CAT"]["available"] is True
              and cats["Management"]["CAT"]["questions"] >= 2
              and cats["Management"]["CAT"]["id"] == cat_id)
        check("unknown exam code lands in Other, still usable",
              cats.get("Other", {}).get("TEST-XYZ", {}).get("available") is True)
        status, r = srv.call("GET", f"/api/chapters?exam_id={cat_id}",
                             token=token)
        check("chapter tree generic for CAT",
              r["exams"][0]["code"] == "CAT"
              and r["exams"][0]["category"] == "Management"
              and r["exams"][0]["questions"] >= 2)
        status, r = srv.call("GET", f"/api/chapters/{cat_topic}/questions",
                             token=token)
        check("CAT chapter practice gated",
              len(r["questions"]) == 2
              and all(gated(q) for q in r["questions"]))
        status, r = srv.call("POST", "/api/mock",
                             {"exam_id": cat_id, "count": 5}, token)
        check("mock generic for CAT, gated",
              r["count"] == 5 and all(gated(q) for q in r["questions"]))
        status, r = srv.call("POST", "/api/custom-test",
                             {"exam_id": cat_id, "count": 2}, token)
        check("custom test generic for CAT, gated",
              r["count"] == 2 and all(gated(q) for q in r["questions"]))
        status, r = srv.call(
            "POST", "/api/mock/submit",
            {"items": [{"question_id": q["id"], "chosen": 1, "seconds": 20}
                       for q in r["questions"]],
             "kind": "custom", "session_id": r["session_id"], "title": "Custom test · CAT"}, token)
        check("analysis generic for CAT after submit",
              r["score"] <= 2
              and any(b["exam"] == "CAT"
                      for b in r["analysis"]["by_subject"]))
        status, r = srv.call("GET", "/api/flashcards?exam=CAT", token=token)
        check("flashcards generic for CAT (topic deck, no crash)",
              status == 200 and r["count"] > 0)
        status, r = srv.call("POST", "/api/goal",
                             {"target_exam_id": cat_id}, token)
        check("daily target exam generic for CAT",
              status == 200 and r["target_exam_id"] == cat_id)
        status, ov = srv.call("GET", "/api/overview")
        check("landing total updates with real new questions",
              ov["total_questions"] == len(items) + 3)
    finally:
        srv.stop()

    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("Failed:", *FAIL, sep="\n  - ")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())


