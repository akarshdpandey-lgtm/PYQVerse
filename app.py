#!/usr/bin/env python3
"""
PYQVerse - full-stack exam PYQ revision app.
Stack: Flask + SQLite (stdlib sqlite3). One-command run: `python3 app.py`.

Auth: email + PBKDF2 password hashing; HMAC-signed bearer tokens.
Payments: /api/upgrade is the single integration point - see README
"Monetisation" and the comment on the upgrade() view. In production a
Razorpay/Stripe webhook must verify payment and then flip users.plan.
"""
import os
import sys

# --- self-bootstrap into the project venv when Flask is not importable ---
try:
    import flask  # noqa: F401
except ImportError:
    _venv_py = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".venv", "bin", "python")
    if os.path.exists(_venv_py) and os.path.abspath(sys.executable) != os.path.abspath(_venv_py):
        os.execv(_venv_py, [_venv_py, os.path.abspath(__file__)] + sys.argv[1:])
    raise SystemExit(
        "Flask is not installed. Run:\n"
        "  python3 -m venv .venv && .venv/bin/pip install -r requirements.txt\n"
        "then start again with: python3 app.py"
    )

import base64
import hashlib
import hmac
import json
import secrets
import sqlite3
import time
from datetime import date, datetime, timedelta, timezone
from functools import wraps

from flask import Flask, g, jsonify, request, send_from_directory

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("PYQVERSE_DB", os.path.join(BASE_DIR, "pyqverse.db"))
SEED_PATH = os.path.join(BASE_DIR, "seed", "questions.json")
SEED_PARTS_DIR = os.path.join(BASE_DIR, "seed", "parts")
SECRET_KEY = os.environ.get("PYQVERSE_SECRET", "pyqverse-dev-secret-change-me")
DEV_UNLOCK = os.environ.get("PYQVERSE_DEV_UNLOCK") == "1"
PORT = int(os.environ.get("PORT", "5000"))

EXAM_NAMES = {
    "GATE-EC": "GATE EC (Electronics & Communication)",
    "GATE-CS": "GATE CS (Computer Science)",
    "JEE-MAIN": "JEE Main",
    "NEET": "NEET-UG",
}

PLANS = {
    "free": {
        "name": "Free",
        "price_inr": 0,
        "fresh_sets_per_day": 2,
        "mocks_per_day": 1,
        "mock_max_questions": 15,
        "mistakes_shown": 20,
        "full_paper": False,
    },
    "pro": {
        "name": "Pro",
        "price_inr": 199,
        "fresh_sets_per_day": None,  # unlimited
        "mocks_per_day": None,
        "mock_max_questions": 100,
        "mistakes_shown": None,
        "full_paper": True,
    },
}

app = Flask(__name__, static_folder=None)


# --------------------------------------------------------------------------
# Database
# --------------------------------------------------------------------------
SCHEMA = """
CREATE TABLE IF NOT EXISTS exams (
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS subjects (
    id INTEGER PRIMARY KEY, exam_id INTEGER NOT NULL REFERENCES exams(id),
    name TEXT NOT NULL, UNIQUE(exam_id, name));
CREATE TABLE IF NOT EXISTS topics (
    id INTEGER PRIMARY KEY, subject_id INTEGER NOT NULL REFERENCES subjects(id),
    name TEXT NOT NULL, UNIQUE(subject_id, name));
CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY,
    exam_id INTEGER NOT NULL REFERENCES exams(id),
    subject_id INTEGER NOT NULL REFERENCES subjects(id),
    topic_id INTEGER NOT NULL REFERENCES topics(id),
    year INTEGER, type TEXT NOT NULL DEFAULT 'MCQ',
    text TEXT NOT NULL, options TEXT, answer TEXT NOT NULL,
    solution TEXT, difficulty INTEGER NOT NULL DEFAULT 2, source TEXT);
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, passhash TEXT NOT NULL,
    plan TEXT NOT NULL DEFAULT 'free', plan_since TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS attempts (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    question_id INTEGER NOT NULL REFERENCES questions(id),
    correct INTEGER NOT NULL, chosen TEXT, ts TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS bookmarks (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, question_id INTEGER NOT NULL,
    UNIQUE(user_id, question_id));
CREATE TABLE IF NOT EXISTS revision_cards (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, question_id INTEGER NOT NULL,
    interval_days REAL NOT NULL DEFAULT 0, ease REAL NOT NULL DEFAULT 2.5,
    due_date TEXT NOT NULL, reps INTEGER NOT NULL DEFAULT 0,
    UNIQUE(user_id, question_id));
CREATE TABLE IF NOT EXISTS study_logs (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, topic_id INTEGER NOT NULL,
    date TEXT NOT NULL, UNIQUE(user_id, topic_id, date));
CREATE TABLE IF NOT EXISTS usage_counters (
    user_id INTEGER NOT NULL, date TEXT NOT NULL, kind TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, date, kind));
CREATE TABLE IF NOT EXISTS revision_served (
    user_id INTEGER NOT NULL, date TEXT NOT NULL,
    question_ids TEXT NOT NULL DEFAULT '[]', PRIMARY KEY (user_id, date));
"""


def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(exc=None):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def today_str():
    return date.today().isoformat()


def load_seed_items():
    """Read the merged bank, falling back to per-chunk part files."""
    if os.path.exists(SEED_PATH):
        with open(SEED_PATH, encoding="utf-8") as fh:
            return json.load(fh)
    items = []
    if os.path.isdir(SEED_PARTS_DIR):
        for name in sorted(os.listdir(SEED_PARTS_DIR)):
            if name.endswith(".json"):
                with open(os.path.join(SEED_PARTS_DIR, name), encoding="utf-8") as fh:
                    items.extend(json.load(fh))
    return items


def init_db():
    db = sqlite3.connect(DB_PATH)
    db.executescript(SCHEMA)
    count = db.execute("SELECT COUNT(*) FROM questions").fetchone()[0]
    if count == 0:
        items = load_seed_items()
        for it in items:
            code = it["exam"]
            db.execute(
                "INSERT OR IGNORE INTO exams(code, name) VALUES (?, ?)",
                (code, EXAM_NAMES.get(code, code)),
            )
            exam_id = db.execute("SELECT id FROM exams WHERE code=?", (code,)).fetchone()[0]
            db.execute(
                "INSERT OR IGNORE INTO subjects(exam_id, name) VALUES (?, ?)",
                (exam_id, it["subject"]),
            )
            subject_id = db.execute(
                "SELECT id FROM subjects WHERE exam_id=? AND name=?", (exam_id, it["subject"])
            ).fetchone()[0]
            db.execute(
                "INSERT OR IGNORE INTO topics(subject_id, name) VALUES (?, ?)",
                (subject_id, it["topic"]),
            )
            topic_id = db.execute(
                "SELECT id FROM topics WHERE subject_id=? AND name=?", (subject_id, it["topic"])
            ).fetchone()[0]
            options = it.get("options")
            db.execute(
                """INSERT INTO questions(exam_id, subject_id, topic_id, year, type, text,
                   options, answer, solution, difficulty, source)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    exam_id, subject_id, topic_id, it.get("year"), it.get("type", "MCQ"),
                    it["question"],
                    json.dumps(options) if options is not None else None,
                    str(it["answer"]), it.get("solution", ""), int(it.get("difficulty", 2)),
                    it.get("source", ""),
                ),
            )
        db.commit()
        app.logger.info("Seeded %d questions", len(items))
    db.close()


# --------------------------------------------------------------------------
# Auth helpers
# --------------------------------------------------------------------------
def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 200_000)
    return "pbkdf2$200000$%s$%s" % (
        base64.b64encode(salt).decode(), base64.b64encode(digest).decode())


def check_password(password, stored):
    try:
        _, iters, salt_b64, digest_b64 = stored.split("$")
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), base64.b64decode(salt_b64), int(iters))
        return hmac.compare_digest(base64.b64encode(digest).decode(), digest_b64)
    except Exception:
        return False


def make_token(user_id):
    payload = {"uid": user_id, "exp": int(time.time()) + 7 * 24 * 3600}
    body = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
    sig = hmac.new(SECRET_KEY.encode(), body.encode(), hashlib.sha256).hexdigest()
    return body + "." + sig


def parse_token(token):
    try:
        body, sig = token.rsplit(".", 1)
        expected = hmac.new(SECRET_KEY.encode(), body.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(base64.urlsafe_b64decode(body.encode()))
        if payload["exp"] < int(time.time()):
            return None
        return payload["uid"]
    except Exception:
        return None


def current_user():
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return None
    uid = parse_token(header[7:].strip())
    if uid is None:
        return None
    row = get_db().execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    return dict(row) if row else None


def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        user = current_user()
        if not user:
            return jsonify({"error": "login required"}), 401
        g.user = user
        return view(*args, **kwargs)
    return wrapper


def public_user(user):
    limits = PLANS[user["plan"]]
    return {
        "id": user["id"], "email": user["email"], "plan": user["plan"],
        "plan_since": user["plan_since"],
        "limits": {k: limits[k] for k in
                   ("fresh_sets_per_day", "mocks_per_day", "mock_max_questions",
                    "mistakes_shown", "full_paper")},
    }


# --------------------------------------------------------------------------
# Question serialisation + answer checking
# --------------------------------------------------------------------------
def question_dict(row, include_answer=False, bookmarked_ids=None):
    q = {
        "id": row["id"], "exam_id": row["exam_id"], "subject_id": row["subject_id"],
        "topic_id": row["topic_id"], "year": row["year"], "type": row["type"],
        "question": row["text"],
        "options": json.loads(row["options"]) if row["options"] else None,
        "difficulty": row["difficulty"], "source": row["source"],
        "exam": row["exam_code"], "subject": row["subject_name"],
        "topic": row["topic_name"],
    }
    if bookmarked_ids is not None:
        q["bookmarked"] = row["id"] in bookmarked_ids
    if include_answer:
        q["answer"] = (int(row["answer"]) if row["type"] == "MCQ"
                       else float(row["answer"]))
        q["solution"] = row["solution"]
    return q


QUESTION_SELECT = """
SELECT q.*, e.code AS exam_code, s.name AS subject_name, t.name AS topic_name
FROM questions q
JOIN exams e ON e.id = q.exam_id
JOIN subjects s ON s.id = q.subject_id
JOIN topics t ON t.id = q.topic_id
"""


def is_correct(question_row, chosen):
    if chosen is None or str(chosen).strip() == "":
        return False
    if question_row["type"] == "MCQ":
        try:
            return int(chosen) == int(question_row["answer"])
        except (TypeError, ValueError):
            return False
    try:
        given = float(chosen)
        expected = float(question_row["answer"])
    except (TypeError, ValueError):
        return False
    return abs(given - expected) <= max(0.02, 0.01 * abs(expected))


# --------------------------------------------------------------------------
# Spaced repetition (SM-2-lite) + plan usage counters
# --------------------------------------------------------------------------
def update_card(db, user_id, question_id, correct):
    row = db.execute(
        "SELECT * FROM revision_cards WHERE user_id=? AND question_id=?",
        (user_id, question_id)).fetchone()
    today = date.today()
    if row is None:
        ease, reps, interval = 2.5, 0, 0.0
    else:
        ease, reps, interval = row["ease"], row["reps"], row["interval_days"]
    if correct:
        reps += 1
        if reps == 1:
            interval = 1.0
        elif reps == 2:
            interval = 3.0
        elif reps == 3:
            interval = 7.0
        else:
            interval = round(max(interval, 7.0) * ease, 1)
        ease = min(2.8, ease + 0.05)
    else:
        reps = 0
        interval = 1.0
        ease = max(1.3, ease - 0.2)
    due = (today + timedelta(days=int(round(interval)))).isoformat()
    db.execute(
        """INSERT INTO revision_cards(user_id, question_id, interval_days, ease, due_date, reps)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, question_id) DO UPDATE SET
             interval_days=excluded.interval_days, ease=excluded.ease,
             due_date=excluded.due_date, reps=excluded.reps""",
        (user_id, question_id, interval, ease, due, reps))
    return {"interval_days": interval, "ease": ease, "due_date": due, "reps": reps}


def usage_today(db, user_id, kind):
    row = db.execute(
        "SELECT count FROM usage_counters WHERE user_id=? AND date=? AND kind=?",
        (user_id, today_str(), kind)).fetchone()
    return row["count"] if row else 0


def bump_usage(db, user_id, kind):
    db.execute(
        """INSERT INTO usage_counters(user_id, date, kind, count) VALUES (?, ?, ?, 1)
           ON CONFLICT(user_id, date, kind) DO UPDATE SET count = count + 1""",
        (user_id, today_str(), kind))


def over_limit(user, kind, limit_key):
    limit = PLANS[user["plan"]][limit_key]
    if limit is None:
        return False
    return usage_today(get_db(), user["id"], kind) >= limit


# --------------------------------------------------------------------------
# API: auth
# --------------------------------------------------------------------------
@app.post("/api/register")
def register():
    data = request.get_json(force=True, silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    if "@" not in email or len(password) < 6:
        return jsonify({"error": "valid email and a 6+ character password required"}), 400
    db = get_db()
    if db.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone():
        return jsonify({"error": "email already registered"}), 409
    cur = db.execute(
        "INSERT INTO users(email, passhash) VALUES (?, ?)", (email, hash_password(password)))
    db.commit()
    user = dict(db.execute("SELECT * FROM users WHERE id=?", (cur.lastrowid,)).fetchone())
    return jsonify({"token": make_token(user["id"]), "user": public_user(user)}), 201


@app.post("/api/login")
def login():
    data = request.get_json(force=True, silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    db = get_db()
    row = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    if not row or not check_password(data.get("password") or "", row["passhash"]):
        return jsonify({"error": "invalid email or password"}), 401
    user = dict(row)
    return jsonify({"token": make_token(user["id"]), "user": public_user(user)})


@app.get("/api/me")
@login_required
def me():
    return jsonify({"user": public_user(g.user)})


# --------------------------------------------------------------------------
# API: catalogue (guest-readable)
# --------------------------------------------------------------------------
@app.get("/api/exams")
def exams():
    db = get_db()
    out = []
    for exam in db.execute("SELECT * FROM exams ORDER BY code").fetchall():
        subjects = []
        for subj in db.execute(
                "SELECT * FROM subjects WHERE exam_id=? ORDER BY name", (exam["id"],)):
            topics = []
            for topic in db.execute(
                    "SELECT * FROM topics WHERE subject_id=? ORDER BY name", (subj["id"],)):
                n = db.execute(
                    "SELECT COUNT(*) FROM questions WHERE topic_id=?", (topic["id"],)
                ).fetchone()[0]
                topics.append({"id": topic["id"], "name": topic["name"], "questions": n})
            n = db.execute(
                "SELECT COUNT(*) FROM questions WHERE subject_id=?", (subj["id"],)
            ).fetchone()[0]
            subjects.append({"id": subj["id"], "name": subj["name"],
                             "questions": n, "topics": topics})
        total = sum(s["questions"] for s in subjects)
        out.append({"id": exam["id"], "code": exam["code"], "name": exam["name"],
                    "questions": total, "subjects": subjects})
    return jsonify({"exams": out})


@app.get("/api/overview")
def overview():
    """Real catalogue numbers for the public landing page - nothing invented."""
    db = get_db()
    total = db.execute("SELECT COUNT(*) FROM questions").fetchone()[0]
    with_solutions = db.execute(
        "SELECT COUNT(*) FROM questions WHERE solution IS NOT NULL AND solution != ''"
    ).fetchone()[0]
    years = db.execute(
        "SELECT MIN(year) AS lo, MAX(year) AS hi FROM questions WHERE year IS NOT NULL"
    ).fetchone()
    difficulty = {str(r["difficulty"]): r["n"] for r in db.execute(
        "SELECT difficulty, COUNT(*) AS n FROM questions GROUP BY difficulty")}
    types = {r["type"]: r["n"] for r in db.execute(
        "SELECT type, COUNT(*) AS n FROM questions GROUP BY type")}
    exams = []
    for exam in db.execute("SELECT * FROM exams ORDER BY code").fetchall():
        n = db.execute("SELECT COUNT(*) FROM questions WHERE exam_id=?",
                       (exam["id"],)).fetchone()[0]
        subjects = db.execute(
            "SELECT COUNT(*) FROM subjects WHERE exam_id=?", (exam["id"],)).fetchone()[0]
        topics = db.execute(
            """SELECT COUNT(*) FROM topics t JOIN subjects s ON s.id = t.subject_id
               WHERE s.exam_id=?""", (exam["id"],)).fetchone()[0]
        exams.append({"id": exam["id"], "code": exam["code"], "name": exam["name"],
                      "questions": n, "subjects": subjects, "topics": topics})
    # One real, medium, solution-backed MCQ as the landing "try a question" demo.
    demo_row = db.execute(
        QUESTION_SELECT + """ WHERE q.type='MCQ' AND q.difficulty=2
           AND q.solution IS NOT NULL AND q.solution != ''
           ORDER BY q.year DESC, q.id LIMIT 1""").fetchone()
    return jsonify({
        "total_questions": total,
        "with_solutions": with_solutions,
        "year_min": years["lo"], "year_max": years["hi"],
        "difficulty": difficulty, "types": types,
        "exams": exams,
        "demo_question": question_dict(demo_row, include_answer=True) if demo_row else None,
    })


@app.get("/api/questions")
def questions_list():
    db = get_db()
    clauses, params = [], []
    for key, col in (("exam", "q.exam_id"), ("subject", "q.subject_id"),
                     ("topic", "q.topic_id"), ("year", "q.year"),
                     ("difficulty", "q.difficulty"), ("type", "q.type")):
        val = request.args.get(key)
        if val:
            clauses.append(f"{col}=?")
            params.append(val)
    search = request.args.get("q")
    if search:
        clauses.append("(q.text LIKE ? OR q.solution LIKE ?)")
        params += [f"%{search}%", f"%{search}%"]
    sql = QUESTION_SELECT
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY q.year DESC, q.id"
    rows = db.execute(sql, params).fetchall()
    user = current_user()
    bookmarked = set()
    if user:
        bookmarked = {r["question_id"] for r in db.execute(
            "SELECT question_id FROM bookmarks WHERE user_id=?", (user["id"],))}
    # Library browsing is guest-friendly, so solutions are included here.
    return jsonify({"questions": [question_dict(r, include_answer=True,
                                                bookmarked_ids=bookmarked)
                                  for r in rows],
                    "count": len(rows)})


@app.get("/api/questions/<int:qid>")
def question_one(qid):
    row = get_db().execute(QUESTION_SELECT + " WHERE q.id=?", (qid,)).fetchone()
    if not row:
        return jsonify({"error": "question not found"}), 404
    return jsonify({"question": question_dict(row, include_answer=True)})


# --------------------------------------------------------------------------
# API: study log + revision engine
# --------------------------------------------------------------------------
@app.post("/api/study")
@login_required
def study():
    data = request.get_json(force=True, silent=True) or {}
    topic_id = data.get("topic_id")
    db = get_db()
    if not db.execute("SELECT id FROM topics WHERE id=?", (topic_id,)).fetchone():
        return jsonify({"error": "unknown topic"}), 400
    db.execute(
        "INSERT OR IGNORE INTO study_logs(user_id, topic_id, date) VALUES (?, ?, ?)",
        (g.user["id"], topic_id, today_str()))
    db.commit()
    return jsonify({"ok": True, "date": today_str(), "topic_id": topic_id})


@app.get("/api/study/today")
@login_required
def study_today():
    rows = get_db().execute(
        """SELECT t.id, t.name, s.name AS subject FROM study_logs sl
           JOIN topics t ON t.id = sl.topic_id JOIN subjects s ON s.id = t.subject_id
           WHERE sl.user_id=? AND sl.date=? ORDER BY s.name, t.name""",
        (g.user["id"], today_str())).fetchall()
    return jsonify({"topics": [dict(r) for r in rows]})


def pick_mix(db, candidate_ids, served_ids):
    """Pick up to 5 fresh questions with an Easy/Medium/Hard mix (2/2/1)."""
    if not candidate_ids:
        return []
    marks = ",".join("?" * len(candidate_ids))
    rows = db.execute(
        f"SELECT id, difficulty FROM questions WHERE id IN ({marks})", candidate_ids).fetchall()
    by_diff = {1: [], 2: [], 3: []}
    for r in rows:
        by_diff[r["difficulty"]].append(r["id"])
    picked = []
    for diff, want in ((1, 2), (2, 2), (3, 1)):
        fresh = [i for i in by_diff[diff] if i not in served_ids]
        picked.extend(fresh[:want])
    if len(picked) < 5:  # top up from any remaining difficulty, unserved first
        rest = [i for d in (2, 1, 3) for i in by_diff[d]
                if i not in picked and i not in served_ids]
        picked.extend(rest[:5 - len(picked)])
    if len(picked) < 5:  # last resort: allow already-served questions
        rest = [i for d in (1, 2, 3) for i in by_diff[d] if i not in picked]
        picked.extend(rest[:5 - len(picked)])
    return picked[:5]


def fresh_candidates(db, user_id):
    """Questions from today's studied topics, preferring ones with no card yet."""
    topic_ids = [r["topic_id"] for r in db.execute(
        "SELECT topic_id FROM study_logs WHERE user_id=? AND date=?",
        (user_id, today_str()))]
    if not topic_ids:
        return [], []
    marks = ",".join("?" * len(topic_ids))
    rows = db.execute(
        f"SELECT id, subject_id FROM questions WHERE topic_id IN ({marks})", topic_ids).fetchall()
    subject_ids = sorted({r["subject_id"] for r in rows})
    all_ids = [r["id"] for r in rows]
    carded = {r["question_id"] for r in db.execute(
        "SELECT question_id FROM revision_cards WHERE user_id=?", (user_id,))}
    fresh = [i for i in all_ids if i not in carded]
    return (fresh if fresh else all_ids), subject_ids


def build_fresh_set(db, user_id, served_ids):
    ids, subject_ids = fresh_candidates(db, user_id)
    picked = pick_mix(db, ids, served_ids)
    if len(picked) < 5 and subject_ids:
        # Fill from the same subjects so a studied session always yields a set.
        marks = ",".join("?" * len(subject_ids))
        extra = [r["id"] for r in db.execute(
            f"SELECT id FROM questions WHERE subject_id IN ({marks})", subject_ids)]
        picked = pick_mix(db, list(dict.fromkeys(ids + extra)), served_ids)
    return picked


@app.get("/api/revision/today")
@login_required
def revision_today():
    db = get_db()
    uid = g.user["id"]
    due_rows = db.execute(
        QUESTION_SELECT + """ JOIN revision_cards rc ON rc.question_id = q.id
           WHERE rc.user_id=? AND rc.due_date<=? ORDER BY rc.due_date, q.id""",
        (uid, today_str())).fetchall()
    due = [question_dict(r, include_answer=True) for r in due_rows]

    served_row = db.execute(
        "SELECT question_ids FROM revision_served WHERE user_id=? AND date=?",
        (uid, today_str())).fetchone()
    served_ids = json.loads(served_row["question_ids"]) if served_row else []
    fresh, fresh_blocked = [], False
    if served_ids:
        marks = ",".join("?" * len(served_ids))
        rows = db.execute(
            QUESTION_SELECT + f" WHERE q.id IN ({marks})", served_ids).fetchall()
        by_id = {r["id"]: r for r in rows}
        fresh = [question_dict(by_id[i], include_answer=True)
                 for i in served_ids if i in by_id]
    else:
        picked = build_fresh_set(db, uid, set())
        if picked:
            if over_limit(g.user, "fresh_set", "fresh_sets_per_day"):
                fresh_blocked = True
            else:
                bump_usage(db, uid, "fresh_set")
                db.execute(
                    "INSERT INTO revision_served(user_id, date, question_ids) VALUES (?, ?, ?)",
                    (uid, today_str(), json.dumps(picked)))
                rows = db.execute(
                    QUESTION_SELECT + " WHERE q.id IN (%s)" % ",".join("?" * len(picked)),
                    picked).fetchall()
                by_id = {r["id"]: r for r in rows}
                fresh = [question_dict(by_id[i], include_answer=True) for i in picked]
    db.commit()
    return jsonify({"due": due, "fresh": fresh, "fresh_blocked": fresh_blocked,
                    "date": today_str()})


@app.post("/api/revision/new")
@login_required
def revision_new():
    """Request another fresh set today (plan-gated)."""
    db = get_db()
    uid = g.user["id"]
    if over_limit(g.user, "fresh_set", "fresh_sets_per_day"):
        return jsonify({"error": "free plan limit reached",
                        "detail": "Free plan allows %s fresh revision sets per day. "
                                  "Due-card reviews are unlimited. Upgrade to Pro for "
                                  "unlimited sets." %
                                  PLANS["free"]["fresh_sets_per_day"],
                        "upgrade": True}), 403
    served_row = db.execute(
        "SELECT question_ids FROM revision_served WHERE user_id=? AND date=?",
        (uid, today_str())).fetchone()
    served_ids = set(json.loads(served_row["question_ids"])) if served_row else set()
    picked = build_fresh_set(db, uid, served_ids)
    if not picked:
        return jsonify({"error": "no questions available",
                        "detail": "Study a topic first (Dashboard) so a fresh set "
                                  "can be built from it."}), 400
    bump_usage(db, uid, "fresh_set")
    all_served = list(served_ids) + [i for i in picked if i not in served_ids]
    db.execute(
        """INSERT INTO revision_served(user_id, date, question_ids) VALUES (?, ?, ?)
           ON CONFLICT(user_id, date) DO UPDATE SET question_ids=excluded.question_ids""",
        (uid, today_str(), json.dumps(all_served)))
    db.commit()
    rows = db.execute(
        QUESTION_SELECT + " WHERE q.id IN (%s)" % ",".join("?" * len(picked)),
        picked).fetchall()
    by_id = {r["id"]: r for r in rows}
    return jsonify({"fresh": [question_dict(by_id[i], include_answer=True) for i in picked]})


# --------------------------------------------------------------------------
# API: attempts, bookmarks, mistakes, stats
# --------------------------------------------------------------------------
@app.post("/api/attempt")
@login_required
def attempt():
    data = request.get_json(force=True, silent=True) or {}
    db = get_db()
    row = db.execute("SELECT * FROM questions WHERE id=?",
                     (data.get("question_id"),)).fetchone()
    if not row:
        return jsonify({"error": "unknown question"}), 400
    correct = is_correct(row, data.get("chosen"))
    db.execute(
        "INSERT INTO attempts(user_id, question_id, correct, chosen) VALUES (?, ?, ?, ?)",
        (g.user["id"], row["id"], 1 if correct else 0, str(data.get("chosen"))))
    card = update_card(db, g.user["id"], row["id"], correct)
    db.commit()
    full = db.execute(QUESTION_SELECT + " WHERE q.id=?", (row["id"],)).fetchone()
    return jsonify({"correct": correct,
                    "question": question_dict(full, include_answer=True),
                    "card": card})


@app.get("/api/bookmarks")
@login_required
def bookmarks_list():
    rows = get_db().execute(
        QUESTION_SELECT + """ JOIN bookmarks b ON b.question_id = q.id
           WHERE b.user_id=? ORDER BY b.id DESC""", (g.user["id"],)).fetchall()
    return jsonify({"questions": [question_dict(r, include_answer=True) for r in rows]})


@app.post("/api/bookmarks")
@login_required
def bookmarks_toggle():
    data = request.get_json(force=True, silent=True) or {}
    qid = data.get("question_id")
    db = get_db()
    if not db.execute("SELECT id FROM questions WHERE id=?", (qid,)).fetchone():
        return jsonify({"error": "unknown question"}), 400
    existing = db.execute(
        "SELECT id FROM bookmarks WHERE user_id=? AND question_id=?",
        (g.user["id"], qid)).fetchone()
    if existing:
        db.execute("DELETE FROM bookmarks WHERE id=?", (existing["id"],))
        state = False
    else:
        db.execute("INSERT INTO bookmarks(user_id, question_id) VALUES (?, ?)",
                   (g.user["id"], qid))
        state = True
    db.commit()
    return jsonify({"bookmarked": state, "question_id": qid})


@app.get("/api/mistakes")
@login_required
def mistakes():
    db = get_db()
    rows = db.execute(
        QUESTION_SELECT + """
           JOIN attempts a ON a.question_id = q.id AND a.user_id = ?
           WHERE a.id = (SELECT MAX(a2.id) FROM attempts a2
                         WHERE a2.user_id = a.user_id AND a2.question_id = a.question_id)
             AND a.correct = 0
           ORDER BY a.id DESC""", (g.user["id"],)).fetchall()
    cap = PLANS[g.user["plan"]]["mistakes_shown"]
    total = len(rows)
    if cap is not None:
        rows = rows[:cap]
    return jsonify({"questions": [question_dict(r, include_answer=True) for r in rows],
                    "total": total, "shown": len(rows),
                    "capped": cap is not None and total > len(rows)})


@app.get("/api/stats")
@login_required
def stats():
    db = get_db()
    uid = g.user["id"]
    totals = db.execute(
        "SELECT COUNT(*) AS n, COALESCE(SUM(correct),0) AS c FROM attempts WHERE user_id=?",
        (uid,)).fetchone()
    per_subject = db.execute(
        """SELECT s.name AS subject, e.code AS exam, COUNT(*) AS n, SUM(a.correct) AS c
           FROM attempts a JOIN questions q ON q.id = a.question_id
           JOIN subjects s ON s.id = q.subject_id JOIN exams e ON e.id = q.exam_id
           WHERE a.user_id=? GROUP BY s.id ORDER BY n DESC""", (uid,)).fetchall()
    days = {r["d"] for r in db.execute(
        "SELECT DISTINCT date(ts) AS d FROM attempts WHERE user_id=?", (uid,))}
    streak, cursor = 0, date.today()
    if cursor.isoformat() not in days:
        cursor -= timedelta(days=1)  # streak survives until end of today
    while cursor.isoformat() in days:
        streak += 1
        cursor -= timedelta(days=1)
    due = db.execute(
        "SELECT COUNT(*) FROM revision_cards WHERE user_id=? AND due_date<=?",
        (uid, today_str())).fetchone()[0]
    studied = db.execute(
        "SELECT COUNT(DISTINCT topic_id) FROM study_logs WHERE user_id=?", (uid,)).fetchone()[0]
    n, c = totals["n"], totals["c"]
    activity = []
    for back in range(6, -1, -1):
        day = date.today() - timedelta(days=back)
        row = db.execute(
            """SELECT COUNT(*) AS n, COALESCE(SUM(correct),0) AS c
               FROM attempts WHERE user_id=? AND date(ts)=?""",
            (uid, day.isoformat())).fetchone()
        activity.append({"date": day.isoformat(), "attempts": row["n"],
                         "correct": row["c"]})
    bookmarks_n = db.execute(
        "SELECT COUNT(*) FROM bookmarks WHERE user_id=?", (uid,)).fetchone()[0]
    mistakes_n = db.execute(
        """SELECT COUNT(*) FROM attempts a WHERE a.user_id=? AND a.correct=0
           AND a.id = (SELECT MAX(a2.id) FROM attempts a2
                       WHERE a2.user_id=a.user_id AND a2.question_id=a.question_id)""",
        (uid,)).fetchone()[0]
    return jsonify({
        "activity_7d": activity, "bookmarks": bookmarks_n, "mistakes": mistakes_n,
        "attempts": n, "correct": c,
        "accuracy": round(100.0 * c / n, 1) if n else None,
        "per_subject": [{"subject": r["subject"], "exam": r["exam"], "attempts": r["n"],
                         "correct": r["c"],
                         "accuracy": round(100.0 * r["c"] / r["n"], 1)} for r in per_subject],
        "streak": streak, "due_count": due, "topics_studied": studied,
        "plan": g.user["plan"],
        "usage": {"fresh_sets": usage_today(db, uid, "fresh_set"),
                  "mocks": usage_today(db, uid, "mock")},
    })


# --------------------------------------------------------------------------
# API: mock tests + plans
# --------------------------------------------------------------------------
@app.post("/api/mock")
@login_required
def mock():
    data = request.get_json(force=True, silent=True) or {}
    db = get_db()
    exam_id = data.get("exam_id")
    if not db.execute("SELECT id FROM exams WHERE id=?", (exam_id,)).fetchone():
        return jsonify({"error": "unknown exam"}), 400
    if over_limit(g.user, "mock", "mocks_per_day"):
        return jsonify({"error": "free plan limit reached",
                        "detail": "Free plan allows %s mock test per day. Upgrade to "
                                  "Pro for unlimited mocks and full-paper mode." %
                                  PLANS["free"]["mocks_per_day"],
                        "upgrade": True}), 403
    max_q = PLANS[g.user["plan"]]["mock_max_questions"]
    try:
        count = int(data.get("count") or 15)
    except (TypeError, ValueError):
        count = 15
    count = max(1, min(count, max_q))
    subject_id = data.get("subject_id")
    if subject_id:
        rows = db.execute(
            QUESTION_SELECT + " WHERE q.exam_id=? AND q.subject_id=? ORDER BY RANDOM() LIMIT ?",
            (exam_id, subject_id, count)).fetchall()
    else:
        rows = db.execute(
            QUESTION_SELECT + " WHERE q.exam_id=? ORDER BY RANDOM() LIMIT ?",
            (exam_id, count)).fetchall()
    bump_usage(db, g.user["id"], "mock")
    db.commit()
    return jsonify({
        "questions": [question_dict(r, include_answer=False) for r in rows],
        "count": len(rows), "exam_id": exam_id, "subject_id": subject_id,
        "seconds_per_question": 120,
    })


@app.post("/api/mock/submit")
@login_required
def mock_submit():
    data = request.get_json(force=True, silent=True) or {}
    items = data.get("items") or []
    db = get_db()
    review, score = [], 0
    for item in items:
        row = db.execute("SELECT * FROM questions WHERE id=?",
                         (item.get("question_id"),)).fetchone()
        if not row:
            continue
        correct = is_correct(row, item.get("chosen"))
        score += 1 if correct else 0
        db.execute(
            "INSERT INTO attempts(user_id, question_id, correct, chosen) VALUES (?, ?, ?, ?)",
            (g.user["id"], row["id"], 1 if correct else 0, str(item.get("chosen"))))
        update_card(db, g.user["id"], row["id"], correct)
        full = db.execute(QUESTION_SELECT + " WHERE q.id=?", (row["id"],)).fetchone()
        review.append({"question": question_dict(full, include_answer=True),
                       "chosen": item.get("chosen"), "correct": correct})
    db.commit()
    return jsonify({"score": score, "total": len(review), "review": review})


@app.get("/api/plans")
def plans():
    user = current_user()
    return jsonify({
        "plans": PLANS,
        "current": user["plan"] if user else None,
        "payments_live": False,
        "note": "Payments go live with the founder's Razorpay account. "
                "Pro unlocks in this build only via the local dev flag.",
    })


@app.post("/api/upgrade")
@login_required
def upgrade():
    # PAYMENT INTEGRATION POINT ------------------------------------------------
    # Production flow: the frontend collects payment via Razorpay Checkout,
    # then Razorpay calls a webhook (or the frontend posts the payment id
    # here) and this endpoint MUST verify the Razorpay signature / payment
    # status server-side before setting plan='pro'. Until the founder's
    # Razorpay keys exist, activation is deliberately impossible over HTTP
    # unless PYQVERSE_DEV_UNLOCK=1 is set for local development/testing.
    # ------------------------------------------------------------------------
    if not DEV_UNLOCK:
        return jsonify({
            "error": "payments not live yet",
            "detail": "Online payment activates with the founder's Razorpay "
                      "account. Pro cannot be activated in this build.",
        }), 402
    db = get_db()
    db.execute("UPDATE users SET plan='pro', plan_since=? WHERE id=?",
               (datetime.now(timezone.utc).isoformat(), g.user["id"]))
    db.commit()
    user = dict(db.execute("SELECT * FROM users WHERE id=?", (g.user["id"],)).fetchone())
    return jsonify({"user": public_user(user), "dev_mode": True})


# --------------------------------------------------------------------------
# Frontend (static SPA)
# --------------------------------------------------------------------------
@app.get("/")
def index():
    return send_from_directory(os.path.join(BASE_DIR, "static"), "index.html")


@app.get("/static/<path:name>")
def static_files(name):
    return send_from_directory(os.path.join(BASE_DIR, "static"), name)


@app.errorhandler(404)
def not_found(_err):
    if request.path.startswith("/api/"):
        return jsonify({"error": "not found"}), 404
    return send_from_directory(os.path.join(BASE_DIR, "static"), "index.html")


init_db()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=PORT)
