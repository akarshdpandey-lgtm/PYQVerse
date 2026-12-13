#!/usr/bin/env python3
"""Merge Hindi translations from seed/hi/<file>.json into seed/parts/<file>.json.

Each seed/hi file is a JSON list aligned index-by-index with the matching
seed/parts file; each item has question_hi / options_hi / solution_hi.
Only the _hi fields are added — answer/exam/year/subject/source and the
English text are never touched. A file is merged only if it validates
fully (same length, options count matches, non-empty Hindi question).
Progress is written to seed/hi/PROGRESS.md. Safe to re-run (resume).
"""
import glob
import json
import os
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PARTS = os.path.join(BASE, "seed", "parts")
HI = os.path.join(BASE, "seed", "hi")


def main():
    total = done = 0
    rows = []
    problems = []
    for part_path in sorted(glob.glob(os.path.join(PARTS, "*.json"))):
        name = os.path.basename(part_path)
        with open(part_path, encoding="utf-8") as fh:
            questions = json.load(fh)
        total += len(questions)
        hi_path = os.path.join(HI, name)
        merged = sum(1 for q in questions if q.get("question_hi"))
        if os.path.exists(hi_path):
            try:
                with open(hi_path, encoding="utf-8") as fh:
                    trans = json.load(fh)
            except Exception as exc:  # noqa: BLE001
                problems.append(f"{name}: hi file unreadable ({exc})")
                trans = None
            if trans is not None:
                if len(trans) != len(questions):
                    problems.append(
                        f"{name}: hi length {len(trans)} != {len(questions)}")
                else:
                    ok = True
                    for i, (q, t) in enumerate(zip(questions, trans)):
                        if not t.get("question_hi"):
                            problems.append(f"{name}[{i}]: empty question_hi")
                            ok = False
                            break
                        if len(t.get("options_hi") or []) != len(q.get("options") or []):
                            problems.append(f"{name}[{i}]: options count mismatch")
                            ok = False
                            break
                    if ok:
                        for q, t in zip(questions, trans):
                            q["question_hi"] = t["question_hi"]
                            q["options_hi"] = t["options_hi"]
                            q["solution_hi"] = t.get("solution_hi") or ""
                        with open(part_path, "w", encoding="utf-8") as fh:
                            json.dump(questions, fh, ensure_ascii=False, indent=1)
                        merged = len(questions)
        done += merged
        rows.append((name, merged, len(questions)))
    lines = [
        "# Hindi translation progress",
        "",
        f"**{done} / {total} questions Hindi me** "
        f"({done * 100 // max(total, 1)}%) — bache {total - done}",
        "",
        "| File | Hindi | Total |",
        "|---|---|---|",
    ]
    lines += [f"| {n} | {d} | {t} |" for n, d, t in rows]
    if problems:
        lines += ["", "## Problems", ""] + [f"- {p}" for p in problems]
    os.makedirs(HI, exist_ok=True)
    with open(os.path.join(HI, "PROGRESS.md"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")
    print(f"Hindi: {done}/{total} (bache {total - done})")
    for p in problems:
        print("PROBLEM:", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
