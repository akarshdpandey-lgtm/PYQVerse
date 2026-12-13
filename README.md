# PYQVerse — PYQ Revision for 65 Indian Exams (GATE · JEE · NEET · UPSC · SSC · Banking · State PSC & more)

A full-stack revision app built around how aspirants actually study:

1. **Study a topic** (from a book, class or video) and mark it on the dashboard.
2. **Get 5 previous-year questions on it** — an Easy/Medium/Hard mix — as today's
   revision set, each with a full solution.
3. **Spaced repetition does the rest**: correct answers push the next review out
   (1 → 3 → 7 → 16… days); misses come back tomorrow. Due reviews are unlimited.
4. Plus **chapter-wise PYQ practice** with per-chapter progress, a **daily
   challenge + daily goal + streak**, **mock and custom tests** (choose
   chapters/difficulty/count/time) with **subject/chapter score analysis**,
   **390 topic flashcards**, **101 short notes** (printable), **previous-year
   paper mode** with **topic weightage**, **study planner + Pomodoro**,
   question **diagrams**, Hindi/English UI toggle, **notebooks** for saved questions, a **mistakes
   notebook**, and a complete **PYQ library with solutions**.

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
.venv/bin/python tests/api_test.py       # core flows, 50 checks
.venv/bin/python tests/features_test.py  # chapters/daily/custom/notebooks/flashcards/analysis/auth
.venv/bin/python tests/gating_categories_test.py  # solution gating + exam categories
.venv/bin/python tests/competitor_features_test.py  # notes/papers/weightage/planner/diagrams
.venv/bin/python tests/otp_login_test.py  # email OTP login (raw flow)
.venv/bin/python tests/admin_alert_test.py  # admin alert email (500/DB/OTP-fail/login-spike, 30-min dedupe)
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

`POST /api/register` (name+email -> OTP step), `POST /api/register/verify-otp`,
`GET /api/register/captcha` (free math captcha), `POST /api/register/set-password` (password + confirm + captcha -> verified account + welcome email, NO token - then login page),
`POST /api/register/resend-otp`, `POST /api/login` (email+password, direct;
one-time OTP only for legacy unverified accounts via
`POST /api/login/verify-otp` + `POST /api/login/resend-otp`), `GET /api/me` ·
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

Right now **everything is free** — the pricing page shows no paid plan at
all. A single paid plan exists in the backend only (dormant, not shown in
the UI): Pro, with everything unlimited (revision sets, mocks and custom
tests up to 100 questions, full-paper mode, all flashcards and short notes,
complete mistakes notebook, unlimited planner, full score analysis). The
Free-plan caps below apply to guests (preview) and would apply to logged-in
users only if payments are ever switched on:

| | Free caps (guest preview) | Pro (dormant backend plan) |
|---|---|---|
| PYQ library with solutions | Full | Full |
| Daily challenge, goal & streak | Yes | Yes |
| Fresh revision sets / day | 2 | Unlimited |
| Due-card reviews | Unlimited | Unlimited |
| Mock tests / day | 1 (≤15 questions) | Unlimited (≤100 questions) |
| Custom tests / day | 2 (≤15 questions) | Unlimited (≤100 questions) |
| Full-paper mode | First 15 Qs | Full paper |
| Mistakes notebook | Latest 20 | Complete |
| Formula flashcards | 60 cards | All |
| Short notes | 15 notes | All |
| Study planner | 10 tasks | Unlimited |
| Score analysis | Basic | Full (weak chapters, time/Q) |

The limits are enforced **server-side** (per-user daily counters), not hidden in
the UI.

**Launch strategy - sab free pehle:** every logged-in user gets full
unlimited limits (no paywall) and the pricing page simply says everything
is free. The dormant backend payment flow switches on with
`PAYMENTS_ENABLED=1` (see `PAYMENTS-SETUP.md`) only when the founder
decides; the admin page (`#/admin`) shows the registered-user count.

**How the money flow works (once enabled):** simple UPI QR + UTR, no
gateway/commission. `POST /api/payments/orders` creates an order with the
amount fixed server-side from the plan and returns
a UPI QR; the user pays any UPI app and submits the UTR
(`POST /api/payments/orders/<ref>/utr`, duplicate UTRs rejected); the admin
(`ADMIN_EMAIL`) approves/rejects at `#/admin`, and approval activates the
plan for 30 days (`users.plan_until`, auto-expires). `POST /api/upgrade`
remains a locked legacy endpoint (402) outside local dev.

For local development/testing only, `PYQVERSE_DEV_UNLOCK=1` lets `/api/upgrade`
activate a paid plan without payment. **Never set it in production** (render.yaml pins
it to `"0"`).

## Growing the question bank

The bank ships as a **curated set of 14,185 questions across 65 Indian
exams** (GATE branches, JEE, NEET, UPSC, SSC, Railway, Banking, Police &
Defence, State PSCs, teaching, boards and more; papers 1988–2026). Most are
real previous-year questions with answers checked against official keys and
short solutions. Honest exceptions, each labelled in its `source`: where an
exam's official paper is not released (banking, some police/defence) items
are memory-based reconstructions, and some quant/reasoning sets include
number-variant practice questions in the same pattern. It is *not* "every
question on the internet", and the app never claims that. It grows
paper-by-paper:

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
- **Signup OTP needs SMTP.** Signup = name + email, then a 6-digit OTP
  emailed to the user (10-minute expiry, hashed at rest, max 5 attempts),
  verify, set password + confirm password (live same check) + free math
  captcha; the account is created email-verified, a welcome email
  ("PYQVerse account ban gaya") is sent, and the login page opens.
  Login after that is email + password, direct — no OTP
  every time (a legacy unverified account verifies once via OTP at login).
  The OTP email is deliberately plain for deliverability: From name
  "PYQVerse", subject "Your PYQVerse verification code", plain text +
  simple HTML, no links. Without SMTP
  the API honestly returns 503 ("email service setup ho rahi hai") instead
  of faking success. Set these env vars on Render:
  - Gmail (quickest): enable 2-Step Verification on the Google account,
    create an **App Password** (Google Account → Security → App passwords),
    then `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`,
    `SMTP_USER=<gmail address>`, `SMTP_PASS=<16-char app password>`,
    `SMTP_FROM=PYQVerse <gmail address>`.
  - Or a free transactional SMTP (Resend/Brevo): verify a sender/domain
    there, then use their SMTP host/port/user/pass in the same vars.
  - **Preferred on Render free (SMTP ports blocked): Brevo HTTPS API.**
    Set `BREVO_API_KEY` (Brevo > SMTP & API > API keys) and keep
    `SMTP_FROM=PYQVerse <verified sender>`. OTP, welcome and reset
    emails then go via `https://api.brevo.com/v3/smtp/email`; SMTP
    vars remain only as fallback when no API key is set.
  - **Admin alert email:** server errors (500), database errors, OTP
    email failures and login-failure spikes (10 fails / 5 min) mail
    `akarshdpandey@gmail.com` immediately (override with
    `ADMIN_ALERT_EMAIL`) via the same Brevo/SMTP route, subject
    `PYQVerse alert: <problem>`, with IST time, endpoint and short
    detail. Same problem alerts at most once per 30 minutes; alert
    delivery failure only logs, never crashes the app, and users never
    see alert details.
  Google Sign-In code exists but is hidden: `GOOGLE_LOGIN_ENABLED=0`
  (default). Set it to `1` plus `GOOGLE_CLIENT_ID` to bring it back.

## Database backups (do not skip)

User accounts, attempts, notebooks and payment records live only in the
production Postgres (`DATABASE_URL`). Render's free Postgres **expires after
30 days**, and if `DATABASE_URL` is ever unset the app falls back to an
ephemeral SQLite file in `/tmp` — one wrong env change can wipe every
account. Backups are therefore not optional once real users sign up
(SECURITY-AUDIT.md L15).

**Recommended setup:**

1. Move production data to a database that does not expire — e.g. a Neon
   (or Supabase) project, or a paid Render Postgres — and paste its
   connection string as `DATABASE_URL` on Render. For external hosts make
   sure the URL carries `sslmode=require`.
2. Turn on the provider's own backups / point-in-time restore if the plan
   offers it (Neon keeps a restore window on paid plans).
3. **Plus** take an independent scheduled dump you control, so a provider
   problem cannot take the only copy with it. Daily is enough at this
   scale; keep at least the last 14 dumps, stored outside the database
   provider (e.g. a private object-storage bucket or a private repo —
   **never** a public one: the dump contains emails, names, attempt
   history and payment UTRs).

```bash
# Daily dump (run from cron / a scheduled job, with the production URL):
pg_dump "$DATABASE_URL" --format=custom --no-owner \
  --file="pyqverse-$(date +%F).dump"

# Restore into a scratch database (never test-restore over production):
createdb pyqverse_restore_test
pg_restore --dbname=pyqverse_restore_test --no-owner --clean --if-exists \
  pyqverse-YYYY-MM-DD.dump
```

**Restore test (monthly, and after any schema change):** restore the latest
dump into a scratch database as above, point a local instance at it
(`DATABASE_URL=postgresql://.../pyqverse_restore_test python3 app.py`),
log in with a test account, and confirm counts look sane
(`SELECT count(*) FROM users;` etc.). A backup that has never been
restored is a hope, not a backup — record the date of each successful
restore test here or in your ops notes.

## Honest scope notes

- Seed questions are well-known PYQs reproduced for practice; per-question
  `source` fields name the exam and year. Verify rights/licensing before
  commercial launch in your jurisdiction.
- NAT answers are graded with a small tolerance (±0.02 absolute or 1% relative),
  matching how aspirants round intermediate steps.
- The frontend is a functional product UI, not a marketing site — no landing
  page, no analytics, signup is name + email + email OTP + password/confirm + math captcha, then login page; login is email + password direct; password reset via emailed link.
