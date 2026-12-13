# PYQVerse Free Services Setup — Resend + Sentry + PostHog + UptimeRobot

Chaaro services **bilkul free** hain, card kahin nahi lagega.
Code pehle se laga hua hai — bas account banao, key copy karo,
Render me env var daal do. Poora kaam saath baith kar ~10 minute ka hai.

**Render me env var kahan daalte hain:** render.com → login →
`pyqverse` service → left side **Environment** → **Add Environment
Variable** → key + value daalo → **Save Changes**. Save karte hi
Render khud redeploy kar dega (2–3 minute).

Bina key ke app bilkul normal chalta hai — jo service set karoge,
sirf wahi on hogi.

---

## 1. Resend — email bhejna (OTP, welcome, password reset)

Free limit: **3,000 emails/month, 100/day**. Yahi sabse zaroori hai,
kyunki bina email ke naye user signup OTP nahi paayenge.

1. **resend.com** par jao → **Sign up** (Google se bhi ho jayega,
   apna Gmail use karo).
2. Left menu me **API Keys** → **Create API Key** → naam `pyqverse`
   rakho, permission **Sending access** → **Add**.
3. Key dikhegi (`re_...` se shuru) — **turant copy kar lo**, dobara
   nahi dikhti.
4. Render Environment me daalo:
   - `RESEND_API_KEY` = wo key
   - `EMAIL_FROM` = bhejne wala address (neeche wala note padho)

### EMAIL_FROM me kya daalein — ye zaroor samjho

Resend tab tak kisi bhi address se email nahi bhejta jab tak tum
**apna domain verify** na kar lo (spam rokne ke liye hota hai).
Do raaste hain:

- **Turant test ke liye:** `EMAIL_FROM=onboarding@resend.dev`
  Isse email sirf **tumhare apne Resend account wale Gmail** par
  jayega. Apne liye signup/reset test ho jayega, lekin dusre users
  ko email nahi jayega.
- **Asli users ke liye:** Resend me **Domains → Add Domain** →
  apna domain daalo (jaise `pyqverse.dpdns.org` — free subdomain par
  DNS record add karna pad sakta hai; agar wahan DNS record add na
  ho to jab `.in`/`.com` domain lo tab ye step karna). Resend jo
  DNS records de (SPF/DKIM), wo domain ke DNS me add karo, verify
  hone do (kuch minute se kuch ghante). Phir
  `EMAIL_FROM=hello@tumhara-domain` ya `no-reply@tumhara-domain`
  set karo — phir sab users ko email jayega.

**Check kaise karein:** site par naya account banao — OTP email
aana chahiye. Render ke **Logs** me `Resend API email sent` dikhega.

---

## 2. Sentry — error aaye to turant pata chale

Free limit: **5,000 errors/month**. User ko koi error aaya to
tumhe email alert milega, code ki kaunsi line me gadbad hai ye bhi
dikhega. User ka email/password/OTP Sentry ko **kabhi nahi jata** —
code me scrubbing on hai.

1. **sentry.io** → **Sign up** (Google/GitHub se ho jayega).
2. **Create Project** → platform **Flask** chuno → naam `pyqverse`
   → **Create Project**.
3. Setup page par **DSN** dikhega
   (`https://...@....ingest.sentry.io/...` jaisa) — copy kar lo.
   Baad me chahiye ho to: Project → **Settings → Client Keys (DSN)**.
4. Render Environment me daalo:
   - `SENTRY_DSN` = wo DSN

**Check kaise karein:** deploy ke baad Sentry dashboard me project
khula rakho; koi asli error aate hi wahan dikhega. (Test error
bhejne ka koi button app me nahi rakha hai — jaanboojh kar.)

---

## 3. PostHog — analytics (kitne user, kaunsa exam popular)

Free limit: **1M events/month**. Sirf anonymous counting hoti hai —
user ka email/naam kabhi nahi jata, session recording band hai.

1. **posthog.com** → **Get started** / Sign up.
   Region puche to **US Cloud** chuno (code ka default US hai).
   Agar **EU Cloud** chuna, to ek extra env var lagega (neeche).
2. Project banne ke baad **Settings → Project → Project API Key**
   (`phc_...` se shuru) — copy kar lo.
   Dhyaan do: ye **Project API Key** hai, personal API key nahi.
3. Render Environment me daalo:
   - `POSTHOG_KEY` = wo `phc_...` key
   - Sirf EU chuna tha to: `POSTHOG_HOST=https://eu.i.posthog.com`

**Kya-kya count hota hai:** page views, signup complete,
chapter practice start (exam + subject ke saath), mock submit,
daily challenge start.

**Check kaise karein:** site kholo, kuch pages ghumo, phir PostHog
me **Activity / Live events** dekho — `page_view` events aane
chahiye (1–2 minute lag sakta hai).

---

## 4. UptimeRobot — site down ho to alert + Render jagaye rakhna

Free limit: **50 monitors, har 5 minute check**. Code me kuch
daalna nahi hai — app me `/health` endpoint ready hai, ye service
bahar se use ping karegi. Isse Render free wala server soya bhi
nahi rahega, site fast khulegi.

1. **uptimerobot.com** → **Sign up** (free plan).
2. **Add New Monitor** →
   - Monitor Type: **HTTP(s)**
   - Friendly Name: `PYQVerse`
   - URL: `https://pyqverse.dpdns.org/health`
   - Monitoring Interval: **5 minutes**
3. **Create Monitor**. Alert email apne Gmail par set rakho.

**Check kaise karein:** monitor ke saamne green **Up** dikhna
chahiye. Browser me `https://pyqverse.dpdns.org/health` kholo to
`{"status":"ok","db":"ok"}` dikhega.

---

## Ek nazar me — Render env vars

| Env var | Kahan se milega | Zaroori? |
|---|---|---|
| `RESEND_API_KEY` | resend.com → API Keys | Haan, email ke liye |
| `EMAIL_FROM` | Verified domain ka address (ya test ke liye `onboarding@resend.dev`) | Haan, Resend ke saath |
| `SENTRY_DSN` | sentry.io → Project → Settings → Client Keys | Optional, salah hai lagao |
| `POSTHOG_KEY` | posthog.com → Settings → Project API Key | Optional, salah hai lagao |
| `POSTHOG_HOST` | Sirf EU cloud chuna ho to `https://eu.i.posthog.com` | Sirf EU ke liye |

UptimeRobot ke liye koi env var nahi — sirf monitor banana hai.

Sab set ho jaye to Muse ko bata do, wo live site par check karke
confirm kar dega ki email/analytics/health sab chal raha hai.
