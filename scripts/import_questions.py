#!/usr/bin/env python3
"""
Import questions into the PYQVerse database from a JSON file.

Usage:
    python3 scripts/import_questions.py path/to/questions.json [--db path/to/pyqverse.db]

Input format: a JSON array of objects -
{
  "exam": "GATE-EC",            // exam code; new codes are created on the fly
  "subject": "Networks",
  "topic": "Network Theorems & Analysis",
  "year": 2019,                 // PYQ year (int)
  "type": "MCQ",                // "MCQ" or "NAT"
  "question": "Question text (plain text math, e.g. x^2, sqrt(2))",
  "options": ["A", "B", "C", "D"],   // MCQ only; null for NAT
  "answer": 1,                  // MCQ: 0-based option index. NAT: numeric value
  "difficulty": 2,              // 1=Easy 2=Medium 3=Hard
  "solution": "Why the answer is correct (2-4 lines).",
  "source": "GATE EC 2019 Set 1"
}

Duplicates (same exam + identical question text) are skipped, so re-running
an import after adding questions to a file is safe. This is the supported way
to ingest official papers exam-by-exam: transcribe one paper into the format
above (verify every answer against the official answer key), then import it.
"""
import argparse
import json
import os
import sqlite3
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import app as pyqverse  # noqa: E402  (reuses EXAM_NAMES + schema)


def main():
    parser = argparse.ArgumentParser(description="Import PYQVerse questions from JSON")
    parser.add_argument("file", help="JSON file with an array of question objects")
    parser.add_argument("--db", default=pyqverse.DB_PATH, help="SQLite database path")
    args = parser.parse_args()

    with open(args.file, encoding="utf-8") as fh:
        items = json.load(fh)
    if not isinstance(items, list):
        raise SystemExit("Input must be a JSON array of question objects")

    db = sqlite3.connect(args.db)
    db.executescript(pyqverse.SCHEMA)
    added = skipped = 0
    for it in items:
        for key in ("exam", "subject", "topic", "question", "answer"):
            if key not in it:
                raise SystemExit(f"Missing required field {key!r} in item: {it!r:.120}")
        code = it["exam"]
        dupe = db.execute(
            """SELECT q.id FROM questions q JOIN exams e ON e.id=q.exam_id
               WHERE e.code=? AND q.text=?""", (code, it["question"])).fetchone()
        if dupe:
            skipped += 1
            continue
        db.execute("INSERT OR IGNORE INTO exams(code, name) VALUES (?, ?)",
                   (code, pyqverse.EXAM_NAMES.get(code, code)))
        exam_id = db.execute("SELECT id FROM exams WHERE code=?", (code,)).fetchone()[0]
        db.execute("INSERT OR IGNORE INTO subjects(exam_id, name) VALUES (?, ?)",
                   (exam_id, it["subject"]))
        subject_id = db.execute(
            "SELECT id FROM subjects WHERE exam_id=? AND name=?",
            (exam_id, it["subject"])).fetchone()[0]
        db.execute("INSERT OR IGNORE INTO topics(subject_id, name) VALUES (?, ?)",
                   (subject_id, it["topic"]))
        topic_id = db.execute(
            "SELECT id FROM topics WHERE subject_id=? AND name=?",
            (subject_id, it["topic"])).fetchone()[0]
        options = it.get("options")
        qtype = it.get("type", "MCQ")
        if qtype == "MCQ" and (not isinstance(options, list) or len(options) < 2):
            raise SystemExit(f"MCQ needs an options list: {it['question'][:80]!r}")
        db.execute(
            """INSERT INTO questions(exam_id, subject_id, topic_id, year, type, text,
               options, answer, solution, difficulty, source)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (exam_id, subject_id, topic_id, it.get("year"), qtype, it["question"],
             json.dumps(options) if options is not None else None,
             str(it["answer"]), it.get("solution", ""), int(it.get("difficulty", 2)),
             it.get("source", "")))
        added += 1
    db.commit()
    total = db.execute("SELECT COUNT(*) FROM questions").fetchone()[0]
    print(f"Imported {added}, skipped {skipped} duplicates. Bank now holds {total} questions.")
    db.close()


if __name__ == "__main__":
    main()
