# PYQVerse QA Report — 2026-12-13

Full user QA audit (desktop 1366×768 + mobile 390×844, Playwright/Chromium)
+ API/security probing (~150 probes) + data integrity audit. Everything
found that could be fixed in code was fixed and re-verified. **Not pushed /
not deployed** — deploy hold per Akarsh.

**Tests: 183/183 pass** (52 API + 41 features + 48 gating/categories +
19 competitor + 23 new QA regression in `tests/qa_regression_test.py`).

## Kya check kiya
Har screen dono viewport par: landing, exam search/categories, login/
register/forgot/reset, dashboard, chapters, chapter practice, library
(search/filter), daily challenge, custom builder, mock (start/answer/
submit/result), paper mode, notebooks, flashcards flip, notes search/print,
planner/Pomodoro, stats/analysis, pricing, Hindi toggle, unknown URL,
back button, console errors, horizontal overflow, tap targets.
API: solution gating har endpoint, IDOR, SQLi/XSS probes, auth/token/reset,
free-limit bypass (sequential + parallel), stats/streak/goal math, timing.
Data: 14,185 questions / 65 exams counts, duplicates, missing fields,
answer bias, flashcards 390 / notes 101 / diagrams 40, stale claims,
10-question answer spot-check (10/10 sahi).

## Major kamiyan mili aur FIX ki (15)
1. **Desktop header overflow** — 1366px par Log in/Sign up screen ke bahar the.
   Nav compact + scrollable, userbox hamesha visible. Ab sab fit hai.
2. **Mobile nav se 9 features gayab + Hindi toggle unreachable** — bottom nav
   me "More" sheet add ki (saare 14 sections + हिंदी toggle).
3. **`/api/mock/submit` full bypass** — bina test start kiye, limit ke baad bhi
   answer+solution milta tha, double-submit/200-duplicate attempts record
   hote the. Ab server-side test session: submit sirf served questions par,
   ek baar hi (409 dobara).
4. **Guest answer harvesting** — junk choice (99/-1/1.9/true) bhi "attempt"
   maan kar solution deta tha, koi rate limit nahi. Ab strict choice
   validation (MCQ 0–3 int, NAT numeric) + 60/min IP rate limit.
5. **Default secret key** — env na ho to known default se kisi ka bhi token
   forge ho jata tha. Ab random per-boot key + warning.
6. **Koi rate limiting nahi** — login brute force open tha. Login/register/
   forgot/reset/guest sab par rate limit (429).
7. **Free user ko full paper** (74 questions, cap 15 hona chahiye tha) —
   ab free = pehle 15 + honest "Pro unlocks full paper" label/toast.
8. **Parallel requests se free-limit bypass + register race par 500** —
   check+bump lock ke andar, register conflict 409.
9. **Password reset chup-chaap toota** — SMTP na ho to bhi "link on its way"
   jhooth bolta tha. Ab honest message, `email_enabled` sach bolta hai,
   render.yaml me SMTP vars add.
10. **`/api/questions` 6.1 MB bina pagination + LIKE wildcard** — ab default
    50/page (max 200), `%`/`_` literal. Library UI 20 cards/page + Load more
    (pehle 471 cards, 184,000px lamba page).
11. **Reseed bug** — DB non-empty ho to naye questions kabhi seed nahi hote
    the (local DB me 1,527 missing the). Ab boot par missing questions
    top-up hote hain (exam+text dedupe), exam naam sync.
12. **Mock timer sticky header ke neeche chhupta tha** — sticky mock-head +
    scroll-margin; timer hamesha dikhta hai.
13. **Mock ke beech Back = test silently khatm, quota gaya** — ab confirm
    dialog ("Leave and lose your answers?") + beforeunload warning.
14. **Forgot-password dead-end** — khali email par bhi success message +
    button hamesha disabled. Ab email validation + button re-enable/"Send again".
15. **Timezone** — streak/goal/daily UTC par the (IST user ka din 05:30 par
    badalta). Ab sab IST (Asia/Kolkata) par.

## Minor kamiyan mili aur FIX ki (~30)
- Landing exam search "no results" message; chapters search ke neeche stale list.
- Notes mobile overflow (search input screen se bahar), notes count filtered
  state me galat, notes 24/page render + "Show all".
- Daily header attempt ke baad stale — ab live update; goal farming band
  (distinct questions), daily score first-attempt par.
- Unknown URL chup-chaap Library kholta tha — ab "Page not found".
- Auth: raw lowercase errors → saaf messages, khali form hint, show-password
  toggle, label `for`, email regex, 8+ char + common-password block,
  PBKDF2 200k→600k, login timing enumeration band, reset par purane tokens
  + sessions invalidate (token_version).
- Mobile tap targets ≥40px (chips/buttons/palette/checkbox), bottom-nav
  contrast/size behtar.
- Purani copy: title/meta/footer/README/render.yaml "GATE·JEE·NEET / 1,761"
  → 65 exams; hero duplicate stat → "65 Indian exams"; "full solutions"/
  "formulas for every exam" overstated claims theek; README me memory-based/
  practice-variant honesty.
- "1 PYQs" grammar, planner toast raw API string, pricing CTA honesty (pehle se thi).
- API robustness: type errors par 500 HTML → JSON 400; 1MB body cap;
  security headers (CSP/nosniff/frame/referrer); planner invalid date
  (2026-99-99) reject, delete unknown 404; weightage total jhooth (1→0);
  flashcard `known:"false"` string bug; custom-test minutes clamp;
  seconds_taken clamp; mock subject-exam mismatch quota nahi khata;
  Postgres planner/notebook/test-result id (RETURNING), galat DATABASE_URL
  par silent SQLite fallback band.
- Data: CBSE/SBI-CLERK/Bihar-Police answer-position bias (B=50%/D=46%)
  options shuffle karke theek; WBPSC duplicate option theek; CSIR-NET/
  UGC-NET coverage naam me saaf ("Life Sciences" / "Paper 1 + subjects").
- CSP lagane se inline `oninput` search toota tha — delegated listener se theek
  (visual re-verify me pakda gaya).

## Jo theek tha (confirm)
Solution gating saare fetch endpoints par leak=0; IDOR nahi; SQLi nahi;
stored XSS nahi (esc() har jagah); free limits sequential sahi; upgrade
bina payment 402; stats math sahi; counts 14,185/65 exact; international
exams sach me gayab; duplicates ~0; encoding saaf; diagrams render;
console/page errors 0; mobile overflow (notes chhodkar) kahin nahi.

## Baaki — Akarsh ke bina nahi ho sakta / jaan-boojh kar chhoda
1. **Google Sign-In** — code ready, `GOOGLE_CLIENT_ID` Akarsh ko Google Cloud
   se banana hai (guide: GOOGLE-AUTH-SETUP.md). Tab tak honest "being set up".
2. **Razorpay / Pro payment** — merchant account chahiye; tab tak 402 honest stub.
3. **SMTP credentials** — reset email ke liye SMTP vars Render me daalne hain.
4. **Render free tier** — cold start (~60s) aur free Postgres 30-din expiry;
   real users se pehle Neon/Supabase ya paid DB.
5. **Content depth** — flashcards 18/65 exams, notes 14/65, diagrams 4 exams;
   ~564 templated number-variant questions (CAT/Banking/RRB/CUET) aur 1,600
   memory-based hain (source me labelled, README/landing claim honest kar
   diya) — inhe asli PYQ se replace karna alag bada content pass hai.
6. **Hindi toggle** sirf nav labels badalta hai, content English hai
   (Akarsh ki "sab English" instruction ke hisaab se) — full Hindi UI alag kaam.
7. Leaderboard/rank/current-affairs jaan-boojh kar nahi (fake data hoga).

## Screenshots (fresh, QA ke baad)
`screenshots/36-qa-landing-desktop.png` · `37-qa-dashboard-desktop.png` ·
`38-qa-library-desktop.png` · `39-qa-mock-desktop.png` ·
`40-qa-landing-mobile.png` · `41-qa-more-mobile.png` ·
`42-qa-notes-mobile.png` · `43-qa-test-mobile.png`
