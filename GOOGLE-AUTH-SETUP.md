# Google Sign-In setup for PYQVerse (5 minutes, one-time)

The code is ready. Google Sign-In turns on as soon as `GOOGLE_CLIENT_ID`
is set in the environment — no code change, no redeploy of anything else.
Until then the login page honestly shows "Google sign-in is being set up"
and email/password login keeps working.

## Steps (Akarsh, in your Google account)

1. Open <https://console.cloud.google.com/> and sign in.
2. Top bar → project dropdown → **New Project** → name it `PYQVerse` → Create.
   (If you already have a project, just select it.)
3. Left menu → **APIs & Services → OAuth consent screen**:
   - User type: **External** → Create.
   - App name: `PYQVerse`, user support email: your Gmail,
     developer contact email: your Gmail → Save and continue.
   - Scopes page: just **Save and continue** (default email/profile is enough).
   - Test users: add your own Gmail → Save and continue.
   - Back to dashboard → **Publish app** (so any student can sign in,
     not only test users). No Google verification is needed for basic
     email/profile scopes.
4. Left menu → **APIs & Services → Credentials → + Create credentials →
   OAuth client ID**:
   - Application type: **Web application**
   - Name: `PYQVerse Web`
   - **Authorised JavaScript origins** — add both:
     - `https://pyqverse.onrender.com`
     - `http://localhost:5000` (for local testing)
   - Authorised redirect URIs: leave empty (the app uses the
     Google Identity Services button, not a redirect flow).
   - **Create** → copy the **Client ID** (ends with
     `.apps.googleusercontent.com`). The client secret is shown too —
     copy it as well, it is not required by the current flow but keep it safe.
5. Put the values where the app runs:
   - **Render**: dashboard → `pyqverse` service → **Environment** →
     add `GOOGLE_CLIENT_ID` = your client ID
     (and optionally `GOOGLE_CLIENT_SECRET`) → Save. Render redeploys
     automatically; the "Continue with Google" button appears on
     the login and sign-up pages.
   - **Local**: `GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com python3 app.py`

## How it works in the code

- Frontend loads Google Identity Services and renders the official
  "Continue with Google" button (`static/app.js`, `initGoogleButton`).
- On sign-in, Google returns an ID token; the browser posts it to
  `POST /api/auth/google`.
- The server verifies the token with Google's `tokeninfo` endpoint and
  checks audience (= your client ID), issuer, expiry and
  `email_verified` before creating/linking the account. No fake login:
  without a valid Google token, nobody gets in.
- If the email already has a password account, the Google identity is
  linked to that same account — one user, both login methods.
- `GET /api/auth/config` tells the frontend whether Google is enabled.

## Forgot-password emails (optional, for production)

Password reset works out of the box in dev mode (the link is returned in
the API response only when `PYQVERSE_DEV_UNLOCK=1`). For real emails set:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-gmail@gmail.com
SMTP_PASS=<16-char Gmail App Password, not your normal password>
SMTP_FROM=PYQVerse <your-gmail@gmail.com>
APP_BASE_URL=https://pyqverse.onrender.com
```

Gmail App Password: Google Account → Security → 2-Step Verification →
App passwords → create one for "Mail".

## Done 13 Dec 2026
- OAuth client created. Client ID: 867194583607-3mb37aa4pmgdeo5irpq36tdjngqoudeh.apps.googleusercontent.com
- Client secret: NOT stored here (keep private, in Google Console only).
- Still needed: Publish app (Audience), set GOOGLE_CLIENT_ID on Render.
