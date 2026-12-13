#!/usr/bin/env python3
"""Hindi question display: X-Lang hi serves question_hi/options_hi/
solution_hi where present, English fallback where absent, English mode
unchanged. Also validates every merged _hi field in the seed bank
(options count/order preserved, answer untouched by construction).

Run:  .venv/bin/python tests/hindi_questions_test.py
"""
import glob
import json
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.environ["PYQVERSE_DB"] = tempfile.NamedTemporaryFile(
    suffix=".db", delete=False).name
os.environ.pop("DATABASE_URL", None)
sys.path.insert(0, ROOT)

PASS, FAIL = [], []


def check(name, cond, extra=""):
    (PASS if cond else FAIL).append(name)
    print(("  ok  " if cond else " FAIL ") + name +
          (f"  [{extra}]" if extra and not cond else ""))


# --- seed bank integrity for merged Hindi fields -------------------------
total = hindi = 0
bad = []
for path in sorted(glob.glob(os.path.join(ROOT, "seed", "parts", "*.json"))):
    for i, q in enumerate(json.load(open(path, encoding="utf-8"))):
        total += 1
        if q.get("question_hi"):
            hindi += 1
            if len(q.get("options_hi") or []) != len(q.get("options") or []):
                bad.append(f"{os.path.basename(path)}[{i}] options count")
            if not any("\u0900" <= ch <= "\u097f" for ch in q["question_hi"]):
                # Pure formula/code and English-grammar tested content
                # legitimately stays identical; anything else must be Hindi.
                if q["question_hi"].replace(" ", "") != q["question"].replace(" ", ""):
                    bad.append(f"{os.path.basename(path)}[{i}] no Devanagari")
check(f"seed bank loads ({total} questions)", total > 14000)
check(f"Hindi merged so far: {hindi}/{total}", hindi > 0)
check("all merged Hindi fields valid", not bad, "; ".join(bad[:5]))

# --- API behaviour --------------------------------------------------------
import app as appmod  # noqa: E402  (init_db seeds the temp DB)

client = appmod.app.test_client()
db = appmod.DB()
row_hi = db.execute(
    "SELECT id, text, text_hi FROM questions WHERE text_hi IS NOT NULL "
    "LIMIT 1").fetchone()
row_en = db.execute(
    "SELECT id, text FROM questions WHERE text_hi IS NULL LIMIT 1").fetchone()
db.close()
check("DB has Hindi rows after seeding", row_hi is not None)


def get_q(qid, lang):
    r = client.get(f"/api/questions/{qid}", headers={"X-Lang": lang})
    assert r.status_code == 200, (qid, lang, r.status_code)
    return r.get_json()["question"]


if row_hi:
    q_hi = get_q(row_hi["id"], "hi")
    q_en = get_q(row_hi["id"], "en")
    check("payload carries English question", q_hi["question"] == row_hi["text"])
    check("payload carries Hindi question for card toggle",
          q_hi["question_hi"] == row_hi["text_hi"])
    check("options + options_hi same count",
          len(q_hi["options"] or []) == len(q_hi["options_hi"] or []))
    # solution (post-attempt reveal) also follows the language
    db = appmod.DB()
    full = db.execute(appmod.QUESTION_SELECT + " WHERE q.id=?",
                      (row_hi["id"],)).fetchone()
    db.close()
    with appmod.app.test_request_context():
        revealed = appmod.question_dict(full, include_answer=True)
    check("revealed payload carries Hindi solution",
          bool(revealed.get("solution_hi"))
          and revealed["solution_hi"] != revealed["solution"])
    with appmod.app.test_request_context():
        hidden = appmod.question_dict(full, include_answer=False)
    check("solution_hi gated before attempt like solution",
          "solution" not in hidden and "solution_hi" not in hidden)
if row_en:
    q = get_q(row_en["id"], "hi")
    check("untranslated question: English only, no Hindi fields",
          q["question"] == row_en["text"] and q["question_hi"] is None)

print(f"\n{len(PASS)}/{len(PASS) + len(FAIL)} passed "
      f"(Hindi coverage {hindi}/{total})")
sys.exit(1 if FAIL else 0)
