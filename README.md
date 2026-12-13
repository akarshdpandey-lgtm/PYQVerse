# PYQVerse — PYQ Revision for GATE, JEE Main & NEET

A full-stack revision app built around how aspirants actually study:

1. **Study a topic** (from a book, class or video) and mark it on the dashboard.
2. **Get 5 previous-year questions on it** — an Easy/Medium/Hard mix — as today's
   revision set, each with a full solution.
3. **Spaced repetition does the rest**: correct answers push the next review out
   (1 → 3 → 7 → 16… days); misses come back tomorrow. Due reviews are unlimited.
4. Plus a complete **PYQ library with solutions**, **timed mock tests**, a
   **mistakes notebook**, **bookmarks**, **streaks and per-subject stats**.

## Stack

- **Backend:** Python 3 + Flask, SQLite via the stdlib `sqlite3` module — no ORM,
  no external services. Auth is email + password (PBKDF2-HMAC-SHA256) with
  HMAC-signed bearer tokens.
- **Frontend:** framework-free HTML/CSS/JS single-page app in `static/`,
  mobile-first, light theme. Served by the same Flask process.
- **Production:** gunicorn (see `Procfile`).

## Run it locally

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
python3 app.py            # http://127.0.0.1:5000  (PORT env overrides)
```

`python3 app.py` is the only command you need day-to-day: if the system Python
lacks Flask, `app.py` re-executes itself inside `.venv`. The SQLite database
(`pyqverse.db`, override with `PYQVERSE_DB`) is created and seeded from
`seed/questions.json` automatically on first run.

## Tests

```bash
.venv/bin/python tests/api_test.py   # boots a throwaway server + DB, 44 checks
node --check static/app.js           # frontend syntax
```

## What's inside

| Area | Where |
|---|---|
| API server, auth, revision engine (SM-2-lite), plan gating | `app.py` |
| SPA (Dashboard, Revision, Library, Mock, Mistakes, Bookmarks, Stats, Pricing) | `static/` |
| Seed question bank (merged) | `seed/questions.json` |
| Seed bank per-exam source chunks | `seed/parts/*.json` |
| Paper importer | `scripts/import_questions.py` |
| API test suite | `tests/api_test.py` |

### API summary

`POST /api/register`, `POST /api/login`, `GET /api/me` ·
`GET /api/exams` (exam → subject → topic tree with counts) ·
`GET /api/questions` (filters: exam, subject, topic, year, difficulty, type, `q` text search) ·
`POST /api/study` (mark a topic studied today) ·
`GET /api/revision/today` (due cards + today's fresh 5) ·
`POST /api/revision/new` (another fresh set, plan-gated) ·
`POST /api/attempt` (records result, reschedules the card, returns solution) ·
`GET/POST /api/bookmarks` (toggle) · `GET /api/mistakes` (latest attempt wrong) ·
`GET /api/stats` (accuracy, per-subject, streak, due count) ·
`POST /api/mock` + `POST /api/mock/submit` (timed set, graded, feeds revision) ·
`GET /api/plans`, `POST /api/upgrade`.

## Plans & monetisation

| | Free | Pro — ₹199/month |
|---|---|---|
| PYQ library with solutions | Full | Full |
| Fresh revision sets / day | 2 | Unlimited |
| Due-card reviews | Unlimited | Unlimited |
| Mock tests / day | 1 (≤15 questions) | Unlimited (≤100 questions) |
| Full-paper mode (65 Qs) | — | Yes |
| Mistakes notebook | Latest 20 | Complete |

The limits are enforced **server-side** (per-user daily counters), not hidden in
the UI.

**How the money flow will work:** the single integration point is
`POST /api/upgrade` in `app.py` (marked `PAYMENT INTEGRATION POINT`). Today it
deliberately returns `402 payments not live yet`, because activation must only
ever happen after a verified payment:

1. Add the founder's **Razorpay** keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`)
   as environment variables.
2. Frontend opens Razorpay Checkout for ₹199; on success it posts the
   `razorpay_payment_id` + signature to `/api/upgrade`.
3. The endpoint verifies the signature (HMAC of `order_id|payment_id`) with the
   key secret — or confirms via a Razorpay webhook — and only then sets
   `users.plan = 'pro'`. Add a matching downgrade on subscription cancellation
   webhook events.

For local development/testing only, `PYQVERSE_DEV_UNLOCK=1` lets `/api/upgrade`
activate Pro without payment. **Never set it in production** (render.yaml pins
it to `"0"`).

## Growing the question bank

The bank ships as a **curated set of 1,761 verified PYQs** (GATE EC 471,
GATE CS 440, JEE Main 421, NEET 429; papers 2012–2026) — real previous-year questions with checked
answers and short solutions. It is *not* "every question on the internet", and
the app never claims that. It grows paper-by-paper:

1. Transcribe one official paper into the JSON format documented at the top of
   `scripts/import_questions.py`, verifying every answer against the official
   answer key.
2. Run `python3 scripts/import_questions.py paper.json` — new exams, subjects
   and topics are created automatically; duplicates (same exam + question text)
   are skipped, so imports are safe to re-run.

## Deploying to Render

`render.yaml` defines the web service (build: `pip install -r requirements.txt`,
start: gunicorn). Two honest caveats:

- **SQLite storage:** the database file lives on the instance disk. Render's
  free tier has an ephemeral filesystem — attach a persistent disk and set
  `PYQVERSE_DB=/var/data/pyqverse.db`, or migrate to Postgres before real
  signups, or user data will reset on deploys.
- Set a strong `PYQVERSE_SECRET` (render.yaml generates one) — it signs the
  login tokens.

## Honest scope notes

- Seed questions are well-known PYQs reproduced for practice; per-question
  `source` fields name the exam and year. Verify rights/licensing before
  commercial launch in your jurisdiction.
- NAT answers are graded with a small tolerance (±0.02 absolute or 1% relative),
  matching how aspirants round intermediate steps.
- The frontend is a functional product UI, not a marketing site — no landing
  page, no analytics, no email verification or password reset yet (add before
  public launch).
