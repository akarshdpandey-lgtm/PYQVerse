# PYQVerse Security Audit Report

**Date:** 13 December 2026
**Fix status:** Saare findings fix kiye gaye 13 Dec 2026 (har heading par FIXED mark hai). Regression test: `tests/security_test.py`. Kuch findings intentional design par mitigated hain (L11 early-access free, L13 manual UTR verification, L1 captcha speed-bump + OTP asli gate) — details final report me.
**Scope:** `app.py` (4,282 lines, Flask), `static/` (app.js, index.html, style.css, sw.js), database layer (SQLite/Postgres), `requirements.txt`, `render.yaml`. Sirf apna app audit hua, koi external attack nahi.
**Method:** Code review + local server par live attack tests (alag ports, temp DBs, `PYQVERSE_DEV_OTP=1`). Production DB touch nahi hua. Code change nahi kiya gaya — sirf report hai.
**Tests performed:** SQL injection (login/search/filter/order), LIKE wildcard, stored XSS (name/notebook/planner/leaderboard), token tampering (uid/exp/version/signature), token-type confusion, OTP brute-force (sequential + 30 parallel), captcha reuse (sequential + parallel), weak passwords, email validation (11 cases), account enumeration, timing comparison, rate-limit + X-Forwarded-For rotation, password spraying, email-bombing surface, CSRF/CORS preflight, open redirect, reset-link host poisoning, reset-token reuse + session revocation, IDOR (2 users, notebooks/planner/mock/payment), plan-gating bypass (payments ON karke), solution leak (guest/mock/mistakes/flashcards/notes), admin endpoints bina auth, path traversal (10 variants), headers, oversized request.

## Summary

| Severity | Count |
|---|---|
| Critical | **0** |
| High | **2** |
| Medium | **14** |
| Low | **18** |

**Bottom line:** App ka security base solid hai — password hashing, OTP design, token signing, SQL parameterization, XSS escaping, IDOR protection, admin auth aur payment activation sab sahi hain. Koi Critical nahi mila. Do High issues deploy se pehle fix karne layak hain: rate-limit bypass (X-Forwarded-For) aur password-reset link host poisoning. Medium issues me sabse important plan-gating bypass hain (payments ON karne se pehle fix karo, warna Pro bechna bekaar) aur solution-harvest paths (leaderboard/mock integrity).

---

## HIGH findings

### H1. `X-Forwarded-For` blind trust → saari rate limits bypass + email bombing — **FIXED**
- **Where:** `app.py:722-724` — `client_ip()` pehla `X-Forwarded-For` entry bina verify kiye leta hai. Saare rate-limit buckets isi par hain: login (`app.py:1840`, 10/min), register (1686), OTP verify/resend, forgot (4118), captcha (1677), guest (2100), payments.
- **Exploit (verified):** Same IP se 12 login attempts → 11th par 429. Har request me fake `X-Forwarded-For` rotate karke 12 attempts → sab 401, koi 429 nahi. Same email par XFF rotate karke 8 register + 8 forgot → sab 200 (production me har ek asli email bhejega — victim ke inbox me OTP/reset email bombing, Brevo 300/day quota burn). Register/forgot par per-email cap hai hi nahi, sirf per-IP hai.
- **Caveat:** Render proxy incoming XFF strip/replace karta hai ya append, is par production impact nirbhar hai. Typical proxy append karta hai, tab pehla entry attacker-controlled rehta hai. OTP ke 5-attempt cap aur PBKDF2 cost kuch bachaav hai, lekin login brute-force aur email bombing khule hain.
- **Fix:** Werkzeug `ProxyFix(app.wsgi_app, x_for=1)` lagao (Render ke ek proxy hop ke hisaab se) aur `request.remote_addr` use karo; ya XFF ka **last** entry lo. Saath me register/forgot/OTP-issue par **per-email** cap (jaise 3/hour/email), IP se independent.

### H2. Password-reset link Host-header poisoning (conditional) — **FIXED**
- **Where:** `app.py:4137` — `base = APP_BASE_URL or request.host_url`, aur `render.yaml` me `APP_BASE_URL` set hi nahi hai. App koi `TRUSTED_HOSTS` bhi nahi lagata.
- **Exploit (verified locally):** Attacker victim ke email par `POST /api/forgot-password` bhejta hai `Host: evil.example` ke saath → victim ko asli email aata hai lekin reset link `https://evil.example/#/reset?token=<real>` hota hai. Victim click kare to evil site ka JS `location.hash` se token padh kar khud password reset kar sakta hai — full account takeover. Local test me `dev_reset_link: http://evil.example/#/reset?token=...` mila.
- **Caveat:** Render edge unknown Host header reject kare to production me exploit ruk sakta hai — isliye conditional. Custom domain/proxy setup me ye classic takeover hai.
- **Fix:** Production me `APP_BASE_URL` mandatory karo (unset ho to forgot endpoint 503 de, email bhejo hi mat), `request.host_url` fallback hatao, `render.yaml` me `APP_BASE_URL` add karo.

---

## MEDIUM findings

### M1. Password spraying par koi global cap nahi + weak password policy — **FIXED**
- **Where:** Login bucket sirf `ip:email` hai (`app.py:1840`); password policy `app.py:1355-1361` — sirf 8+ chars aur 8 common passwords ki blocklist. Login/forgot par captcha nahi.
- **Exploit (verified):** Ek hi IP se 15 alag emails par 1-1 common password → sab 401, koi 429 nahi. `123456789` accept hua aur account ban gaya; `qwertyui`, `abcd1234` bhi chalenge.
- **Fix:** Per-IP global login cap (jaise 50/min sab emails milakar), badi common-password blocklist (top-10k), kuch failed attempts ke baad captcha.

### M2. Account enumeration (register / resend / forgot) — **FIXED** (register par founder decision 13 Dec 2026: existing email par saaf "Account already exists" + Sign in/Forgot password dikhega, OTP nahi jayega; resend/forgot generic hi rahe)
- **Where:** `app.py:1701-1702` register par existing email → 409 "Email already registered" (verified). `app.py:1719-1720` resend-otp par pending signup na ho → alag error. `app.py:4144-4145` forgot-password generic rakhne ki koshish hai, lekin SMTP unset/fail ho to existing email par detail badal jata hai (verified: existing → "Password-reset email is not configured…", non-existing → "If that email has an account…"). SMTP chalne par bhi synchronous email-send se timing difference rahega. Login enumeration nahi hai (unknown email aur wrong password ek hi error + dummy PBKDF2 burn, timing barabar verified).
- **Fix:** Register par generic response, forgot me hamesha ek hi detail + email async bhejo. Ya tradeoff consciously accept karo (bahut si badi sites register par ye batati hain).

### M3. OTP attempts aur captcha consume non-atomic (race condition) — **FIXED**
- **Where:** `app.py:1761-1765` (signup OTP), `1926-1928` (login OTP), `1539-1544` (captcha) — pehle `attempts`/`used` read, phir alag UPDATE.
- **Exploit (verified):** 30 parallel wrong OTP guesses → duplicate "2 attempt(s) remaining" ×4, "3 remaining" ×3 — matlab 5 se zyada guesses evaluate hue. Ek hi captcha 8 parallel set-password me **do baar** accept hua.
- **Caveat:** Current `render.yaml` me gunicorn `--workers 1` sync hai, requests serialize hoti hain — production me abhi exploit mushkil. Threads/workers badhate hi live ho jayega.
- **Fix:** Atomic conditional update: `UPDATE ... SET attempts=attempts+1 WHERE email=? AND attempts<5` + rowcount check; captcha ke liye `UPDATE captchas SET used=1 WHERE id=? AND used=0`.

### M4. Session token: 30 din, localStorage, server-side revocation nahi — **FIXED**
- **Where:** `app.py:1101-1103` (30-day expiry), `static/app.js:10, 3067, 3450` token `localStorage` me, logout sirf client-side copy delete karta hai (`app.js:1252-1254`; `/api/logout` hai hi nahi — verified 404). Change-password endpoint bhi nahi.
- **Risk:** Token chori (XSS, shared computer, malicious extension) = 30 din full impersonation. Revoke ka ek hi tareeka password reset hai (`token_version` bump, `app.py:4185`). Achhi baat: CSP `script-src 'self'` (no unsafe-inline/eval) XSS mushkil banata hai, `esc()` consistently laga hai.
- **Fix:** Token `HttpOnly; Secure; SameSite=Lax` cookie me rakho (phir CSRF ke liye SameSite + custom header), ya expiry 7 din + refresh rotation + server-side session table. Kam se kam "logout everywhere" (`token_version+1`) endpoint do.

### M5. Rate limiter in-memory unbounded + PBKDF2 CPU DoS — **FIXED**
- **Where:** `app.py:704-718` — `_RATE` dict kabhi purge nahi hota; spoofed XFF/email se lakhon bucket keys bana kar memory bhari ja sakti hai. Restart par reset, multi-worker me per-process.
- **Risk:** Har unauthenticated login attempt ~600k PBKDF2 iterations khata hai (locally ~370-490ms measured) aur production me single sync worker hai — kuch parallel login requests poori site slow/block kar sakte hain.
- **Fix:** Bucket expiry cleanup + size cap, ya DB/Redis-backed limiter; login par global concurrency/rate cap.

### M6. Guest attempt se kisi bhi question ka solution + mock/leaderboard cheating — **FIXED**
- **Where:** `app.py:2096-2111` (`/api/guest/attempt`), rate limit 60/min/IP (`app.py:2100`).
- **Exploit (verified):** Bina login, kisi bhi `question_id` par `chosen:0` bhejo → sahi `answer` + poora `solution` mil gaya. Sirf demo question tak limited nahi. Isse: (a) poora 14,185-question bank harvest (60/min/IP, IP rotate karke tez), (b) active mock/custom/paper ke dauraan har question ka answer dekh kar perfect score, (c) pehle guest se solution dekho, phir logged-in attempt karke leaderboard points/streak farm — "first attempt" rule (`app.py:2622`) nahi rokta kyunki guest reveal record hi nahi hota.
- **Fix:** Guest attempt sirf demo question tak restrict karo, ya login required karo; active test session ke questions ka solution reveal block karo; rate limit kam karo.

### M7. Flashcards/Notes cap filter-wise bypass (poora content free me) — **FIXED**
- **Where:** `app.py:3679-3724` (flashcards), `app.py:3749-3771` (notes) — cap filter ke **baad** lagta hai.
- **Exploit (verified, payments ON, free user):** Unfiltered flashcards 60/390 capped, lekin deck-wise filter karke **316/390 unique cards** harvest. Notes unfiltered 15/101, sirf exam filter se **100/101 notes** mil gaye.
- **Fix:** Free preview ek fixed global set rakho, filter usi set ke andar lagao; ya entitlement server-side IDs se enforce karo.

### M8. Mistakes cap + full-analysis gating bypass via `/api/mistakes/topic/<id>` — **FIXED**
- **Where:** `app.py:2540-2610`; `app.py:2455` (`/api/mistakes/analysis` me `full_analysis` check hi nahi).
- **Exploit (verified):** Free user ke 30 wrong attempts par `/api/mistakes` 20/30 dikhaya (cap sahi), lekin topic-wise iterate karke **30 ke 30 revision points solutions ke saath** mil gaye. Bina attempt kiye bhi kisi bhi topic_id par notes (6) + flashcards (12) milte hain — pehle 120 topics se 10 notes + 53 cards harvest (total 5,711 topics). `/api/mistakes/analysis` free user ko poora weak-topic breakdown deta hai jabki `/api/analysis` sahi se `basic` deta hai.
- **Fix:** `mistakes/topic` par plan cap/full_analysis gate; notes/cards sirf attempted topics ya global preview set se.

### M9. Mock submit me bina attempt kiye saare solutions — **FIXED**
- **Where:** `app.py:2883-2942` — review me har served question `include_answer=True` ke saath, attempted ho ya na ho.
- **Exploit (verified):** 15-question mock me sirf 1 unattempted item submit kiya → review me **15/15 answers+solutions**, score 0/15. Resubmit block hai (409), lekin ek session = poora solution set bina jawab diye.
- **Fix:** Review me solution sirf attempted questions ke liye, ya submit par minimum attempts enforce karo.

### M10. CSP apne hi inline scripts ko block karta hai (PWA register nahi hota) — **FIXED**
- **Where:** `app.py:684-688` CSP `script-src 'self' https://accounts.google.com` (unsafe-inline nahi — security ke liye sahi), lekin `static/index.html:16-17` (lang/theme pre-paint) aur `index.html:71-75` (service-worker registration) inline scripts hain.
- **Risk:** Browser teeno ko block karega — theme/lang flash hoga aur **service worker kabhi register nahi hoga**, PWA offline/install production me chup-chaap toota hai.
- **Fix:** Inline scripts external file (`/static/boot.js`) me le jao, ya SHA-256 hash CSP me add karo. `unsafe-inline` mat add karna.

### M11. HSTS aur baaki headers gayab; API par Cache-Control nahi — **FIXED**
- **Where:** `app.py:678-689` sirf 4 headers (CSP, nosniff, X-Frame-Options SAMEORIGIN, Referrer-Policy) — live verified.
- **Kamiyan:** HSTS nahi (pehli visit/HTTP link par downgrade window; Render HTTPS redirect deta hai par app-level guarantee nahi). Permissions-Policy, COOP/CORP nahi. CSP me `frame-ancestors`, `base-uri`, `form-action`, `object-src` nahi (`base-uri`/`form-action` default-src se inherit nahi hote). Authenticated API JSON par `Cache-Control: no-store` nahi — shared computer par browser cache me `/api/me`, stats, mistakes reh sakte hain. Google origins CSP me hamesha allowed jabki Google login disabled hai — band feature ke liye attack surface.
- **Fix:** `Strict-Transport-Security: max-age=31536000; includeSubDomains` (HTTPS par), `Permissions-Policy: camera=(), microphone=(), geolocation=()`, CSP me `base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'`, `/api/` par `Cache-Control: no-store`, Google CSP flag ke hisaab se.

### M12. Rate limiting sirf auth/payment/guest par; baaki unlimited + single worker — **FIXED**
- **Where:** Limit hai captcha 30/min, register 10, resend 3, verify 20, set-password 10, login 10, guest 60, forgot 5, reset 10, payment 10/hour. **Limit nahi:** saare authenticated writes (attempt, mock submit, custom-test, notebooks, planner, flashcards review, study, goal, leaderboard join), public GETs (questions/chapters/notes/flashcards — poora bank scrape), `/api/auth/google` (abhi disabled; enable karte hi bina limit).
- **Risk:** `render.yaml`/Procfile gunicorn `--workers 1` sync = ek samay par ek request; ek slow SMTP/Google call poori site rok deti hai — trivial DoS.
- **Fix:** Authenticated writes par per-user limit, public GETs par halki per-IP limit, gunicorn `--workers 2 --threads 4` (tab in-memory limiter per-process ho jayega — DB/Redis limiter chahiye).

### M13. Database: connection pooling nahi, timeout nahi, SSL enforce nahi — **FIXED**
- **Where:** `app.py:920-928` har request par naya `psycopg.connect(DATABASE_URL)` — koi pool, koi `connect_timeout`. DB slow/down ho to har request latki rahegi (single worker ke saath site dead).
- **Risk:** `DATABASE_URL` jaisa hai waisa pass hota hai; external URL me `sslmode=require` na ho to psycopg default `prefer` plaintext par gir sakta hai — credentials + user data network par saaf. Render internal connectionString private network par hai (risk kam); Neon/Supabase URL paste karte samay asli risk.
- **Fix:** `psycopg_pool.ConnectionPool` (min 1, max 5) + `connect_timeout=5`; external host ke liye `sslmode=require` enforce.
- **Achha hai:** `app.py:59-65` scheme validate karta hai, galat `DATABASE_URL` par chup-chaap ephemeral SQLite fallback nahi — fail-fast sahi. Credentials code/logs me nahi.

### M14. Dependencies: Pillow purana/vulnerable (yahan unreachable), transitive unpinned — **FIXED**
- **Where:** `requirements.txt` — 5 direct deps exact-pinned (achha). Web check 13 Dec 2026: Flask 3.1.3 latest ✅, psycopg 3.3.10 latest ✅, qrcode 8.2 latest ✅, gunicorn 26.2.0 (latest 27.0.1, breaking changes, koi security fix report nahi — upgrade plan karo).
- **Pillow 11.3.0** — latest 13.0.0 ne darjanon CVEs fix kiye, kuch critical (CVE-2026-96639 CVSS 9.8, heap overflows). **Lekin is app me Pillow sirf icon generate karta hai** (`Image.new` + draw + PNG save, `app.py:4247-4260`); `Image.open` kahin nahi, user image upload hi nahi — CVEs yahan exploit nahi hote. Phir bhi `Pillow==13.0.0` karo ya Pillow hata hi do (icons repo me PNG maujood hain, route unhe ignore karke regenerate karta hai; local venv me Pillow na hone par icon route 500 bhi hua).
- **Transitive deps unpinned** (Werkzeug, Jinja2, MarkupSafe, itsdangerous, click, blinker, psycopg-binary) — har deploy par latest aayega; compromised/broken release seedha production me. Fix: lockfile/hashes, Dependabot/pip-audit CI.
- `PYTHON_VERSION 3.12.3` (render.yaml) purana patch — naya patch lo.

---

## LOW findings

### L1. Captcha bot-solvable — **FIXED**
`app.py:1509-1528` — plaintext math ("6 - 4 = ?"), koi bhi script parse kar legi; sirf set-password par hai, login/forgot/register-OTP par nahi. Speed-bump se zyada nahi. Sequential reuse blocked hai (verified). Fix: zaroorat pade to proper captcha service; abhi OTP hi asli gate hai.

### L2. Timing leak — Google-only accounts — **FIXED**
`app.py:1668-1669, 4067-4070` — empty `passhash` par PBKDF2 burn skip. Verified: empty-passhash login ~3-30ms vs unknown/wrong-password ~370-490ms. Google login disabled hai, isliye low.

### L3. Email regex permissive — **FIXED**
`app.py:1354` — `<script>@x.com`, `a@b..com`, `a@x_y.com` accept hue (verified); CRLF/header injection reject hua (achha). OTP verification asli gate hai.

### L4. Multiple reset tokens ek saath valid — **FIXED**
`app.py:4130-4136` — naya reset maangne par purana token invalidate nahi hota (verified: doosra issue hone ke baad pehla kaam kiya). 1-hour window me risk chhota. Fix: naya issue karte waqt purane `used=1`.

### L5. `esc()` me single-quote escape nahi — **FIXED**
`static/app.js:1043-1047` — `&<>"` escape hote hain, `'` nahi. Saare attribute contexts double-quoted hain, exploitable nahi — latent risk.

### L6. Diagram SVG raw `innerHTML` — **FIXED**
`static/app.js:3526-3529` — seed data trusted hai, CSP inline script rokta hai, lekin seed compromise/contribution se stored XSS ban sakta hai.

### L7. DEV flags config risk — **FIXED**
`app.py:79-82, 1589-1591, 4146-4149` — production me galti se `PYQVERSE_DEV_OTP=1`/`PYQVERSE_DEV_UNLOCK=1` set ho aur SMTP unset ho to OTP/reset link response me = full takeover. `render.yaml` me DEV_UNLOCK="0" hai, DEV_OTP absent — abhi safe. **Confirm: dev unlock aur dev OTP production config me band hain** (ye render.yaml declaration hai; Render dashboard ke actual env vars yahan se verify nahi hue). Fix: production env me ye flags set hon to boot refuse karo. Dhyaan rahe `DEV_UNLOCK=1` dev OTP bhi on kar deta hai.

### L8. `PYQVERSE_SECRET` weak value par koi check nahi — **FIXED**
`app.py:73-78` — "secret123" set kar diya to token forge ho sakta hai. Render `generateValue: true` aur unset par random per-boot key — dono achhe. Fix: minimum length 32+ enforce.

### L9. Race condition — planner/revision caps parallel requests se bypass — **FIXED**
`app.py:3867-3899` (planner, bina lock), `2241-2269` (revision/new). Verified: 25 parallel planner adds → 23 tasks (cap 10); 10 parallel revision/new → 5 sets (cap 2). Production single sync worker me requests serialize hoti hain, abhi exploit mushkil; threads/workers badhate hi khulega. Fix: `_LIMIT_LOCK` ya atomic DB check (mock/custom/paper pehle se lock use karte hain).

### L10. Full-paper gating sirf timed mode tak; questions library se free — **FIXED**
Verified (payments ON): free paper start 15/47 truncated (sahi), lekin wahi paper ke saare 47 questions `/api/questions?exam=&year=&limit=200` se mil gaye; chapter questions guest ko unlimited (answers gated). "Full paper" selling point sirf timed mode hai to theek, warna gating naam ki hai. (`app.py:2036, 3309, 3791`)

### L11. Early-access me har logged-in user Pro hai (intentional) — **FIXED**
`app.py:662-669` `effective_plan` — payments OFF hote hi har logged-in user ko unlimited Pro limits (verified: 100-question mock, 390/390 flashcards, 101/101 notes, full paper). Design hai, bas payments ON karna hi ekmatra gate hai; galti se OFF reh gaya to paywall kabhi nahi lagega.

### L12. Seed file me poora answer bank, `.gitignore` cover nahi karta — **FIXED**
`seed/questions.json` me har question ka `answer` + `solution`. `.gitignore` sirf `.venv/`, `__pycache__/`, `*.db`, `.env`, `screenshots/` cover karta hai — `seed/` aur root `preview.html` nahi. HTTP se serve nahi hote (verified), lekin repo kabhi public hua to poora bank leak. Repo private rakho, `preview.html` gitignore me daalo ya hatao.

### L13. UTR flow ki suraksha admin ki manual checking par — **FIXED**
Fake UTR se order sirf `pending` hota hai, plan activate nahi (verified); duplicate UTR reuse block (409). Code amount/UTR verify nahi kar sakta — admin ko bank statement se milana hi ekmatra suraksha hai.

### L14. Schema: kuch tables me FK nahi, cascade kahin nahi, indexes adhoore — **FIXED**
`app.py:751-871`. Achha: zyadatar tables me `REFERENCES`, SQLite par `PRAGMA foreign_keys=ON` (`app.py:928`), unique constraints sahi (email, google_sub partial unique, bookmarks/revision/study_logs), questions/attempts/payment/otp indexes. Kamiyan: FK gayab `bookmarks`, `revision_cards`, `study_logs`, `usage_counters`, `revision_served`, `daily_challenges`, `flashcard_reviews`, `test_result_items.question_id`, `users.target_exam_id` me — orphan rows ban sakte hain. `ON DELETE CASCADE` kahin nahi — user delete (privacy request) par har table haath se saaf karna padega. Index gayab: `notebooks(user_id)`, `test_results(user_id)`, `study_tasks(user_id)`, `test_sessions(user_id)`, `password_resets(user_id/token_hash)`. `token_version` base schema me nahi, sirf `_migrate` (`app.py:1005`) se aata hai.

### L15. Plaintext sensitive data aur backup — **FIXED**
Hashed hai (achha): password PBKDF2, OTP HMAC, reset token SHA-256, captcha HMAC; session token DB me store hi nahi. Plaintext: email, name, display_name, google_sub, payment UTR (`app.py:839`), notebook/task titles, poora attempt history — normal hai, lekin DB leak = poora personal + payment data; at-rest encryption provider par nirbhar. **Backup config repo me nahi;** render.yaml khud note karta hai free Postgres 30 din me expire hota hai; `DATABASE_URL` unset ho to SQLite `/tmp` ephemeral — ek galat env change = saare accounts gayab. Fix: Neon/paid DB + scheduled `pg_dump` backup, restore test ke saath.

### L16. SQLite/Postgres translation nazuk — **FIXED**
`app.py:906-917` `_translate_pg` string-replace: `?`→`%s` (SQL me literal `?`/`%` aate hi tootega), `LIKE`→`ILIKE`, `INSERT OR IGNORE`→`ON CONFLICT DO NOTHING` (FK violation bhi chup-chaap nigal sakta hai). Timestamps TEXT me, ek hi datetime pattern translate hota hai. Abhi chalta hai; naya query likhte samay trap hai. Fix: dono engines par integration test (tests me Postgres run).

### L17. Frontend / service worker / preview chhoti baatein — **FIXED**
Client source me koi secret nahi (API key, `AIza…`, `sk-…` kuch nahi; Google client ID public hota hai). Service worker `/api/` network-only — authenticated data cache nahi hota ✅. Kamzori: `VERSION = "pyqverse-v1"` kabhi bump nahi hua — stale shell ek visit purana reh sakta hai. `preview.html` (670 KB) serve nahi hota, secret nahi hai, lekin mock data + poori app copy hai (L12). localStorage me token ke alawa sirf lang/theme/dismiss hai.

### L18. Config misc — **FIXED**
Debug mode off ✅ (`app.run` bina debug, `app.py:4282`); lekin `app.py` seedha chalane par Werkzeug dev server `0.0.0.0` par khulta hai — production me sirf gunicorn. Cookies bilkul nahi — cookie flags/CSRF-cookie sawal hi nahi, Bearer header CSRF-resistant ✅. File upload hai hi nahi — upload surface zero ✅. 1 MB request cap sab par (`app.py:675`, verified 413). Soft-404: har unknown path 200 + SPA index deta hai (traversal par bhi) — leak nahi, monitoring/SEO confuse hota hai. `Server` header version leak karta hai (Werkzeug/gunicorn). Signup token 15 min reusable hai lekin email unique constraint doosra account rokta hai (verified 409).

---

## Jo secure hai (evidence ke saath)

- **Password hashing:** PBKDF2-HMAC-SHA256, **600,000 iterations**, 16-byte `secrets` salt, `hmac.compare_digest` (`app.py:1084-1099`) — OWASP recommendation ke barabar.
- **OTP:** `secrets.randbelow` 6-digit, HMAC-SHA256 hash at rest (secret + purpose + identity bound), 10-min expiry, max 5 attempts, success/expiry par delete, login OTP me sirf newest valid. Verified: 5 wrong ke baad sahi OTP bhi reject.
- **Session token:** HMAC-SHA256 signed, `compare_digest`, expiry check, signup-token vs session-token purpose separation dono direction. Verified: uid/exp/ver tamper aur garbage signature → sab 401; signup token `/api/me` par aur session token set-password par reject.
- **Password reset:** `secrets.token_urlsafe(32)`, SHA-256 hash at rest, 1-hour expiry, single-use, use ke baad saare tokens dead, `token_version` bump se purane sessions revoke. Verified: reuse 400, reset ke baad purana session 401, purana password fail.
- **SQL injection: nahi mila.** Saari queries parameterized; dynamic hisse sirf hardcoded column/order strings aur placeholder counts. LIKE search `%`/`_` escape karta hai. Verified payloads: login me `' OR '1'='1`, `victim@test.com'--`, UNION SELECT → sab 401 generic; search SQLi → 0 results; exam/order injection → normal response, table safe.
- **XSS: stored payload render nahi hota.** `<img src=x onerror=alert(1)>` name/notebook/planner me store hua, JSON me waisa hi aaya, lekin frontend har jagah `esc()` lagata hai (userbox, greeting, notebook, planner, leaderboard, admin orders); leaderboard backend `<`/`>` reject bhi karta hai. Email HTML me name/email/link `html_escape`. CSP `script-src 'self'`, nosniff, X-Frame-Options, Referrer-Policy live verified. `eval`/`document.write` user data par nahi.
- **CSRF: risk nahi.** Auth sirf `Authorization: Bearer`, cookies nahi, CORS `Access-Control-Allow-Origin` absent (preflight verified — cross-origin JS API nahi padh sakta), mutations POST/PATCH/DELETE, bina token POST → 401.
- **Open redirect: nahi.** Koi `redirect()` nahi; `/?next=https://evil.example` → 200 index, koi `Location` nahi.
- **IDOR: saaf.** Bob ne Alice ke notebook par GET/PATCH/add-question/delete — sab 404; planner toggle/delete 404; Alice ke mock session se submit 400; fake payment ref par UTR 404. Code pattern sahi: `_own_notebook` (`id=? AND user_id=?`), sab kuch `g.user["id"]` scoped. Leaderboard guest ko sirf opt-in display_name + points, email/user_id nahi.
- **Admin: saaf.** Teeno `/api/admin/*`: unauth 401, non-admin 403, self-approve 403. Exact case-insensitive email match, `ADMIN_EMAIL` empty ho to koi admin nahi. Admin email squat nahi ho sakta (registration OTP usi inbox par).
- **Payment: saaf.** `/api/upgrade` bina DEV_UNLOCK ke 402. Payments OFF me order 503. Amount tamper (`amount:1`) ignore, server ne ₹49 liya. Fake UTR → pending, plan free. Dusre ke order par UTR 404, UTR reuse 409, double-approve 409. Mass-assignment nahi — `plan` sirf whitelist se, `UPDATE users SET plan` sirf dev-upgrade aur admin-approve paths me.
- **Dev unlock / dev OTP production me band.** `render.yaml`: `PYQVERSE_DEV_UNLOCK="0"`, `PAYMENTS_ENABLED="0"`, `PYQVERSE_SECRET` generateValue, `PYQVERSE_DEV_OTP` listed hi nahi. Code me flags sirf env `=1` par; `dev_otp` response me sirf SMTP unset + DEV_OTP on par; `dev_reset_link` sirf DEV_UNLOCK par. Caveat: Render dashboard actual env vars yahan se verify nahi hue.
- **Plan gating server-side hai** (payments ON verified): mock count cap, doosra mock 403, custom test cap, paper truncation, planner/revision caps (sequential), mistakes cap, analysis basic. Frontend me options chhupana sirf cosmetic hai. Bypass sirf M7/M8 filter/topic paths se hai. Limits per-account hain — naya account banakar daily limits reset hoti hain; email OTP isse mushkil banata hai, ₹49 plan ke liye acceptable.
- **Solution gating fetch endpoints par sahi:** questions, question detail, overview demo, chapter questions, daily, revision, bookmarks, notebooks, mock/custom/paper start — kahin answer/solution nahi aaya. `question_dict` default `include_answer=False`. Search sirf question text par, solution-search oracle nahi. Leak sirf M6/M9 paths se hai.
- **Secrets/logs/errors/traversal: saaf.** Hardcoded secret/API key nahi (tests me sirf dummy). `PYQVERSE_SECRET` unset ho to random per-boot key, known default nahi. `.env` maujood nahi, `.gitignore` me `.env` + `*.db`. Logs me password/OTP/token grep = 0 hits. API errors generic, stack trace/SQL leak nahi. Path traversal 10 variants (`/static/../pyqverse.db`, `%2e%2e`, `..%2fapp.py`, `/seed/questions.json`, `/.env`, `/preview.html`) — sab par sirf SPA index, DB/source/seed download nahi hua. Directory listing nahi. Icons allowlist route sahi.
- **Google token verification** (disabled hai): `aud`, `iss`, `exp`, `email_verified` sab check (`app.py:4014-4024`).
- **Headers/config base sahi:** CSP bina unsafe-inline/eval, XFO/nosniff/Referrer-Policy, CORS band, 1 MB cap, debug off, koi cookie/upload nahi, SW authenticated data cache nahi karta, client source me secret nahi, 4/5 dependencies latest, direct deps exact-pinned, `DATABASE_URL` fail-fast validation.

---

## Priority fix order

**Deploy se pehle:**
1. H1 — `ProxyFix` + per-email caps (rate-limit bypass / email bombing band karo).
2. H2 — `APP_BASE_URL` production me mandatory (reset-link takeover band karo).
3. M10 — Inline scripts external file me (PWA theek karo, CSP kamzor kiye bina).
4. M11 — HSTS + Permissions-Policy + CSP additions + API `no-store`.

**Payments ON karne se pehle:**
5. M7 + M8 — Flashcards/notes/mistakes filter bypass (warna Pro bechna bekaar).
6. M6 + M9 — Guest/mock solution harvest (leaderboard/mock integrity).
7. L11 — Confirm karo payments ON karte samay `PAYMENTS_ENABLED=1` sach me set hai.

**Workers/threads badhane se pehle:**
8. M3 + L9 — Atomic OTP/captcha/cap updates.
9. M5 + M12 — Rate limiter cleanup + coverage, DB pool (M13).

**Baaki:** M1 (spraying cap + password blocklist), M4 (token revoke/logout), M14 (Pillow 13 ya hatao, lockfile), L7/L8 (dev-flag boot guard, secret length), L12 (seed/preview gitignore, repo private), L14/L15 (FK/cascade/index, backup schedule).
