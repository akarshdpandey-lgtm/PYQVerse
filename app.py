#!/usr/bin/env python3
"""
PYQVerse - full-stack exam PYQ revision app.
Stack: Flask + SQLite (stdlib sqlite3). One-command run: `python3 app.py`.

Auth (founder decision, 13 Dec 2026): signup = name + email, 6-digit
email OTP verification (10-minute expiry, hashed at rest, max 5
attempts), then set password; account is created verified and logged in
straight away. Login = email + password, direct (no OTP every time),
but only for email-verified accounts; a legacy unverified account gets a
one-time OTP verification at login. Session = HMAC-signed 30-day bearer
token. Google Sign-In code is kept but hidden behind
GOOGLE_LOGIN_ENABLED (default off).
Payments: simple UPI QR + UTR flow (see PAYMENTS-SETUP.md). The user pays
the founder's UPI ID (env UPI_ID) by scanning a QR for the server-fixed plan
amount, submits the UTR, and the admin (env ADMIN_EMAIL) approves/rejects;
approval activates the plan for 30 days. No gateway, no commission.
"""
import os
import re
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
import io
import hashlib
import hmac
import json
import random
import re
import secrets
import smtplib
import threading
import sqlite3
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
from html import escape as html_escape
from functools import wraps

from flask import Flask, g, jsonify, request, send_from_directory
from werkzeug.middleware.proxy_fix import ProxyFix

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("PYQVERSE_DB", os.path.join(BASE_DIR, "pyqverse.db"))
DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = "postgresql://" + DATABASE_URL[len("postgres://"):]
if DATABASE_URL and not DATABASE_URL.startswith("postgresql://"):
    raise SystemExit("DATABASE_URL is set but is not a postgres:// URL; "
                     "refusing to silently fall back to ephemeral SQLite.")
USE_POSTGRES = DATABASE_URL.startswith("postgresql://")
SEED_PATH = os.path.join(BASE_DIR, "seed", "questions.json")
SEED_PARTS_DIR = os.path.join(BASE_DIR, "seed", "parts")
FLASHCARDS_PATH = os.path.join(BASE_DIR, "seed", "flashcards.json")
FLASHCARDS_EXTRA_PATH = os.path.join(BASE_DIR, "seed", "flashcards_extra.json")
NOTES_PATH = os.path.join(BASE_DIR, "seed", "notes.json")
DIAGRAMS_PATH = os.path.join(BASE_DIR, "seed", "diagrams.json")
UPDATES_PATH = os.path.join(BASE_DIR, "seed", "updates.json")
SECRET_KEY = os.environ.get("PYQVERSE_SECRET", "").strip()
IS_PRODUCTION = (os.environ.get("PYQVERSE_ENV", "").lower() == "production"
                 or os.environ.get("RENDER", "").lower() == "true"
                 or bool(DATABASE_URL))
if IS_PRODUCTION and SECRET_KEY and len(SECRET_KEY) < 32:
    raise SystemExit("PYQVERSE_SECRET is too short for production "
                     "(minimum 32 characters).")
if not SECRET_KEY:
    # Never a known default: an unset secret gets a random per-boot key
    # (sessions reset on restart) instead of a forgeable one.
    SECRET_KEY = secrets.token_hex(32)
    print("WARNING: PYQVERSE_SECRET not set - using a random per-boot key; "
          "logins will reset on restart. Set it in production.", file=sys.stderr)
DEV_UNLOCK = os.environ.get("PYQVERSE_DEV_UNLOCK") == "1"
# Local dev only: return the OTP in the API response when SMTP is unset.
# Separate from DEV_UNLOCK so tests/local runs don't unlock paid plans.
DEV_OTP = DEV_UNLOCK or os.environ.get("PYQVERSE_DEV_OTP") == "1"
if IS_PRODUCTION and (DEV_UNLOCK or DEV_OTP):
    raise SystemExit("PYQVERSE_DEV_UNLOCK/PYQVERSE_DEV_OTP must never be "
                     "enabled in production.")
PORT = int(os.environ.get("PORT", "5000"))
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
# Founder decision (13 Dec 2026): Google login is NOT shown for now; the
# code stays, gated by this flag. Set GOOGLE_LOGIN_ENABLED=1 to re-enable.
GOOGLE_LOGIN_ENABLED = os.environ.get("GOOGLE_LOGIN_ENABLED", "0") == "1"
GOOGLE_CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
APP_BASE_URL = os.environ.get("APP_BASE_URL", "").strip().rstrip("/")
if APP_BASE_URL and not APP_BASE_URL.startswith(("https://", "http://localhost", "http://127.0.0.1")):
    raise SystemExit("APP_BASE_URL must be an https:// URL.")
# UPI payments (dormant backend only): founder's UPI ID + the admin
# account that approves UTRs. The UI shows no paid plan right now -
# everything is free. See PAYMENTS-SETUP.md.
UPI_ID = os.environ.get("UPI_ID", "").strip()
UPI_NAME = os.environ.get("UPI_NAME", "PYQVerse").strip() or "PYQVerse"
ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "").strip().lower()
# Super Admin (founder decision, 14 Dec 2026): exactly ONE account may
# open the admin panel - the founder's own. This is deliberately NOT an
# env var and NOT a database role: no config mistake and no user-row
# edit can grant it to anyone else. ADMIN_EMAIL above remains only the
# dormant UPI-payment approver; the panel below is stricter.
SUPER_ADMIN_EMAIL = "akarshdpandey@gmail.com"
# Step-up session length after the email OTP is verified. Short on
# purpose: a stolen admin token dies in hours, not the 30 days a
# normal login token lives.
ADMIN_TOKEN_TTL_SECONDS = 2 * 3600
_PROCESS_STARTED_AT = time.time()
# Launch strategy: everything is FREE right now. The single paid plan
# (Pro, backend only) stays dormant until PAYMENTS_ENABLED=1 is set.
# While disabled, logged-in users get full unlimited limits (no paywall)
# and the UPI flow stays dormant. Guest preview caps remain as abuse guard.
PAYMENTS_ENABLED = os.environ.get("PAYMENTS_ENABLED", "0") == "1"
# Free services (see FREE-SERVICES-SETUP.md). All optional and env-gated:
# without keys the app runs exactly as before.
# - Resend email: RESEND_API_KEY + EMAIL_FROM (read at send time below)
# - Sentry error monitoring: SENTRY_DSN
# - PostHog analytics: POSTHOG_KEY (+ POSTHOG_HOST for the EU cloud)
# - UptimeRobot: no key in code, it pings GET /health
SENTRY_DSN = os.environ.get("SENTRY_DSN", "").strip()
POSTHOG_KEY = os.environ.get("POSTHOG_KEY", "").strip()
if POSTHOG_KEY and not re.fullmatch(r"[A-Za-z0-9_-]{8,128}", POSTHOG_KEY):
    # The key is injected into index.html; refuse anything that could
    # break out of the snippet instead of escaping around it.
    print("WARNING: POSTHOG_KEY has unexpected characters - "
          "analytics disabled.", file=sys.stderr)
    POSTHOG_KEY = ""
POSTHOG_HOST = (os.environ.get("POSTHOG_HOST", "").strip().rstrip("/")
                or "https://us.i.posthog.com")
if not re.fullmatch(r"https://[A-Za-z0-9.-]+(?::\d+)?", POSTHOG_HOST):
    print("WARNING: POSTHOG_HOST is not a plain https origin - "
          "analytics disabled.", file=sys.stderr)
    POSTHOG_KEY = ""
# PostHog serves its JS bundle from an "-assets" sibling of the ingest
# host (us.i.posthog.com -> us-assets.i.posthog.com). CSP needs both.
POSTHOG_ASSETS_HOST = POSTHOG_HOST.replace(
    "://us.i.", "://us-assets.i.").replace("://eu.i.", "://eu-assets.i.")

# --------------------------------------------------------------------------
# Language: English by default, Hindi (Devanagari) when the user's
# language is "hi". Every user-facing API error/detail string lives in
# MESSAGES; endpoints pass lang explicitly where they know it (register,
# login-OTP, forgot-password), otherwise msg() resolves it from the
# request (JSON "lang", ?lang=, X-Lang header), then the stored user
# language (g.user / g.lang set by the endpoint), then Accept-Language.
# --------------------------------------------------------------------------
MESSAGES = {
    "bad_request": {"en": "bad request", "hi": "गलत अनुरोध"},
    "server_error": {"en": "server error", "hi": "सर्वर त्रुटि"},
    "too_many": {"en": "too many attempts - wait a minute and try again",
                 "hi": "बहुत अधिक प्रयास — एक मिनट प्रतीक्षा करके फिर प्रयास करें"},
    "login_required": {"en": "login required", "hi": "लॉगिन आवश्यक है"},
    "admin_only": {"en": "admin only", "hi": "केवल व्यवस्थापक के लिए"},
    "admin_otp_required": {
        "en": "Super Admin verification required. Request the email "
              "OTP and verify it to open the admin panel.",
        "hi": "सुपर व्यवस्थापक सत्यापन आवश्यक है। व्यवस्थापक पैनल "
              "खोलने के लिए ईमेल OTP माँगकर सत्यापित करें।"},
    "admin_otp_sent": {
        "en": "A Super Admin OTP has been sent to {email}. The code "
              "is valid for {minutes} minutes.",
        "hi": "{email} पर सुपर व्यवस्थापक OTP भेज दिया गया है। यह "
              "कोड {minutes} मिनट तक मान्य है।"},
    "not_found": {"en": "not found", "hi": "नहीं मिला"},
    "update_not_found": {"en": "Update not found.",
                         "hi": "अपडेट नहीं मिला।"},
    "update_invalid": {
        "en": "Check the update details: exam, category, title, "
              "official https source link and dates (YYYY-MM-DD).",
        "hi": "अपडेट का विवरण जाँचें: परीक्षा, श्रेणी, शीर्षक, "
              "आधिकारिक https स्रोत लिंक और तिथियाँ (YYYY-MM-DD)।"},
    "email_service_unavailable": {
        "en": "The email service is being set up, so we cannot send an OTP "
              "right now. Please try again in a little while.",
        "hi": "ईमेल सेवा तैयार की जा रही है, इसलिए अभी OTP नहीं भेजा जा "
              "सकता। कृपया कुछ देर बाद फिर प्रयास करें।"},
    "smtp_not_configured_otp": {
        "en": "SMTP is not configured on this server yet, so no OTP email "
              "could be sent.",
        "hi": "इस सर्वर पर SMTP अभी सेट नहीं है, इसलिए OTP ईमेल नहीं भेजा "
              "जा सका।"},
    "otp_email_failed": {
        "en": "We could not send the OTP email. Please try again in a "
              "little while.",
        "hi": "OTP ईमेल नहीं भेजा जा सका। कृपया कुछ देर बाद फिर प्रयास करें।"},
    "otp_sent": {
        "en": "An OTP has been sent to {email}. The code is valid for "
              "{minutes} minutes.",
        "hi": "{email} पर OTP भेज दिया गया है। यह कोड {minutes} मिनट तक "
              "मान्य है।"},
    "dev_otp_detail": {
        "en": "SMTP is not configured, so no email was sent. Dev mode OTP: {otp}",
        "hi": "SMTP सेट नहीं है, इसलिए कोई ईमेल नहीं भेजा गया। "
              "Dev मोड OTP: {otp}"},
    "invalid_registration": {"en": "Invalid registration details.",
                             "hi": "पंजीकरण विवरण अमान्य है।"},
    "name_required": {"en": "Please enter your name.",
                      "hi": "कृपया अपना नाम दर्ज करें।"},
    "valid_email": {"en": "Enter a valid email address.",
                    "hi": "मान्य ईमेल पता दर्ज करें।"},
    "email_registered": {"en": "Account already exists",
                         "hi": "खाता पहले से मौजूद है"},
    "signup_start_first": {
        "en": "Please start signup by entering your name and email first.",
        "hi": "कृपया पहले अपना नाम और ईमेल दर्ज करके पंजीकरण शुरू करें।"},
    "otp_invalid": {"en": "Incorrect OTP. Please check it and try again.",
                    "hi": "OTP गलत है। कृपया जाँचकर फिर प्रयास करें।"},
    "otp_expired": {"en": "The OTP has expired. Please request a new OTP.",
                    "hi": "OTP की समय-सीमा समाप्त हो गई है। कृपया नया OTP माँगें।"},
    "otp_too_many_wrong": {
        "en": "Too many incorrect OTP attempts. Please request a new OTP.",
        "hi": "बहुत बार गलत OTP दर्ज किया गया। कृपया नया OTP माँगें।"},
    "otp_invalid_left": {
        "en": "Incorrect OTP. {left} attempt(s) remaining.",
        "hi": "OTP गलत है। {left} प्रयास शेष हैं।"},
    "email_verified_set_password": {
        "en": "Your email has been verified. Now set your password.",
        "hi": "आपका ईमेल सत्यापित हो गया है। अब अपना पासवर्ड सेट करें।"},
    "signup_session_expired": {
        "en": "Your signup session has expired. Please sign up again.",
        "hi": "आपका पंजीकरण सत्र समाप्त हो गया है। कृपया फिर से पंजीकरण करें।"},
    "password_weak_common": {
        "en": "Password must be 8+ characters and not a common password "
              "like 12345678.",
        "hi": "पासवर्ड कम से कम 8 अक्षरों का होना चाहिए और 12345678 जैसा "
              "सामान्य पासवर्ड नहीं होना चाहिए।"},
    "password_mismatch": {
        "en": "The passwords do not match. Please enter the same password "
              "in both fields.",
        "hi": "पासवर्ड एक जैसे नहीं हैं। कृपया दोनों स्थानों पर एक ही "
              "पासवर्ड दर्ज करें।"},
    "captcha_wrong": {
        "en": "Incorrect captcha. Please solve the new captcha.",
        "hi": "कैप्चा गलत है। कृपया नया कैप्चा हल करें।"},
    "account_created_detail": {
        "en": "Your account has been created. Go to the login page and "
              "log in with your email and password.",
        "hi": "आपका खाता बन गया है। लॉगिन पृष्ठ पर जाकर अपने ईमेल और "
              "पासवर्ड से लॉगिन करें।"},
    "invalid_credentials": {"en": "Invalid email or password.",
                            "hi": "ईमेल या पासवर्ड गलत है।"},
    "email_verify_pending": {
        "en": "Email verification is still pending. ",
        "hi": "ईमेल सत्यापन अभी बाकी है। "},
    "question_not_found": {"en": "question not found", "hi": "प्रश्न नहीं मिला"},
    "unknown_question": {"en": "unknown question", "hi": "अज्ञात प्रश्न"},
    "pick_answer": {"en": "pick an answer first",
                    "hi": "पहले एक उत्तर चुनें"},
    "test_in_progress": {
        "en": "This question is part of your active test. Submit the "
              "test first to see the answer.",
        "hi": "यह प्रश्न आपके चल रहे टेस्ट का हिस्सा है। उत्तर देखने "
              "के लिए पहले टेस्ट सबमिट करें।"},
    "unknown_topic": {"en": "unknown topic", "hi": "अज्ञात विषय"},
    "plan_limit": {"en": "plan limit reached",
                   "hi": "योजना की सीमा पूरी हो गई है"},
    "fresh_detail": {
        "en": "Your plan allows {limit} fresh revision sets per day. "
              "Due-card reviews are unlimited.",
        "hi": "आपकी योजना में प्रतिदिन {limit} नए अभ्यास सेट मिलते हैं। "
              "देय कार्डों की समीक्षा असीमित है।"},
    "no_questions_available": {"en": "no questions available",
                               "hi": "कोई प्रश्न उपलब्ध नहीं है"},
    "no_questions_available_detail": {
        "en": "Study a topic first (Dashboard) so a fresh set can be "
              "built from it.",
        "hi": "पहले कोई विषय पढ़ें (डैशबोर्ड), ताकि उससे नया सेट बनाया "
              "जा सके।"},
    "topic_not_found": {"en": "topic not found", "hi": "विषय नहीं मिला"},
    "period_invalid": {"en": "period must be daily or overall",
                       "hi": "अवधि daily या overall होनी चाहिए"},
    "points_rule": {
        "en": "First attempt per question counts: correct = 10 points, "
              "wrong = 2. Daily board = today's daily challenge only.",
        "hi": "प्रत्येक प्रश्न का पहला प्रयास गिना जाता है: सही = 10 अंक, "
              "गलत = 2 अंक। दैनिक सूची में केवल आज की दैनिक चुनौती है।"},
    "display_name_invalid": {
        "en": "Choose a display name of 2-30 characters (no email address).",
        "hi": "2–30 अक्षरों का प्रदर्शन नाम चुनें (ईमेल पता नहीं)।"},
    "display_name_taken": {
        "en": "That display name is taken on the leaderboard. Pick another.",
        "hi": "यह प्रदर्शन नाम लीडरबोर्ड पर पहले से लिया गया है। कोई और चुनें।"},
    "unknown_exam": {"en": "unknown exam", "hi": "अज्ञात परीक्षा"},
    "subject_not_in_exam": {
        "en": "that subject does not belong to this exam",
        "hi": "यह विषय इस परीक्षा का नहीं है"},
    "mock_detail": {
        "en": "Your plan allows {limit} mock test(s) per day. Come back "
              "tomorrow for more.",
        "hi": "आपकी योजना में प्रतिदिन {limit} मॉक टेस्ट मिलते हैं। "
              "अधिक के लिए कल फिर आएँ।"},
    "no_questions_selection": {
        "en": "no questions for that selection",
        "hi": "इस चयन के लिए कोई प्रश्न नहीं है"},
    "items_list": {"en": "items must be a non-empty list",
                   "hi": "items एक गैर-रिक्त सूची होनी चाहिए"},
    "item_object": {"en": "each item must be an object",
                    "hi": "प्रत्येक item एक object होना चाहिए"},
    "start_test_first": {
        "en": "start a test first - this submission is not tied to a "
              "served test",
        "hi": "पहले टेस्ट शुरू करें — यह जमा किसी दिए गए टेस्ट से जुड़ा "
              "नहीं है"},
    "test_already_submitted": {"en": "this test was already submitted",
                               "hi": "यह टेस्ट पहले ही जमा किया जा चुका है"},
    "pricing_note_paid": {
        "en": "Pay by UPI QR, submit your UTR, and the plan activates "
              "after a quick manual verification.",
        "hi": "UPI QR से भुगतान करें, अपना UTR जमा करें, और त्वरित मैनुअल "
              "सत्यापन के बाद योजना सक्रिय हो जाएगी।"},
    "pricing_note_free": {
        "en": "Everything is free right now - every feature unlocked, "
              "no payment, no card.",
        "hi": "अभी सब कुछ मुफ़्त है — हर सुविधा खुली है, कोई भुगतान नहीं, "
              "कोई कार्ड नहीं।"},
    "upi_flow": {"en": "use the UPI payment flow",
                 "hi": "UPI भुगतान प्रक्रिया का उपयोग करें"},
    "upi_flow_detail": {
        "en": "Pick a plan on the pricing page, pay by UPI QR and submit "
              "your UTR - activation follows verification.",
        "hi": "मूल्य पृष्ठ पर योजना चुनें, UPI QR से भुगतान करें और अपना "
              "UTR जमा करें — सत्यापन के बाद सक्रियण होगा।"},
    "everything_free": {"en": "everything is free right now",
                        "hi": "अभी सब कुछ मुफ़्त है"},
    "everything_free_detail": {
        "en": "PYQVerse is free right now - no payment needed today.",
        "hi": "PYQVerse अभी मुफ़्त है — आज कोई भुगतान आवश्यक नहीं है।"},
    "payments_soon": {"en": "payments opening soon",
                      "hi": "भुगतान जल्द शुरू होगा"},
    "payments_soon_detail": {
        "en": "UPI payments are not switched on yet.",
        "hi": "UPI भुगतान अभी चालू नहीं है।"},
    "unknown_plan": {"en": "unknown plan", "hi": "अज्ञात योजना"},
    "payment_awaiting": {
        "en": "a payment is already awaiting verification",
        "hi": "एक भुगतान पहले से सत्यापन की प्रतीक्षा में है"},
    "utr_text": {"en": "UTR must be text", "hi": "UTR टेक्स्ट होना चाहिए"},
    "utr_invalid": {
        "en": "that does not look like a UTR - it is the 12-digit "
              "reference in your UPI app's payment details",
        "hi": "यह UTR जैसा नहीं लगता — यह आपके UPI ऐप के भुगतान विवरण में "
              "दिया गया 12 अंकों का संदर्भ नंबर है"},
    "order_not_found": {"en": "order not found", "hi": "ऑर्डर नहीं मिला"},
    "order_already_status": {"en": "order is already {status}",
                             "hi": "ऑर्डर पहले से {status} स्थिति में है"},
    "utr_already": {"en": "this UTR has already been submitted",
                    "hi": "यह UTR पहले ही जमा किया जा चुका है"},
    "payments_awaiting_wait": {
        "en": "you already have payments awaiting verification - please "
              "wait for those",
        "hi": "आपके भुगतान पहले से सत्यापन की प्रतीक्षा में हैं — कृपया "
              "उनकी प्रतीक्षा करें"},
    "utr_received_detail": {
        "en": "UTR received. Your plan activates after a quick manual "
              "verification.",
        "hi": "UTR प्राप्त हुआ। त्वरित मैनुअल सत्यापन के बाद आपकी योजना "
              "सक्रिय हो जाएगी।"},
    "unknown_status": {"en": "unknown status", "hi": "अज्ञात स्थिति"},
    "decision_invalid": {"en": "decision must be approve or reject",
                         "hi": "निर्णय approve या reject होना चाहिए"},
    "order_not_pending": {"en": "order is {status}, not pending",
                          "hi": "ऑर्डर {status} स्थिति में है, pending नहीं"},
    "chapter_not_found": {"en": "chapter not found",
                          "hi": "अध्याय नहीं मिला"},
    "daily_goal_number": {"en": "daily_goal must be a number",
                          "hi": "daily_goal एक संख्या होनी चाहिए"},
    "custom_detail": {
        "en": "Your plan allows {limit} custom tests a day. Come back "
              "tomorrow for more.",
        "hi": "आपकी योजना में प्रतिदिन {limit} कस्टम टेस्ट मिलते हैं। "
              "अधिक के लिए कल फिर आएँ।"},
    "free_custom_detail": {
        "en": "Free plan allows 2 custom tests a day. Come back tomorrow "
              "for more.",
        "hi": "मुफ़्त योजना में प्रतिदिन 2 कस्टम टेस्ट मिलते हैं। अधिक के "
              "लिए कल फिर आएँ।"},
    "no_questions_match": {"en": "no questions match that selection",
                           "hi": "इस चयन से कोई प्रश्न मेल नहीं खाता"},
    "no_questions_match_detail": {
        "en": "Widen the chapters or difficulty and try again.",
        "hi": "अध्यायों या कठिनाई का दायरा बढ़ाकर फिर प्रयास करें।"},
    "notebook_name_required": {"en": "notebook name required",
                               "hi": "नोटबुक का नाम आवश्यक है"},
    "notebook_not_found": {"en": "notebook not found",
                           "hi": "नोटबुक नहीं मिली"},
    "unknown_card": {"en": "unknown card", "hi": "अज्ञात कार्ड"},
    "daily_test_detail": {
        "en": "Your daily test limit is used up. Come back tomorrow for more.",
        "hi": "आपकी दैनिक टेस्ट सीमा पूरी हो गई है। अधिक के लिए कल फिर आएँ।"},
    "no_questions_paper": {"en": "no questions for that paper",
                           "hi": "इस प्रश्नपत्र के लिए कोई प्रश्न नहीं है"},
    "exam_id_required": {"en": "exam_id required",
                         "hi": "exam_id आवश्यक है"},
    "task_title_date": {"en": "Give the task a title and a valid date.",
                        "hi": "कार्य को शीर्षक और मान्य तिथि दें।"},
    "planner_detail": {"en": "Your plan allows {limit} planner tasks.",
                       "hi": "आपकी योजना में {limit} योजनाकार कार्य मिलते हैं।"},
    "unknown_task": {"en": "unknown task", "hi": "अज्ञात कार्य"},
    "google_off": {"en": "google sign-in is turned off",
                   "hi": "Google साइन-इन बंद है"},
    "google_off_detail": {"en": "Please use email and OTP login.",
                          "hi": "कृपया ईमेल और OTP लॉगिन का उपयोग करें।"},
    "google_not_configured": {"en": "google sign-in not configured yet",
                              "hi": "Google साइन-इन अभी सेट नहीं है"},
    "google_not_configured_detail": {
        "en": "The site owner needs to add GOOGLE_CLIENT_ID (see "
              "GOOGLE-AUTH-SETUP.md). Email login works meanwhile.",
        "hi": "साइट स्वामी को GOOGLE_CLIENT_ID जोड़ना होगा (देखें "
              "GOOGLE-AUTH-SETUP.md)। इस बीच ईमेल लॉगिन काम करता है।"},
    "google_credential_missing": {"en": "missing Google credential",
                                  "hi": "Google क्रेडेंशियल अनुपस्थित है"},
    "google_credential_invalid": {"en": "invalid Google credential",
                                  "hi": "Google क्रेडेंशियल अमान्य है"},
    "reset_detail_sent": {
        "en": "If that email has an account, a reset link is on its way.",
        "hi": "यदि उस ईमेल पर खाता है, तो रीसेट लिंक भेजा जा रहा है।"},
    "reset_not_configured_detail": {
        "en": "Password-reset email is not configured on this server yet, "
              "so no email could be sent. Please contact the site owner.",
        "hi": "इस सर्वर पर पासवर्ड-रीसेट ईमेल अभी सेट नहीं है, इसलिए कोई "
              "ईमेल नहीं भेजा जा सका। कृपया साइट स्वामी से संपर्क करें।"},
    "reset_dev_detail": {
        "en": "SMTP is not configured, so no email was sent. Dev mode: "
              "use the reset link returned here.",
        "hi": "SMTP सेट नहीं है, इसलिए कोई ईमेल नहीं भेजा गया। Dev मोड: "
              "यहाँ दिया गया रीसेट लिंक उपयोग करें।"},
    "password_weak": {
        "en": "Password must be 8+ characters and not a common password.",
        "hi": "पासवर्ड कम से कम 8 अक्षरों का होना चाहिए और सामान्य "
              "पासवर्ड नहीं होना चाहिए।"},
    "reset_link_invalid": {"en": "invalid or already-used reset link",
                           "hi": "रीसेट लिंक अमान्य है या पहले ही उपयोग "
                                 "किया जा चुका है"},
    "reset_link_expired": {
        "en": "reset link expired \u2014 request a new one",
        "hi": "रीसेट लिंक की समय-सीमा समाप्त हो गई है — नया लिंक माँगें"},
    "password_changed_detail": {
        "en": "Your password has been changed. Please log in with your "
              "new password.",
        "hi": "आपका पासवर्ड बदल गया है। कृपया अपने नए पासवर्ड से लॉगिन करें।"},
}


def norm_lang(value):
    """'hi' / 'en' for a recognisable language tag, else None."""
    if not isinstance(value, str):
        return None
    v = value.strip().lower().replace("_", "-")
    if v == "hi" or v.startswith("hi-"):
        return "hi"
    if v == "en" or v.startswith("en-"):
        return "en"
    return None


def _strong_lang(data=None):
    """Explicitly requested language: JSON body, ?lang=, X-Lang header."""
    if isinstance(data, dict):
        lang = norm_lang(data.get("lang"))
        if lang:
            return lang
    try:
        lang = norm_lang(request.args.get("lang"))
        if lang:
            return lang
        lang = norm_lang(request.headers.get("X-Lang")
                         or request.headers.get("X-Language"))
        if lang:
            return lang
        body = request.get_json(force=False, silent=True)
        if isinstance(body, dict):
            return norm_lang(body.get("lang"))
    except Exception:
        pass
    return None


def _accept_lang():
    try:
        first = (request.headers.get("Accept-Language") or "").split(",")[0]
        return norm_lang(first.split(";")[0])
    except Exception:
        return None


def resolve_lang(data=None, user=None, fallback=None):
    """Requested language first, then the stored user language, then
    Accept-Language; English is the default."""
    lang = _strong_lang(data)
    if lang:
        return lang
    if isinstance(user, dict):
        lang = norm_lang(user.get("lang"))
        if lang:
            return lang
    lang = norm_lang(fallback)
    if lang:
        return lang
    try:
        lang = norm_lang(getattr(g, "lang", None))
        if lang:
            return lang
        current = getattr(g, "user", None)
        if isinstance(current, dict):
            lang = norm_lang(current.get("lang"))
            if lang:
                return lang
    except Exception:
        pass
    return _accept_lang() or "en"


def remember_lang(lang):
    """Pin the resolved language for this request (stored-user cases
    where the caller is not authenticated yet)."""
    lang = norm_lang(lang) or "en"
    try:
        g.lang = lang
    except Exception:
        pass
    return lang


def msg(key, lang=None, **fmt):
    """Localised user-facing message; English unless lang is 'hi'."""
    entry = MESSAGES[key]
    text = entry[norm_lang(lang) or resolve_lang()]
    return text.format(**fmt) if fmt else text


# Exam catalogue, grouped by category. This is the single source of truth
# for exam codes/names/order: seeding, /api/exams, /api/overview and
# /api/chapters all derive from it, so a new exam only needs an entry here
# (plus its seed questions) and every picker/tree/test builder picks it up.
# Exams listed here with zero questions in the DB are reported as
# "coming soon" (available=False, real count 0) - never with invented counts.
EXAM_CATEGORIES = [
    ("Engineering", [
        ("GATE-EC", "GATE EC (Electronics & Communication)"),
        ("GATE-CS", "GATE CS (Computer Science)"),
        ("GATE-ME", "GATE ME (Mechanical)"),
        ("GATE-EE", "GATE EE (Electrical)"),
        ("GATE-CE", "GATE CE (Civil)"),
        ("GATE-IN", "GATE IN (Instrumentation)"),
        ("GATE-CH", "GATE CH (Chemical)"),
        ("GATE-DA", "GATE DA (Data Science & AI)"),
        ("ESE-EC", "ESE Electronics & Telecommunication"),
        ("ESE-EE", "ESE Electrical"),
        ("ESE-ME", "ESE Mechanical"),
        ("ESE-CE", "ESE Civil"),
        ("JEE-MAIN", "JEE Main"),
        ("JEE-ADVANCED", "JEE Advanced"),
    ]),
    ("Medical", [
        ("NEET", "NEET-UG"),
    ]),
    ("Govt Jobs · Central", [
        ("UPSC-CSE", "UPSC Civil Services"),
        ("UPSC-CAPF", "UPSC CAPF Assistant Commandant"),
        ("UPSC-EPFO", "UPSC EPFO"),
        ("UPSC-CMS", "UPSC CMS (Medical)"),
        ("UPSC-CISF", "UPSC CISF LDCE"),
        ("UPSC-GEOSC", "UPSC Geo-Scientist"),
    ]),
    ("Govt Jobs · SSC", [
        ("SSC-CGL", "SSC CGL"),
        ("SSC-CHSL", "SSC CHSL"),
        ("SSC-MTS", "SSC MTS"),
        ("SSC-GD", "SSC GD Constable"),
        ("SSC-JE", "SSC JE"),
    ]),
    ("Govt Jobs · Railway", [
        ("RRB-NTPC", "RRB NTPC"),
        ("RRB-GROUP-D", "RRB Group D"),
        ("RRB-JE", "RRB JE"),
    ]),
    ("Banking", [
        ("BANKING", "Banking (IBPS / SBI PO)"),
        ("IBPS-CLERK", "IBPS Clerk"),
        ("SBI-CLERK", "SBI Clerk"),
        ("RBI-ASSISTANT", "RBI Assistant"),
        ("LIC-AAO", "LIC AAO"),
    ]),
    ("Police & Defence", [
        ("NDA", "NDA"),
        ("CDS", "CDS"),
        ("AFCAT", "AFCAT"),
        ("AGNIVEER", "Indian Army Agniveer"),
        ("DELHI-POLICE", "Delhi Police"),
        ("UP-POLICE", "UP Police"),
        ("MP-POLICE", "MP Police"),
        ("BIHAR-POLICE", "Bihar Police"),
    ]),
    ("State PSC", [
        ("MPPSC", "MPPSC (Madhya Pradesh)"),
        ("MPPSC-FOREST", "MPPSC Forest Service"),
        ("MPPSC-AP", "MPPSC Assistant Professor"),
        ("MPPSC-AE", "MPPSC State Engineering Service"),
        ("UPPSC", "UPPSC (Uttar Pradesh)"),
        ("BPSC", "BPSC (Bihar)"),
        ("RAS", "RAS (Rajasthan PSC)"),
        ("UKPSC", "UKPSC (Uttarakhand)"),
        ("JPSC", "JPSC (Jharkhand)"),
        ("CGPSC", "CGPSC (Chhattisgarh)"),
        ("ODISHA-PSC", "Odisha PSC"),
        ("WBPSC", "WBPSC (West Bengal)"),
        ("MPSC", "MPSC (Maharashtra)"),
        ("GPSC", "GPSC (Gujarat)"),
        ("KPSC", "KPSC (Karnataka)"),
        ("TNPSC", "TNPSC (Tamil Nadu)"),
        ("KERALA-PSC", "Kerala PSC"),
        ("APPSC", "APPSC (Andhra Pradesh)"),
        ("TSPSC", "TSPSC (Telangana)"),
        ("PUNJAB-PSC", "Punjab PSC"),
        ("HIMACHAL-PSC", "Himachal PSC"),
        ("ASSAM-PSC", "Assam PSC"),
    ]),
    ("State Govt Jobs", [
        ("BIHAR-SSC", "Bihar SSC"),
        ("HARYANA-SSC", "Haryana SSC"),
        ("PATWARI", "Patwari (MP / UP)"),
        ("LEKHPAL", "UP Lekhpal"),
        ("FOREST-GUARD", "Forest Guard"),
        ("ANGANWADI", "Anganwadi Supervisor"),
    ]),
    ("Law", [
        ("CLAT", "CLAT"),
    ]),
    ("Teaching & Research", [
        ("CTET", "CTET"),
        ("DSSSB", "DSSSB"),
        ("KVS-NVS", "KVS / NVS Teacher"),
        ("UGC-NET", "UGC NET (Paper 1 + subjects)"),
        ("CSIR-NET", "CSIR NET (Life Sciences)"),
    ]),
    ("Boards", [
        ("CBSE-BOARD", "CBSE Board (Class 10 & 12)"),
    ]),
    ("Management", [
        ("CAT", "CAT (MBA)"),
    ]),
    ("University", [
        ("CUET", "CUET-UG"),
    ]),
]
EXAM_NAMES = {code: name for _cat, exams in EXAM_CATEGORIES for code, name in exams}

# --------------------------------------------------------------------------
# Stream-wise Updates (founder decision, 14 Dec 2026): jobs, exam dates,
# admit cards, results and notifications per exam/stream. An update is
# tagged either with one catalogue exam code (GATE-EC) or with a family
# code (GATE) that applies to every exam in that family - a GATE-EC
# student sees GATE-EC updates AND all-GATE updates (exam dates, PSU
# jobs), never another stream's noise. Seed rows live in
# seed/updates.json (verified official notices only); the founder adds
# more from the Super Admin panel. Expired updates (last/event date
# passed) are never shown as active.
# --------------------------------------------------------------------------
UPDATE_CATEGORIES = ("job", "exam_date", "admit_card", "result",
                     "notification")
UPDATE_FAMILIES = {
    "GATE": "GATE (all branches)",
    "ESE": "ESE / IES (all branches)",
    "JEE": "JEE (Main + Advanced)",
    "SSC": "SSC (all exams)",
    "RRB": "Railway RRB (all exams)",
    "BANKING-ALL": "Banking (all exams)",
}
# catalogue code -> family code it also receives updates from
_EXAM_FAMILY = {}
for _code in EXAM_NAMES:
    if _code.startswith("GATE-"):
        _EXAM_FAMILY[_code] = "GATE"
    elif _code.startswith("ESE-"):
        _EXAM_FAMILY[_code] = "ESE"
    elif _code.startswith("JEE-"):
        _EXAM_FAMILY[_code] = "JEE"
    elif _code.startswith("SSC-"):
        _EXAM_FAMILY[_code] = "SSC"
    elif _code.startswith("RRB-"):
        _EXAM_FAMILY[_code] = "RRB"
    elif _code in ("BANKING", "IBPS-CLERK", "SBI-CLERK",
                   "RBI-ASSISTANT", "LIC-AAO"):
        _EXAM_FAMILY[_code] = "BANKING-ALL"


def update_exam_codes_for(code):
    """Update tags that apply to a selected exam: itself + its family.
    Selecting a family returns the family tag plus every member exam."""
    if code in UPDATE_FAMILIES:
        return [code] + [c for c, f in _EXAM_FAMILY.items() if f == code]
    codes = [code]
    fam = _EXAM_FAMILY.get(code)
    if fam:
        codes.append(fam)
    return codes

EXAM_CATEGORY = {code: cat for cat, exams in EXAM_CATEGORIES for code, _n in exams}
_CATEGORY_ORDER = {cat: i for i, (cat, _e) in enumerate(EXAM_CATEGORIES)}
_EXAM_ORDER = {code: i for i, code in enumerate(EXAM_NAMES)}


def exam_category(code):
    """Category for any exam code; unknown codes fall back to 'Other'."""
    return EXAM_CATEGORY.get(code, "Other")


def exam_sort_key(code):
    return (_CATEGORY_ORDER.get(exam_category(code), 99),
            _EXAM_ORDER.get(code, 999), code)


def categories_payload(db):
    """Category -> exams tree with REAL DB counts. Catalogue exams with no
    questions yet appear with questions=0 / coming_soon=True; DB exams that
    are not in the catalogue yet appear under 'Other'. Nothing is invented."""
    rows = db.execute(
        """SELECT e.id, e.code, e.name, COUNT(q.id) AS n
           FROM exams e LEFT JOIN questions q ON q.exam_id = e.id
           GROUP BY e.id, e.code, e.name""").fetchall()
    in_db = {r["code"]: r for r in rows}
    out = []
    for cat, exams in EXAM_CATEGORIES:
        entries = []
        for code, name in exams:
            row = in_db.pop(code, None)
            n = row["n"] if row else 0
            entries.append({
                "id": row["id"] if row else None, "code": code,
                "name": row["name"] if row else name, "category": cat,
                "questions": n, "available": n > 0, "coming_soon": n == 0,
            })
        out.append({"name": cat, "exams": entries,
                    "questions": sum(e["questions"] for e in entries)})
    if in_db:  # seeded exams not in the catalogue yet - still fully usable
        entries = [{"id": r["id"], "code": r["code"], "name": r["name"],
                    "category": "Other", "questions": r["n"],
                    "available": r["n"] > 0, "coming_soon": r["n"] == 0}
                   for r in sorted(in_db.values(),
                                   key=lambda r: exam_sort_key(r["code"]))]
        out.append({"name": "Other", "exams": entries,
                    "questions": sum(e["questions"] for e in entries)})
    return out

PLANS = {
    "free": {
        "name": "Free",
        "price_inr": 0,
        "fresh_sets_per_day": 2,
        "mocks_per_day": 1,
        "mock_max_questions": 15,
        "custom_tests_per_day": 2,
        "mistakes_shown": 20,
        "flashcards_shown": 60,
        "notes_shown": None,  # notes free for every subject, founder decision
        "planner_tasks": 10,
        "full_paper": False,
        "full_analysis": False,
    },
    # Dormant paid plan (backend only, not shown in the UI while
    # everything is free): one plan, everything unlimited.
    "pro49": {
        "name": "Pro",
        "price_inr": 49,
        "fresh_sets_per_day": None,  # unlimited
        "mocks_per_day": None,
        "mock_max_questions": 100,
        "custom_tests_per_day": None,
        "mistakes_shown": None,
        "flashcards_shown": None,
        "notes_shown": None,
        "planner_tasks": None,
        "full_paper": True,
        "full_analysis": True,
    },
}
# Legacy accounts created under the old single "pro" plan keep full access.
PLAN_ALIASES = {"pro": "pro49"}


def normalise_plan(plan):
    plan = PLAN_ALIASES.get(plan, plan)
    return plan if plan in PLANS else "free"


def effective_plan(user):
    """Plan whose limits apply. Early-access period (payments off): every
    logged-in user gets full unlimited limits - everything is free for now. Guests
    keep the Free preview caps."""
    if user and not PAYMENTS_ENABLED:
        return "pro49"
    return normalise_plan(user.get("plan")) if user else "free"


def limits_for(user):
    return PLANS[effective_plan(user)]

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 1024 * 1024  # 1 MB request cap
# Exactly one trusted proxy hop (Render). ProxyFix rewrites remote_addr
# from the LAST X-Forwarded-For entry the proxy appended, so a client
# cannot spoof its IP by sending its own X-Forwarded-For header (H1).
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=0)

# --- Sentry error monitoring (optional, SENTRY_DSN-gated) ----------------
# Errors only (no tracing: keeps the free 5k errors/month quota for real
# bugs). Personal data must never reach Sentry: data_collection is
# restricted to the minimum (sentry-sdk 3.x defaults collect bodies,
# headers, cookies, query params and frame variables) and
# _sentry_before_send scrubs anything password/token/otp/email-shaped
# that still slips through before an event leaves.
_SENTRY_SCRUB_KEYS = ("password", "passwd", "passhash", "token", "otp",
                      "secret", "authorization", "cookie", "api_key",
                      "api-key", "email", "utr", "upi")


def _sentry_scrub(value, depth=0):
    if depth > 6:
        return "[scrubbed]"
    if isinstance(value, dict):
        return {k: ("[scrubbed]" if any(s in str(k).lower()
                                         for s in _SENTRY_SCRUB_KEYS)
                    else _sentry_scrub(v, depth + 1))
                for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_sentry_scrub(v, depth + 1) for v in value]
    return value


def _sentry_before_send(event, hint):
    try:
        req = event.get("request") or {}
        for field in ("data", "cookies", "headers", "query_string"):
            if field in req:
                req[field] = "[scrubbed]"
        if "user" in event:
            event["user"] = {}
        for field in ("extra", "contexts", "breadcrumbs"):
            if field in event:
                event[field] = _sentry_scrub(event[field])
    except Exception:
        return None  # if scrubbing itself fails, drop the event
    return event


SENTRY_ENABLED = False
if SENTRY_DSN:
    try:
        import sentry_sdk
        from sentry_sdk.integrations.flask import FlaskIntegration
        sentry_sdk.init(
            dsn=SENTRY_DSN,
            integrations=[FlaskIntegration()],
            data_collection={
                "user_info": False,
                "http_bodies": [],
                "cookies": {"mode": "off"},
                "http_headers": {"request": {"mode": "off"}},
                "url_query_params": {"mode": "off"},
                "stack_frame_variables": False,
                "database_query_data": False,
            },
            max_request_body_size="never",
            traces_sample_rate=0,
            before_send=_sentry_before_send,
            environment="production" if IS_PRODUCTION else "development",
        )
        SENTRY_ENABLED = True
    except Exception as e:  # bad DSN / missing package: app must still run
        print(f"WARNING: Sentry disabled ({e}).", file=sys.stderr)


@app.after_request
def _security_headers(resp):
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    resp.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    resp.headers.setdefault("Permissions-Policy",
                            "camera=(), microphone=(), geolocation=()")
    resp.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    resp.headers.setdefault("Cross-Origin-Resource-Policy", "same-origin")
    if request.is_secure or IS_PRODUCTION:
        resp.headers.setdefault(
            "Strict-Transport-Security",
            "max-age=31536000; includeSubDomains")
    google = " https://accounts.google.com" if GOOGLE_LOGIN_ENABLED else ""
    gimg = " https://*.googleusercontent.com" if GOOGLE_LOGIN_ENABLED else ""
    # PostHog analytics hosts, only when a key is configured.
    ph_script = f" {POSTHOG_ASSETS_HOST}" if POSTHOG_KEY else ""
    ph_connect = (f" {POSTHOG_HOST} {POSTHOG_ASSETS_HOST}"
                  if POSTHOG_KEY else "")
    resp.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; "
        f"script-src 'self'{google}{ph_script}; "
        f"style-src 'self' 'unsafe-inline'{google}; "
        f"img-src 'self' data:{gimg}; "
        f"frame-src{google or chr(32) + chr(39) + 'none' + chr(39)}; "
        f"connect-src 'self'{google}{ph_connect}; "
        "base-uri 'self'; form-action 'self'; frame-ancestors 'self'; "
        "object-src 'none'")
    if request.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    resp.headers.pop("Server", None)
    return resp


@app.before_request
def _global_rate_limits():
    """M12: blanket limits so no endpoint is unlimited. Auth endpoints
    keep their own stricter buckets on top of these."""
    if not request.path.startswith("/api/"):
        return None
    if request.method == "GET":
        if rate_limited(f"api-get:{client_ip()}", 600):
            return too_many()
    elif request.path not in ("/api/login", "/api/register",
                              "/api/forgot-password"):
        auth = request.headers.get("Authorization", "")
        who = ("u:" + hashlib.sha256(auth.encode()).hexdigest()[:16]
               if auth.startswith("Bearer ") else "ip:" + client_ip())
        if rate_limited(f"api-write:{who}", 300):
            return too_many()
    return None


@app.errorhandler(400)
@app.errorhandler(405)
@app.errorhandler(413)
@app.errorhandler(500)
def _json_errors(err):
    code = getattr(err, "code", 500) or 500
    if code >= 500:
        # Admin alert (dedupe 30 min per problem+endpoint). Detail goes
        # to the founder's inbox only; the user response stays generic.
        orig = getattr(err, "original_exception", None) or err
        is_db = isinstance(orig, sqlite3.Error) or \
            type(orig).__module__.startswith("psycopg")
        where = f"{request.method} {request.path}"
        try:
            _alert_admin(
                f"{'database_error' if is_db else 'server_error'}:{where}",
                "Database error" if is_db else "Server error (500)",
                f"{type(orig).__name__}: {orig}",
                where)
        except Exception:
            pass  # alerting must never break the error response
    if request.path.startswith("/api/"):
        return jsonify({"error": msg("bad_request" if code < 500 else "server_error")}), code
    return err


# --- tiny in-memory rate limiter (single-worker deployment) ---------------
_RATE = {}
_RATE_LOCK = threading.Lock()
_LIMIT_LOCK = threading.Lock()  # serialises free-plan check+bump


_RATE_MAX_BUCKETS = 10000
_rate_calls = [0]


def rate_limited(bucket, limit, window=60):
    """True when `bucket` already made `limit` calls in the last window.
    Expired buckets are purged periodically and the dict is size-capped
    so spoofed keys cannot grow memory without bound (M5)."""
    now = time.time()
    with _RATE_LOCK:
        _rate_calls[0] += 1
        if _rate_calls[0] % 200 == 0 or len(_RATE) > _RATE_MAX_BUCKETS:
            for key in [k for k, v in _RATE.items()
                        if not v or now - v[-1] >= 3600]:
                del _RATE[key]
            while len(_RATE) > _RATE_MAX_BUCKETS:
                _RATE.pop(next(iter(_RATE)))
        hits = [t for t in _RATE.get(bucket, []) if now - t < window]
        if len(hits) >= limit:
            _RATE[bucket] = hits
            return True
        hits.append(now)
        _RATE[bucket] = hits
        return False


def client_ip():
    # ProxyFix (x_for=1) has already resolved remote_addr from the one
    # trusted proxy hop; never read X-Forwarded-For directly (H1).
    return request.remote_addr or "unknown"


def too_many():
    return jsonify({"error": msg("too_many")}), 429


def body_str(data, key, maxlen=1000):
    """String field or None when the JSON type is wrong (no 500s)."""
    v = data.get(key)
    if v is None:
        return ""
    if not isinstance(v, str):
        return None
    return v[:maxlen]


# --------------------------------------------------------------------------
# Database: SQLite locally, Postgres when DATABASE_URL is set (Render).
# A thin wrapper normalises rows to dict-like objects and translates the
# few SQLite-isms used below (? placeholders, INSERT OR IGNORE, LIKE,
# date(datetime(ts, '+5 hours', '30 minutes'))) so the same queries run on both engines.
# --------------------------------------------------------------------------
def _schema(postgres):
    pk = "SERIAL PRIMARY KEY" if postgres else "INTEGER PRIMARY KEY"
    now = "CURRENT_TIMESTAMP" if postgres else "(datetime('now'))"
    return f"""
CREATE TABLE IF NOT EXISTS exams (
    id {pk}, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS subjects (
    id {pk}, exam_id INTEGER NOT NULL REFERENCES exams(id),
    name TEXT NOT NULL, UNIQUE(exam_id, name));
CREATE TABLE IF NOT EXISTS topics (
    id {pk}, subject_id INTEGER NOT NULL REFERENCES subjects(id),
    name TEXT NOT NULL, UNIQUE(subject_id, name));
CREATE TABLE IF NOT EXISTS questions (
    id {pk},
    exam_id INTEGER NOT NULL REFERENCES exams(id),
    subject_id INTEGER NOT NULL REFERENCES subjects(id),
    topic_id INTEGER NOT NULL REFERENCES topics(id),
    year INTEGER, type TEXT NOT NULL DEFAULT 'MCQ',
    text TEXT NOT NULL, options TEXT, answer TEXT NOT NULL,
    solution TEXT, difficulty INTEGER NOT NULL DEFAULT 2, source TEXT,
    text_hi TEXT, options_hi TEXT, solution_hi TEXT,
    chapter TEXT, session TEXT, shift TEXT, paper TEXT);
CREATE TABLE IF NOT EXISTS users (
    id {pk}, email TEXT UNIQUE NOT NULL, passhash TEXT,
    name TEXT, google_sub TEXT,
    email_verified INTEGER NOT NULL DEFAULT 0,
    daily_goal INTEGER NOT NULL DEFAULT 20,
    display_name TEXT,
    leaderboard_opt_in INTEGER NOT NULL DEFAULT 0,
    target_exam_id INTEGER REFERENCES exams(id) ON DELETE SET NULL,
    plan TEXT NOT NULL DEFAULT 'free', plan_since TEXT, plan_until TEXT,
    lang TEXT NOT NULL DEFAULT 'en',
    token_version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT {now});
CREATE TABLE IF NOT EXISTS attempts (
    id {pk}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    correct INTEGER NOT NULL, chosen TEXT, ts TEXT NOT NULL DEFAULT {now});
CREATE TABLE IF NOT EXISTS bookmarks (
    id {pk}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    UNIQUE(user_id, question_id));
CREATE TABLE IF NOT EXISTS revision_cards (
    id {pk}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    interval_days REAL NOT NULL DEFAULT 0, ease REAL NOT NULL DEFAULT 2.5,
    due_date TEXT NOT NULL, reps INTEGER NOT NULL DEFAULT 0,
    UNIQUE(user_id, question_id));
CREATE TABLE IF NOT EXISTS study_logs (
    id {pk}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    date TEXT NOT NULL, UNIQUE(user_id, topic_id, date));
CREATE TABLE IF NOT EXISTS usage_counters (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, date TEXT NOT NULL, kind TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, date, kind));
CREATE TABLE IF NOT EXISTS revision_served (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, date TEXT NOT NULL,
    question_ids TEXT NOT NULL DEFAULT '[]', PRIMARY KEY (user_id, date));
CREATE TABLE IF NOT EXISTS notebooks (
    id {pk}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT {now});
CREATE TABLE IF NOT EXISTS notebook_questions (
    notebook_id INTEGER NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    added_at TEXT NOT NULL DEFAULT {now},
    PRIMARY KEY (notebook_id, question_id));
CREATE TABLE IF NOT EXISTS daily_challenges (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, date TEXT NOT NULL,
    question_ids TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (user_id, date));
CREATE TABLE IF NOT EXISTS test_results (
    id {pk}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'mock', title TEXT,
    score INTEGER NOT NULL, total INTEGER NOT NULL,
    seconds_taken INTEGER, created_at TEXT NOT NULL DEFAULT {now});
CREATE TABLE IF NOT EXISTS test_result_items (
    id {pk}, result_id INTEGER NOT NULL REFERENCES test_results(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE, chosen TEXT,
    correct INTEGER NOT NULL, seconds INTEGER);
CREATE TABLE IF NOT EXISTS flashcard_reviews (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, card_id TEXT NOT NULL,
    known INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT {now},
    PRIMARY KEY (user_id, card_id));
CREATE TABLE IF NOT EXISTS study_tasks (
    id {pk}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL, date TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT {now});
CREATE TABLE IF NOT EXISTS test_sessions (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'mock', question_ids TEXT NOT NULL,
    total_seconds INTEGER, created_at TEXT NOT NULL DEFAULT {now},
    submitted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS payment_orders (
    id {pk}, ref TEXT UNIQUE NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan TEXT NOT NULL, amount INTEGER NOT NULL,
    utr TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'created',
    created_at TEXT NOT NULL DEFAULT {now},
    decided_at TEXT, decided_by TEXT);
CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id);
CREATE INDEX IF NOT EXISTS idx_payment_orders_status ON payment_orders(status);
CREATE TABLE IF NOT EXISTS password_resets (
    id {pk}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL, expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS login_otps (
    id {pk}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    otp_hash TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT 'login',
    expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT {now});
CREATE INDEX IF NOT EXISTS idx_login_otps_user ON login_otps(user_id, used);
CREATE TABLE IF NOT EXISTS pending_signups (
    id {pk}, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    otp_hash TEXT NOT NULL, expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    lang TEXT NOT NULL DEFAULT 'en',
    created_at TEXT NOT NULL DEFAULT {now});
CREATE TABLE IF NOT EXISTS captchas (
    id TEXT PRIMARY KEY, answer_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT {now});
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub
    ON users(google_sub) WHERE google_sub IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_questions_exam ON questions(exam_id);
CREATE INDEX IF NOT EXISTS idx_questions_subject ON questions(subject_id);
CREATE INDEX IF NOT EXISTS idx_questions_topic ON questions(topic_id);
CREATE INDEX IF NOT EXISTS idx_questions_year ON questions(year);
CREATE INDEX IF NOT EXISTS idx_questions_chapter ON questions(chapter);
CREATE INDEX IF NOT EXISTS idx_questions_session ON questions(session);
CREATE INDEX IF NOT EXISTS idx_questions_shift ON questions(shift);
CREATE INDEX IF NOT EXISTS idx_questions_paper ON questions(paper);
CREATE INDEX IF NOT EXISTS idx_subjects_exam ON subjects(exam_id);
CREATE INDEX IF NOT EXISTS idx_topics_subject ON topics(subject_id);
CREATE INDEX IF NOT EXISTS idx_attempts_user_q ON attempts(user_id, question_id);
CREATE INDEX IF NOT EXISTS idx_notebooks_user ON notebooks(user_id);
CREATE INDEX IF NOT EXISTS idx_test_results_user ON test_results(user_id);
CREATE INDEX IF NOT EXISTS idx_study_tasks_user ON study_tasks(user_id);
CREATE INDEX IF NOT EXISTS idx_test_sessions_user ON test_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);
CREATE INDEX IF NOT EXISTS idx_password_resets_hash ON password_resets(token_hash);
CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id);
CREATE INDEX IF NOT EXISTS idx_revision_cards_user ON revision_cards(user_id);
CREATE TABLE IF NOT EXISTS used_signup_tokens (
    jti TEXT PRIMARY KEY, used_at TEXT NOT NULL DEFAULT {now});
CREATE TABLE IF NOT EXISTS exam_updates (
    id {pk}, seed_key TEXT UNIQUE,
    exam_code TEXT NOT NULL, category TEXT NOT NULL,
    title TEXT NOT NULL, title_hi TEXT,
    summary TEXT, summary_hi TEXT,
    source_name TEXT, source_url TEXT NOT NULL,
    posted_date TEXT, last_date TEXT, event_date TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT {now});
CREATE INDEX IF NOT EXISTS idx_exam_updates_exam
    ON exam_updates(exam_code, is_active, deleted);
"""


class Row(dict):
    """Dict row that also supports positional access (row[0])."""
    def __getitem__(self, key):
        if isinstance(key, int):
            return list(self.values())[key]
        return super().__getitem__(key)


class Cursor:
    def __init__(self, cur, postgres):
        self._cur = cur
        self._pg = postgres
        self.lastrowid = getattr(cur, "lastrowid", None)
        self.rowcount = getattr(cur, "rowcount", -1)

    def _wrap(self, row):
        if row is None:
            return None
        if isinstance(row, dict):
            return Row(row)
        cols = [d[0] for d in self._cur.description]
        return Row(zip(cols, row))

    def fetchone(self):
        return self._wrap(self._cur.fetchone())

    def fetchall(self):
        return [self._wrap(r) for r in self._cur.fetchall()]

    def fetchmany(self, n=2000):
        return [self._wrap(r) for r in self._cur.fetchmany(n)]

    def __iter__(self):
        # Stream in batches: fetchall() on the questions table (250k+
        # rows) blew Render's 512MB and OOM-restarted the instance.
        while True:
            rows = self.fetchmany()
            if not rows:
                return
            yield from rows


def _translate_pg(sql):
    ignore = "INSERT OR IGNORE INTO" in sql
    sql = sql.replace("INSERT OR IGNORE INTO", "INSERT INTO")
    sql = sql.replace(" LIKE ", " ILIKE ")
    # IST calendar date of a UTC ts, bare (ts) or table-aliased (a.ts -
    # the daily leaderboard). The aliased spelling used to slip through
    # untranslated and 500 on Postgres: datetime() does not exist there.
    sql = re.sub(
        r"date\(datetime\(((?:\w+\.)?ts), '\+5 hours', '30 minutes'\)\)",
        r"date((\1::timestamp) + interval '5 hours 30 minutes')::text",
        sql)
    sql = sql.replace("%", "%%").replace("?", "%s")
    if ignore:
        sql = sql.rstrip().rstrip(";") + " ON CONFLICT DO NOTHING"
    return sql


_PG_POOL = []
_PG_POOL_LOCK = threading.Lock()
_PG_POOL_MAX = 5


def _pg_connect():
    import psycopg
    from psycopg.rows import dict_row
    url = DATABASE_URL
    host = urllib.parse.urlparse(url).hostname or ""
    # Enforce TLS for any real (dotted) external host - Neon/Supabase -
    # so credentials/data never travel in plaintext (M13). Render's
    # internal hostname has no dot and stays on the private network.
    if "." in host and host not in ("localhost",) and "sslmode=" not in url:
        url += ("&" if "?" in url else "?") + "sslmode=require"
    return psycopg.connect(url, row_factory=dict_row, connect_timeout=5)


class DB:
    def __init__(self):
        self.postgres = USE_POSTGRES
        if self.postgres:
            with _PG_POOL_LOCK:
                self._conn = _PG_POOL.pop() if _PG_POOL else None
            if self._conn is None or self._conn.closed:
                self._conn = _pg_connect()
        else:
            self._conn = sqlite3.connect(DB_PATH, timeout=5)
            self._conn.execute("PRAGMA foreign_keys = ON")
            self._conn.execute("PRAGMA busy_timeout = 5000")

    def execute(self, sql, params=()):
        if self.postgres:
            cur = self._conn.execute(_translate_pg(sql), tuple(params))
        else:
            cur = self._conn.execute(sql, tuple(params))
        return Cursor(cur, self.postgres)

    def commit(self):
        self._conn.commit()

    def rollback(self):
        self._conn.rollback()

    def close(self):
        if self.postgres:
            try:
                self._conn.rollback()
            except Exception:
                pass
            with _PG_POOL_LOCK:
                if len(_PG_POOL) < _PG_POOL_MAX and not self._conn.closed:
                    _PG_POOL.append(self._conn)
                    return
        self._conn.close()


def get_db():
    if "db" not in g:
        g.db = DB()
    return g.db


@app.teardown_appcontext
def close_db(exc=None):
    db = g.pop("db", None)
    if db is not None:
        if exc is not None:
            try:
                db.rollback()
            except Exception:
                pass
        db.close()


IST = timezone(timedelta(hours=5, minutes=30))


def today_ist():
    """The app's users are in India: 'today' (streak/goal/daily) is IST,
    not server-local/UTC, so the day flips at IST midnight."""
    return datetime.now(IST).date()


def today_str():
    return today_ist().isoformat()


_SEED_CACHE = None


def load_seed_items():
    """Read the merged bank, falling back to per-chunk part files."""
    global _SEED_CACHE
    if _SEED_CACHE is not None:
        return _SEED_CACHE
    items = []
    if os.path.isdir(SEED_PARTS_DIR):
        for name in sorted(os.listdir(SEED_PARTS_DIR)):
            if name.endswith(".json"):
                with open(os.path.join(SEED_PARTS_DIR, name), encoding="utf-8") as fh:
                    items.extend(json.load(fh))
    if not items and os.path.exists(SEED_PATH):
        with open(SEED_PATH, encoding="utf-8") as fh:
            items = json.load(fh)
    _SEED_CACHE = items
    return items



# --------------------------------------------------------------------------
# Stream-wise Updates: validation, serialisation, seed sync
# --------------------------------------------------------------------------
_UPDATE_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _update_date(value):
    """ISO date string or None; raises ValueError on a malformed date."""
    if value is None or value == "":
        return None
    if not isinstance(value, str) or not _UPDATE_DATE_RE.match(value.strip()):
        raise ValueError("bad date")
    return date.fromisoformat(value.strip()).isoformat()


def validate_update_payload(data):
    """Clean an admin/seed update payload. Returns dict or None when
    invalid. Source link must be https (official notices) - a
    javascript:/data: URL can never reach the page."""
    if not isinstance(data, dict):
        return None
    exam_code = body_str(data, "exam_code", 40)
    category = body_str(data, "category", 30)
    title = body_str(data, "title", 220)
    title_hi = body_str(data, "title_hi", 220)
    summary = body_str(data, "summary", 600)
    summary_hi = body_str(data, "summary_hi", 600)
    source_name = body_str(data, "source_name", 120)
    source_url = body_str(data, "source_url", 500)
    if None in (exam_code, category, title, title_hi, summary,
                summary_hi, source_name, source_url):
        return None
    exam_code = exam_code.strip().upper()
    category = category.strip().lower()
    title = title.strip()
    source_url = source_url.strip()
    if exam_code not in EXAM_NAMES and exam_code not in UPDATE_FAMILIES:
        return None
    if category not in UPDATE_CATEGORIES:
        return None
    if len(title) < 5:
        return None
    parsed = urllib.parse.urlparse(source_url)
    if parsed.scheme != "https" or not parsed.netloc or \
            any(c in source_url for c in '<>"\' \t\n'):
        return None
    try:
        posted = _update_date(data.get("posted_date"))
        last = _update_date(data.get("last_date"))
        event = _update_date(data.get("event_date"))
    except ValueError:
        return None
    return {
        "exam_code": exam_code, "category": category, "title": title,
        "title_hi": title_hi.strip() or None,
        "summary": summary.strip() or None,
        "summary_hi": summary_hi.strip() or None,
        "source_name": source_name.strip() or None,
        "source_url": source_url,
        "posted_date": posted, "last_date": last, "event_date": event,
    }


def update_status(row, today=None):
    """expired / closing_soon / upcoming / active, from real dates.
    The deadline that matters: last_date for applications, else the
    event date (exam/result/admit-card day). Once it passes, the
    update is expired and must never read as a live opportunity."""
    today = today or today_ist()
    deadline = row.get("last_date") or row.get("event_date")
    if deadline:
        try:
            d = date.fromisoformat(str(deadline)[:10])
        except ValueError:
            d = None
        if d is not None:
            if d < today:
                return "expired"
            if row.get("last_date") and (d - today).days <= 7:
                return "closing_soon"
            if row.get("event_date") and d > today:
                return "upcoming"
    return "active"


def update_dict(row, today=None):
    code = row["exam_code"]
    deadline = row.get("last_date") or row.get("event_date")
    days_left = None
    if deadline:
        try:
            days_left = (date.fromisoformat(str(deadline)[:10])
                         - (today or today_ist())).days
        except ValueError:
            days_left = None
    return {
        "id": row["id"], "exam_code": code,
        "exam_name": EXAM_NAMES.get(code) or UPDATE_FAMILIES.get(code, code),
        "category": row["category"], "title": row["title"],
        "title_hi": row.get("title_hi"), "summary": row.get("summary"),
        "summary_hi": row.get("summary_hi"),
        "source_name": row.get("source_name"),
        "source_url": row["source_url"],
        "posted_date": row.get("posted_date"),
        "last_date": row.get("last_date"),
        "event_date": row.get("event_date"),
        "status": update_status(row, today), "days_left": days_left,
        "is_active": bool(row.get("is_active", 1)),
        "seeded": bool(row.get("seed_key")),
    }


def sync_seed_updates(db):
    """Upsert seed/updates.json into exam_updates. Seed rows the
    founder deleted in the panel stay deleted (deleted=1 tombstone);
    edited seed text/dates refresh on deploy. Invalid seed rows are
    skipped with a log line, never crash the boot."""
    try:
        with open(UPDATES_PATH, encoding="utf-8") as fh:
            items = json.load(fh)
    except (OSError, ValueError):
        return
    if not isinstance(items, list):
        return
    changed = 0
    for item in items:
        if not isinstance(item, dict):
            continue
        seed_key = str(item.get("seed_key") or "").strip()[:80]
        clean = validate_update_payload(item)
        if not seed_key or clean is None:
            app.logger.warning("Skipping invalid seed update %r", seed_key)
            continue
        row = db.execute(
            "SELECT * FROM exam_updates WHERE seed_key=?",
            (seed_key,)).fetchone()
        cols = ("exam_code", "category", "title", "title_hi", "summary",
                "summary_hi", "source_name", "source_url", "posted_date",
                "last_date", "event_date")
        if row is None:
            db.execute(
                "INSERT INTO exam_updates(seed_key, " + ", ".join(cols) +
                ", created_by) VALUES (" +
                ", ".join("?" * (len(cols) + 1)) + ", 'seed')",
                (seed_key,) + tuple(clean[c] for c in cols))
            changed += 1
        elif not row.get("deleted") and \
                tuple(row[c] for c in cols) != tuple(clean[c] for c in cols):
            db.execute(
                "UPDATE exam_updates SET " +
                ", ".join(c + "=?" for c in cols) + " WHERE seed_key=?",
                tuple(clean[c] for c in cols) + (seed_key,))
            changed += 1
    if changed:
        db.commit()
        app.logger.info("Synced %d seed updates", changed)


def _columns(db, table):
    if db.postgres:
        rows = db.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_name=?",
            (table,)).fetchall()
        return {r["column_name"] for r in rows}
    return {r["name"] for r in db.execute(f"PRAGMA table_info({table})").fetchall()}


def _migrate(db):
    """Add columns introduced after the first release to existing DBs."""
    cols = _columns(db, "users")
    for col, ddl in (("name", "TEXT"), ("google_sub", "TEXT"),
                     ("token_version", "INTEGER NOT NULL DEFAULT 0"),
                     ("daily_goal", "INTEGER NOT NULL DEFAULT 20"),
                     ("display_name", "TEXT"),
                     ("leaderboard_opt_in", "INTEGER NOT NULL DEFAULT 0"),
                     ("target_exam_id", "INTEGER"),
                     ("plan_until", "TEXT"),
                     ("lang", "TEXT NOT NULL DEFAULT 'en'"),
                     ("email_verified", "INTEGER NOT NULL DEFAULT 0")):
        if col not in cols:
            db.execute(f"ALTER TABLE users ADD COLUMN {col} {ddl}")
    qcols = _columns(db, "questions")
    for col in ("text_hi", "options_hi", "solution_hi",
                "chapter", "session", "shift", "paper"):
        if col not in qcols:
            db.execute(f"ALTER TABLE questions ADD COLUMN {col} TEXT")
    if "lang" not in _columns(db, "pending_signups"):
        db.execute("ALTER TABLE pending_signups ADD COLUMN lang "
                   "TEXT NOT NULL DEFAULT 'en'")
    for idx in ("CREATE INDEX IF NOT EXISTS idx_notebooks_user ON notebooks(user_id)",
                "CREATE INDEX IF NOT EXISTS idx_test_results_user ON test_results(user_id)",
                "CREATE INDEX IF NOT EXISTS idx_study_tasks_user ON study_tasks(user_id)",
                "CREATE INDEX IF NOT EXISTS idx_test_sessions_user ON test_sessions(user_id)",
                "CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id)",
                "CREATE INDEX IF NOT EXISTS idx_password_resets_hash ON password_resets(token_hash)",
                "CREATE INDEX IF NOT EXISTS idx_questions_year ON questions(year)",
                "CREATE INDEX IF NOT EXISTS idx_questions_chapter ON questions(chapter)",
                "CREATE INDEX IF NOT EXISTS idx_questions_session ON questions(session)",
                "CREATE INDEX IF NOT EXISTS idx_questions_shift ON questions(shift)",
                "CREATE INDEX IF NOT EXISTS idx_questions_paper ON questions(paper)"):
        db.execute(idx)
    db.commit()


def _meta_str(value):
    """Normalise optional question metadata (chapter/session/shift/paper):
    blank -> None so facet filters only ever show real values."""
    if value is None:
        return None
    value = str(value).strip()
    return value or None


def _difficulty(value):
    """Bank carries both 1/2/3 and Easy/Medium/Hard; normalise to int."""
    if isinstance(value, str):
        return {"easy": 1, "medium": 2, "hard": 3}.get(
            value.strip().lower(), 2)
    try:
        return int(value)
    except (TypeError, ValueError):
        return 2


def _seed_key(exam, text):
    return hashlib.md5((exam + "\x00" + text).encode("utf-8")).digest()


def iter_seed_items():
    """Stream the bank file-by-file. The full bank is 225k+ questions /
    ~290MB of JSON; loading it all at once peaked at 573MB RSS, over
    Render free tier's 512MB, so seeding must never materialise it."""
    if os.path.isdir(SEED_PARTS_DIR):
        for name in sorted(os.listdir(SEED_PARTS_DIR)):
            if name.endswith(".json"):
                with open(os.path.join(SEED_PARTS_DIR, name),
                          encoding="utf-8") as fh:
                    for it in json.load(fh):
                        yield it
    elif os.path.exists(SEED_PATH):
        with open(SEED_PATH, encoding="utf-8") as fh:
            for it in json.load(fh):
                yield it


def ensure_schema():
    """Create/migrate tables only (fast). Runs synchronously at boot so a
    fresh instance never serves routes against a DB missing new tables
    (production: /api/updates 500'd with exam_updates missing while the
    background seed thread was still starting). Bank seeding stays in
    the background thread in init_db()."""
    db = DB()
    # Some schema statements reference columns _migrate adds to existing
    # tables (questions.chapter/session/shift/paper, users.google_sub).
    # On production those tables predate the columns, so a plain run died
    # on idx_questions_chapter (UndefinedColumn) and every later
    # statement - exam_updates included - never ran, which also killed
    # background seeding. Run what works, migrate, then retry the rest.
    failed = []
    for stmt in _schema(db.postgres).split(";"):
        if not stmt.strip():
            continue
        try:
            db.execute(stmt)
            db.commit()
        except Exception:
            db.rollback()
            failed.append(stmt)
    _migrate(db)
    for stmt in failed:
        db.execute(stmt)
    db.commit()
    db.close()


def init_db():
    ensure_schema()
    db = DB()
    # Pre-existing rows (production had ~14k): remember them so the same
    # streaming pass can backfill Hindi/subject/topic/metadata into them
    # without a second full-bank scan.
    # Memory: holding every row (250k+, with Hindi text) in a dict OOM'd
    # Render's 512MB on restart. Backfill dict only for a small legacy
    # bank; a large bank just needs the existing-key set.
    total_rows = db.execute("SELECT COUNT(*) AS n FROM questions") \
        .fetchone()["n"]
    old = {}
    if total_rows < 50000:
        for r in db.execute(
                "SELECT q.id AS id, e.code AS code, q.text AS text, "
                "q.text_hi AS text_hi, s.name AS subject_name, "
                "t.name AS topic_name, q.chapter AS chapter, "
                "q.session AS session, q.shift AS shift, q.paper AS paper "
                "FROM questions q JOIN exams e ON e.id = q.exam_id "
                "JOIN subjects s ON s.id = q.subject_id "
                "JOIN topics t ON t.id = q.topic_id"):
            old[_seed_key(r["code"], r["text"])] = dict(r)
        existing = set(old)
    else:
        existing = {_seed_key(r["code"], r["text"]) for r in db.execute(
            "SELECT e.code AS code, q.text AS text FROM questions q "
            "JOIN exams e ON e.id = q.exam_id")}
    # Fast path: a manifest written at deploy time records the bank's
    # unique-question total and every part file's size. If the DB already
    # holds that many questions and no part file changed, skip streaming
    # 290MB of JSON on every boot/restart.
    try:
        with open(os.path.join(BASE_DIR, "seed", "manifest.json"),
                  encoding="utf-8") as fh:
            manifest = json.load(fh)
        files_ok = all(
            os.path.getsize(os.path.join(SEED_PARTS_DIR, n)) == s
            for n, s in manifest["files"].items())
        if files_ok and total_rows >= manifest["unique_total"]:
            sync_seed_updates(db)
            for code, name in EXAM_NAMES.items():
                db.execute("UPDATE exams SET name=? WHERE code=?",
                           (name, code))
            db.commit()
            db.close()
            _invalidate_catalogue_cache()
            return
    except (OSError, ValueError, KeyError, TypeError):
        pass
    exam_ids, subject_ids, topic_ids = {}, {}, {}

    def taxonomy(it):
        code = it["exam"]
        if code not in exam_ids:
            db.execute("INSERT OR IGNORE INTO exams(code, name) VALUES (?, ?)",
                       (code, EXAM_NAMES.get(code, code)))
            exam_ids[code] = db.execute(
                "SELECT id FROM exams WHERE code=?", (code,)).fetchone()["id"]
        exam_id = exam_ids[code]
        skey = (exam_id, it["subject"])
        if skey not in subject_ids:
            db.execute("INSERT OR IGNORE INTO subjects(exam_id, name) "
                       "VALUES (?, ?)", skey)
            subject_ids[skey] = db.execute(
                "SELECT id FROM subjects WHERE exam_id=? AND name=?",
                skey).fetchone()["id"]
        subject_id = subject_ids[skey]
        tkey = (subject_id, it["topic"])
        if tkey not in topic_ids:
            db.execute("INSERT OR IGNORE INTO topics(subject_id, name) "
                       "VALUES (?, ?)", tkey)
            topic_ids[tkey] = db.execute(
                "SELECT id FROM topics WHERE subject_id=? AND name=?",
                tkey).fetchone()["id"]
        return exam_id, subject_id, topic_ids[tkey]

    insert_sql = (
        "INSERT INTO questions(exam_id, subject_id, topic_id, year, type, "
        "text, options, answer, solution, difficulty, source, text_hi, "
        "options_hi, solution_hi, chapter, session, shift, paper) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    batch, seeded, updated = [], 0, 0

    def flush():
        nonlocal batch
        if batch:
            if db.postgres:
                with db._conn.cursor() as cur:
                    cur.executemany(_translate_pg(insert_sql), batch)
            else:
                db._conn.executemany(insert_sql, batch)
            db.commit()
            batch = []

    for it in iter_seed_items():
        key = _seed_key(it["exam"], it["question"])
        if key in existing:
            row = old.pop(key, None)
            if row is not None:
                want_meta = tuple(_meta_str(it.get(k)) for k in
                                  ("chapter", "session", "shift", "paper"))
                have_meta = (row["chapter"], row["session"],
                             row["shift"], row["paper"])
                if (row["text_hi"] != (it.get("question_hi") or None)
                        or it["subject"] != row["subject_name"]
                        or it["topic"] != row["topic_name"]
                        or want_meta != have_meta):
                    _, subject_id, topic_id = taxonomy(it)
                    db.execute(
                        "UPDATE questions SET subject_id=?, topic_id=?, "
                        "text_hi=?, options_hi=?, solution_hi=?, chapter=?, "
                        "session=?, shift=?, paper=? WHERE id=?",
                        (subject_id, topic_id,
                         it.get("question_hi") or None,
                         json.dumps(it["options_hi"], ensure_ascii=False)
                         if it.get("options_hi") else None,
                         it.get("solution_hi") or None)
                        + want_meta + (row["id"],))
                    updated += 1
                    if updated % 2000 == 0:
                        db.commit()
            continue
        existing.add(key)
        exam_id, subject_id, topic_id = taxonomy(it)
        options = it.get("options")
        batch.append(
            (exam_id, subject_id, topic_id, it.get("year"),
             it.get("type", "MCQ"), it["question"],
             json.dumps(options) if options is not None else None,
             str(it["answer"]), it.get("solution", ""),
             _difficulty(it.get("difficulty", 2)), it.get("source", ""),
             it.get("question_hi") or None,
             json.dumps(it["options_hi"], ensure_ascii=False)
             if it.get("options_hi") else None,
             it.get("solution_hi") or None,
             _meta_str(it.get("chapter")), _meta_str(it.get("session")),
             _meta_str(it.get("shift")), _meta_str(it.get("paper"))))
        seeded += 1
        if len(batch) >= 2000:
            flush()
    flush()
    db.commit()
    if seeded or updated:
        app.logger.info("Seeded %d new questions, backfilled %d",
                        seeded, updated)
    # Drop orphan topics left behind by reclassification (keep any a user
    # has study logs against).
    db.execute(
        "DELETE FROM topics WHERE id NOT IN "
        "(SELECT topic_id FROM questions) AND id NOT IN "
        "(SELECT topic_id FROM study_logs)")
    db.commit()
    sync_seed_updates(db)
    # Keep exam display names in sync with the catalogue.
    for code, name in EXAM_NAMES.items():
        db.execute("UPDATE exams SET name=? WHERE code=?", (name, code))
    db.commit()
    db.close()
    _invalidate_catalogue_cache()


# --------------------------------------------------------------------------
# Auth helpers
# --------------------------------------------------------------------------
def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600_000)
    return "pbkdf2$600000$%s$%s" % (
        base64.b64encode(salt).decode(), base64.b64encode(digest).decode())


def check_password(password, stored):
    try:
        _, iters, salt_b64, digest_b64 = stored.split("$")
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode(), base64.b64decode(salt_b64), int(iters))
        return hmac.compare_digest(base64.b64encode(digest).decode(), digest_b64)
    except Exception:
        return False


def make_token(user_id, token_version=0, scope=None, ttl_seconds=None):
    payload = {"uid": user_id, "ver": token_version,
               "iat": int(time.time()),
               "exp": int(time.time()) + (ttl_seconds or 30 * 24 * 3600)}
    if scope:
        payload["scope"] = scope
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
        return payload
    except Exception:
        return None


def current_user():
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return None
    payload = parse_token(header[7:].strip())
    if not payload or payload.get("scope"):
        # A scoped token (Super Admin step-up) is NOT a normal login
        # session and must never work as one.
        return None
    row = get_db().execute("SELECT * FROM users WHERE id=?",
                           (payload.get("uid"),)).fetchone()
    if not row:
        return None
    user = dict(row)
    user["plan"] = normalise_plan(user.get("plan"))
    if user["plan"] != "free" and user.get("plan_until"):
        try:
            until = datetime.fromisoformat(user["plan_until"])
            if until.tzinfo is None:
                until = until.replace(tzinfo=timezone.utc)
            if until <= datetime.now(timezone.utc):
                user["plan"] = "free"  # paid month over; row kept for history
        except ValueError:
            pass
    if int(payload.get("ver") or 0) != int(user.get("token_version") or 0):
        return None  # password was reset since this token was issued
    return user


def is_super_admin(user):
    """True only for the founder account. Server-side, every time -
    the frontend flag only decides whether to show the menu link."""
    return bool(user) and (user.get("email") or "").strip().lower() \
        == SUPER_ADMIN_EMAIL


def current_super_admin():
    """The user behind a valid Super Admin step-up token, else None.
    Token arrives in X-Admin-Token (separate from the normal Bearer
    login, so both sessions can coexist and neither substitutes for
    the other). Checks: signature+expiry (parse_token), scope claim,
    token_version (logout/password change revokes it), email is the
    founder's, and that email is verified."""
    token = request.headers.get("X-Admin-Token", "").strip()
    if not token:
        return None
    payload = parse_token(token)
    if not payload or payload.get("scope") != "super_admin":
        return None
    row = get_db().execute("SELECT * FROM users WHERE id=?",
                           (payload.get("uid"),)).fetchone()
    if not row:
        return None
    user = dict(row)
    if int(payload.get("ver") or 0) != int(user.get("token_version") or 0):
        return None
    if not is_super_admin(user) or not user.get("email_verified"):
        return None
    return user


def super_admin_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        admin = current_super_admin()
        if admin:
            g.admin = admin
            return view(*args, **kwargs)
        user = current_user()
        if user and is_super_admin(user):
            # Founder is logged in but has not done the OTP step-up
            # (or it expired): tell the UI to ask for the OTP.
            return jsonify({"error": msg("admin_otp_required"),
                            "admin_otp_required": True}), 403
        if user:
            return jsonify({"error": msg("admin_only")}), 403
        return jsonify({"error": msg("login_required")}), 401
    return wrapper


def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        user = current_user()
        if not user:
            return jsonify({"error": msg("login_required")}), 401
        g.user = user
        return view(*args, **kwargs)
    return wrapper


def public_user(user):
    limits = limits_for(user)
    return {
        "id": user["id"], "email": user["email"], "plan": user["plan"],
        "name": user.get("name"), "daily_goal": user.get("daily_goal") or 20,
        "lang": norm_lang(user.get("lang")) or "en",
        "display_name": user.get("display_name"),
        "target_exam_id": user.get("target_exam_id"),
        "leaderboard_opt_in": bool(user.get("leaderboard_opt_in")),
        "google_linked": bool(user.get("google_sub")),
        "email_verified": bool(user.get("email_verified")),
        "plan_since": user.get("plan_since"),
        "plan_until": user.get("plan_until") if user["plan"] != "free" else None,
        "is_admin": is_super_admin(user) or (bool(ADMIN_EMAIL)
                    and user["email"].lower() == ADMIN_EMAIL),
        "is_super_admin": is_super_admin(user),
        "early_access": not PAYMENTS_ENABLED,
        "limits": {k: limits[k] for k in
                   ("fresh_sets_per_day", "mocks_per_day", "mock_max_questions",
                    "custom_tests_per_day", "mistakes_shown",
                    "flashcards_shown", "notes_shown", "planner_tasks",
                    "full_paper", "full_analysis")},
    }


# --------------------------------------------------------------------------
# Question serialisation + answer checking
# --------------------------------------------------------------------------
_DIAGRAMS = None
_NOTES = None


def _load_json_file(path):
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def load_diagrams():
    global _DIAGRAMS
    if _DIAGRAMS is None:
        _DIAGRAMS = _load_json_file(DIAGRAMS_PATH)
    return _DIAGRAMS


def load_notes():
    global _NOTES
    if _NOTES is None:
        _NOTES = _load_json_file(NOTES_PATH)
    return _NOTES


def match_diagram(q):
    """Attach a topic diagram (own SVG) when keywords match. Diagrams are
    study aids shown with the question; they never reveal the answer."""
    hay = " ".join(str(q.get(k) or "") for k in
                   ("topic", "subject", "question")).lower()
    for d in load_diagrams():
        exams = d.get("exams") or []
        if exams and q.get("exam") not in exams:
            continue
        for kw in d.get("topic_keywords") or []:
            if kw.lower() in hay:
                return {"id": d["id"], "title": d.get("title", ""),
                        "caption": d.get("caption", ""), "svg": d.get("svg", "")}
    return None


def question_dict(row, include_answer=False, bookmarked_ids=None):
    """Serialise a question. HARD RULE (solution gating): answer/solution
    are included ONLY when include_answer=True, which callers may pass only
    after the user has submitted an attempt (attempt / guest-attempt /
    mock-submit review) or for the mistakes notebook (already attempted).
    Every question-fetch endpoint must use the default False."""
    def _col(name):
        try:
            return row[name]
        except Exception:
            return None
    # Both languages travel together: every question card has its own
    # EN | हिंदी toggle, defaulting to the app language. English fields
    # keep their original names; Hindi rides alongside (None until the
    # question is translated, UI then shows English only).
    q = {
        "id": row["id"], "exam_id": row["exam_id"], "subject_id": row["subject_id"],
        "topic_id": row["topic_id"], "year": row["year"], "type": row["type"],
        "question": row["text"],
        "options": json.loads(row["options"]) if row["options"] else None,
        "question_hi": _col("text_hi") or None,
        "options_hi": (json.loads(_col("options_hi"))
                       if _col("options_hi") else None),
        "difficulty": row["difficulty"], "source": row["source"],
        "chapter": _col("chapter"), "session": _col("session"),
        "shift": _col("shift"), "paper": _col("paper"),
        "exam": row["exam_code"], "subject": row["subject_name"],
        "topic": row["topic_name"],
    }
    if bookmarked_ids is not None:
        q["bookmarked"] = row["id"] in bookmarked_ids
    diag = match_diagram(q)
    if diag:
        q["diagram"] = diag
    if include_answer:
        q["answer"] = (int(row["answer"]) if row["type"] == "MCQ"
                       else float(row["answer"]))
        q["solution"] = row["solution"]
        q["solution_hi"] = _col("solution_hi") or None
    return q


QUESTION_SELECT = """
SELECT q.*, e.code AS exam_code, s.name AS subject_name, t.name AS topic_name
FROM questions q
JOIN exams e ON e.id = q.exam_id
JOIN subjects s ON s.id = q.subject_id
JOIN topics t ON t.id = q.topic_id
"""


def valid_choice(question_row, chosen):
    """A real attempt: MCQ index 0-3 (int, not bool/float/junk), NAT number."""
    if question_row["type"] == "MCQ":
        return isinstance(chosen, int) and not isinstance(chosen, bool) \
            and 0 <= chosen <= 3
    if isinstance(chosen, bool) or chosen is None:
        return False
    try:
        float(chosen)
        return str(chosen).strip() != ""
    except (TypeError, ValueError):
        return False


def is_correct(question_row, chosen):
    if not valid_choice(question_row, chosen):
        return False
    if question_row["type"] == "MCQ":
        return int(chosen) == int(question_row["answer"])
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
    today = today_ist()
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
    # RHS must be table-qualified: bare `count` is ambiguous on Postgres
    # in ON CONFLICT DO UPDATE (target row vs excluded row) and 500s
    # every test start in production; SQLite accepts both spellings.
    db.execute(
        """INSERT INTO usage_counters(user_id, date, kind, count) VALUES (?, ?, ?, 1)
           ON CONFLICT(user_id, date, kind) DO UPDATE
             SET count = usage_counters.count + 1""",
        (user_id, today_str(), kind))


def over_limit(user, kind, limit_key):
    limit = limits_for(user)[limit_key]
    if limit is None:
        return False
    return usage_today(get_db(), user["id"], kind) >= limit


# --------------------------------------------------------------------------
# API: auth
# --------------------------------------------------------------------------
EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$")
COMMON_PASSWORDS = {
    "123456", "1234567", "12345678", "123456789", "1234567890",
    "12345678910", "0123456789", "987654321", "87654321", "11111111",
    "00000000", "password", "password1", "password123", "passw0rd",
    "qwerty", "qwerty123", "qwertyui", "qwertyuiop", "abcd1234",
    "abc12345", "iloveyou", "letmein1", "welcome1", "admin123",
    "india123", "student1", "pyqverse", "exam1234", "1q2w3e4r",
    "zxcvbnm1", "asdfghjkl", "football", "baseball", "sunshine",
    "princess", "superman", "trustno1", "starwars", "whatever",
    "freedom1", "computer", "internet", "samsung1", "google123",
}


def valid_new_password(password):
    if not isinstance(password, str) or not 8 <= len(password) <= 200:
        return False
    low = password.lower()
    if low in COMMON_PASSWORDS:
        return False
    if len(set(low)) == 1:  # aaaaaaaa
        return False
    # Pure sequences (123456789, abcdefgh, qwertyui) are not passwords.
    for seq in ("0123456789", "abcdefghijklmnopqrstuvwxyz",
                "qwertyuiopasdfghjklzxcvbnm"):
        if low in seq or low in seq[::-1]:
            return False
    return True


# --------------------------------------------------------------------------
# Email OTP (signup verification; one-time for legacy logins)
# --------------------------------------------------------------------------
OTP_TTL_MINUTES = 10
OTP_MAX_ATTEMPTS = 5


def _resend_api_key():
    return os.environ.get("RESEND_API_KEY", "").strip()


def _brevo_api_key():
    return os.environ.get("BREVO_API_KEY", "").strip()


def _email_configured():
    """Email can be sent: Brevo HTTPS API (first choice — the sender
    address is verified there), Resend HTTPS API, or plain SMTP
    fallback. HTTPS APIs are preferred because Render free blocks
    outbound SMTP ports."""
    return bool(_resend_api_key() or _brevo_api_key()
                or os.environ.get("SMTP_HOST", "").strip())


# Back-compat name used across the auth flows.
_smtp_configured = _email_configured


def _sender_email():
    sender = (os.environ.get("EMAIL_FROM", "").strip()
              or os.environ.get("SMTP_FROM", "").strip()
              or "no-reply@pyqverse.app")
    if "<" in sender and ">" in sender:
        sender = sender[sender.index("<") + 1:sender.index(">")].strip() \
            or "no-reply@pyqverse.app"
    return sender


def _email_html_shell(body_html):
    """Light PYQVerse branding around welcome/reset email bodies.
    OTP email stays deliberately plain (deliverability)."""
    return (
        '<div style="font-family:Arial,Helvetica,sans-serif;'
        'max-width:520px;margin:0 auto;color:#1c2b26">'
        '<div style="background:#0b7a5c;color:#ffffff;'
        'padding:14px 20px;border-radius:10px 10px 0 0;'
        'font-size:20px;font-weight:bold">PYQVerse</div>'
        '<div style="border:1px solid #dce6e1;border-top:none;'
        'border-radius:0 0 10px 10px;padding:20px;line-height:1.55">'
        f"{body_html}"
        '<p style="color:#6b7d76;font-size:12px;margin-top:24px">'
        "PYQVerse — previous-year questions for 71 Indian exams, "
        "free for early users.</p>"
        "</div></div>")


def _send_email_resend(api_key, email, subject, text, html=None):
    """POST https://api.resend.com/emails (HTTPS, works where SMTP
    ports are blocked). Raises with a clear log line on failure.
    Sender comes from EMAIL_FROM; until a domain is verified in
    Resend, use onboarding@resend.dev (delivers only to the Resend
    account owner's own inbox). See FREE-SERVICES-SETUP.md."""
    payload = {
        "from": f"PYQVerse <{_sender_email()}>",
        "to": [email],
        "subject": subject,
        "text": text,
    }
    if html:
        payload["html"] = html
    # Env override exists only so tests can point at a mock server.
    url = (os.environ.get("RESEND_API_URL", "").strip()
           or "https://api.resend.com/emails")
    req = urllib.request.Request(
        url, data=json.dumps(payload).encode("utf-8"), method="POST",
        headers={"Authorization": f"Bearer {api_key}",
                 "accept": "application/json",
                 "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            body = resp.read().decode("utf-8", "replace")
            if resp.status not in (200, 201):
                raise RuntimeError(
                    f"Resend API HTTP {resp.status}: {body[:300]}")
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")
        app.logger.error("Resend API email to %s failed: HTTP %s %s",
                         email, e.code, body[:300])
        raise RuntimeError(f"Resend API HTTP {e.code}: {body[:300]}") from e
    except Exception as e:
        app.logger.error("Resend API email to %s failed: %s", email, e)
        raise
    app.logger.info("Resend API email sent to %s (%s)", email, subject)
    return True


def _send_email_brevo(api_key, email, subject, text, html=None):
    """POST https://api.brevo.com/v3/smtp/email (HTTPS, works where
    SMTP ports are blocked). Raises with a clear log line on failure."""
    payload = {
        "sender": {"name": "PYQVerse", "email": _sender_email()},
        "to": [{"email": email}],
        "subject": subject,
        "textContent": text,
    }
    if html:
        payload["htmlContent"] = html
    # Env override exists only so tests can point at a mock server.
    url = (os.environ.get("BREVO_API_URL", "").strip()
           or "https://api.brevo.com/v3/smtp/email")
    req = urllib.request.Request(
        url, data=json.dumps(payload).encode("utf-8"), method="POST",
        headers={"api-key": api_key, "accept": "application/json",
                 "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            body = resp.read().decode("utf-8", "replace")
            if resp.status not in (200, 201):
                raise RuntimeError(
                    f"Brevo API HTTP {resp.status}: {body[:300]}")
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")
        app.logger.error("Brevo API email to %s failed: HTTP %s %s",
                         email, e.code, body[:300])
        raise RuntimeError(f"Brevo API HTTP {e.code}: {body[:300]}") from e
    except Exception as e:
        app.logger.error("Brevo API email to %s failed: %s", email, e)
        raise
    app.logger.info("Brevo API email sent to %s (%s)", email, subject)
    return True


def _send_email(email, subject, text, html=None):
    """Send email: Brevo HTTPS API first (the sender address is
    verified there, so OTPs go straight out), then Resend HTTPS API,
    else SMTP env vars. Resend has no verified sending domain yet, so
    trying it first only added a guaranteed 403 + delay to every real
    user's OTP (reported 2026-12-14). Returns True when sent, False
    when no email service is configured at all. Raises on a
    configured-but-failing service so callers can answer honestly
    instead of faking success. OTP, welcome and reset emails all go
    through here."""
    errors = []
    api_key = _brevo_api_key()
    if api_key:
        try:
            return _send_email_brevo(api_key, email, subject, text, html)
        except Exception as e:  # fall through to Resend/SMTP below
            errors.append(e)
            app.logger.error("Brevo failed, trying next email route: %s", e)
    api_key = _resend_api_key()
    if api_key:
        try:
            return _send_email_resend(api_key, email, subject, text, html)
        except Exception as e:
            errors.append(e)
            app.logger.error("Resend failed, trying next email route: %s", e)
    host = os.environ.get("SMTP_HOST", "").strip()
    if not host:
        if errors:
            raise errors[-1]
        return False
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"PYQVerse <{_sender_email()}>"
    msg["To"] = email
    msg.set_content(text)
    if html:
        msg.add_alternative(html, subtype="html")
    port = int(os.environ.get("SMTP_PORT", "587"))
    try:
        with smtplib.SMTP(host, port, timeout=15) as smtp:
            if os.environ.get("SMTP_TLS", "1") == "1":
                smtp.starttls()
            user = os.environ.get("SMTP_USER", "")
            if user:
                smtp.login(user, os.environ.get("SMTP_PASS", ""))
            smtp.send_message(msg)
    except Exception as e:
        app.logger.error("SMTP email to %s failed: %s", email, e)
        raise
    return True


# --------------------------------------------------------------------------
# Admin alert email: server-side problems (500s, database errors, OTP
# email failures, login-failure spikes) mail the founder immediately via
# the same route as OTP email (Brevo HTTPS API, SMTP fallback). Same
# problem alerts at most once per 30 minutes. Alerting must NEVER crash
# or slow the request that hit the problem, and alert details are never
# shown to users (responses stay generic).
# --------------------------------------------------------------------------
ALERT_DEDUPE_SECONDS = 30 * 60
_ALERT_LAST = {}
_ALERT_LOCK = threading.Lock()
_LOGIN_FAILS = []  # timestamps of recent failed logins (spike detection)
LOGIN_FAIL_SPIKE = 10        # failures...
LOGIN_FAIL_WINDOW = 5 * 60   # ...within 5 minutes = spike
_IST = timezone(timedelta(hours=5, minutes=30))


def _alert_recipient():
    return (os.environ.get("ADMIN_ALERT_EMAIL", "").strip()
            or ADMIN_EMAIL or "akarshdpandey@gmail.com")


def _alert_admin(kind, problem, detail="", endpoint=""):
    """Queue an admin alert email for `kind` (dedupe key). Returns True
    when an alert was queued/sent, False when deduped. Never raises."""
    try:
        now = time.time()
        with _ALERT_LOCK:
            if now - _ALERT_LAST.get(kind, 0) < ALERT_DEDUPE_SECONDS:
                return False
            # kind can carry an attacker-influenced path; cap the
            # dedupe table so it cannot grow without bound.
            if len(_ALERT_LAST) > 500:
                _ALERT_LAST.clear()
            _ALERT_LAST[kind] = now
        when = datetime.now(_IST).strftime("%d %b %Y, %I:%M:%S %p IST")
        subject = f"PYQVerse alert: {problem}"
        text = (
            "PYQVerse server problem detected.\n\n"
            f"Problem: {problem}\n"
            f"When: {when}\n"
            f"Where: {endpoint or 'server (no specific endpoint)'}\n"
            f"Detail: {str(detail)[:500] or '—'}\n\n"
            "Same problem ka agla alert 30 minute baad hi aayega "
            "(dedupe), taaki inbox flood na ho.\n"
            "— PYQVerse automatic alert")
        def _deliver():
            try:
                sent = _send_email(_alert_recipient(), subject, text)
                if not sent:
                    app.logger.warning(
                        "admin alert not sent (no email service "
                        "configured): %s", subject)
            except Exception as e:  # alert failure: log only, never crash
                app.logger.error("admin alert email failed (%s): %s",
                                 subject, e)
        if os.environ.get("PYQVERSE_ALERT_SYNC") == "1":
            _deliver()  # tests: deterministic, still never raises
        else:
            threading.Thread(target=_deliver, daemon=True).start()
        return True
    except Exception as e:
        try:
            app.logger.error("admin alert failed to queue: %s", e)
        except Exception:
            pass
        return False


def _note_login_failure():
    """Count a failed login; alert the admin on a failure spike
    (possible credential stuffing / broken auth). No email/password
    of the attempt is ever included in the alert."""
    try:
        now = time.time()
        with _ALERT_LOCK:
            _LOGIN_FAILS[:] = [t for t in _LOGIN_FAILS
                               if now - t < LOGIN_FAIL_WINDOW]
            _LOGIN_FAILS.append(now)
            count = len(_LOGIN_FAILS)
        if count >= LOGIN_FAIL_SPIKE:
            _alert_admin(
                "login_fail_spike",
                "Login failure spike",
                f"{count} failed login attempts in the last "
                f"{LOGIN_FAIL_WINDOW // 60} minutes. Possible "
                "credential-stuffing attack or auth breakage.",
                "POST /api/login")
    except Exception:
        pass


def _otp_hash(user_id, otp):
    return hmac.new(SECRET_KEY.encode(), f"otp:{user_id}:{otp}".encode(),
                    hashlib.sha256).hexdigest()


def _send_otp_email(email, otp, name=None, lang="en", purpose=None):
    """Verification-code email, kept deliberately plain (deliverability):
    From name PYQVerse, clear subject, plain text + simple HTML, no
    links, no marketing words. English unless lang is 'hi'."""
    admin = purpose == "super_admin"
    if norm_lang(lang) == "hi":
        hello = f"नमस्ते {name}," if name else "नमस्ते,"
        subject = ("आपका PYQVerse सुपर व्यवस्थापक कोड" if admin
                   else "आपका PYQVerse सत्यापन कोड")
        text = (f"{hello}\n\n"
                + (f"आपका PYQVerse सुपर व्यवस्थापक कोड है: {otp}\n\n"
                 if admin else
                 f"आपका PYQVerse सत्यापन कोड है: {otp}\n\n")
                + f"यह कोड {OTP_TTL_MINUTES} मिनट तक मान्य है।\n\n"
                "यदि आपने यह कोड नहीं माँगा था, तो इस ईमेल को अनदेखा "
                "कर सकते हैं।\n\n"
                "PYQVerse")
        html = (f"<p>{html_escape(hello)}</p>"
                + ("<p>आपका PYQVerse सुपर व्यवस्थापक कोड है:</p>" if admin
                 else "<p>आपका PYQVerse सत्यापन कोड है:</p>")
                + f'<p style="font-size:28px;font-weight:bold;'
                f'letter-spacing:4px">{otp}</p>'
                f"<p>यह कोड {OTP_TTL_MINUTES} मिनट तक मान्य है।</p>"
                "<p>यदि आपने यह कोड नहीं माँगा था, तो इस ईमेल को "
                "अनदेखा कर सकते हैं।</p>"
                "<p>PYQVerse</p>")
    else:
        hello = f"Hello {name}," if name else "Hello,"
        subject = ("Your PYQVerse Super Admin code" if admin
                   else "Your PYQVerse verification code")
        text = (f"{hello}\n\n"
                + (f"Your PYQVerse Super Admin code is: {otp}\n\n"
                 if admin else
                 f"Your PYQVerse verification code is: {otp}\n\n")
                + f"This code is valid for {OTP_TTL_MINUTES} minutes.\n\n"
                "If you did not request this code, you can ignore this "
                "email.\n\n"
                "PYQVerse")
        html = (f"<p>{html_escape(hello)}</p>"
                + ("<p>Your PYQVerse Super Admin code is:</p>" if admin
                   else "<p>Your PYQVerse verification code is:</p>")
                +
                f'<p style="font-size:28px;font-weight:bold;'
                f'letter-spacing:4px">{otp}</p>'
                f"<p>This code is valid for {OTP_TTL_MINUTES} minutes.</p>"
                "<p>If you did not request this code, you can ignore "
                "this email.</p>"
                "<p>PYQVerse</p>")
    return _send_email(email, subject, text, html)


def _send_welcome_email(email, name, lang="en"):
    """Account-created notification, spam-safe like the OTP email:
    From name PYQVerse, clear subject, plain text + simple HTML, no
    marketing words. English unless lang is 'hi'.
    Returns True/False from _send_email."""
    first = (name or "").split(" ")[0] if name else ""
    if norm_lang(lang) == "hi":
        hello = f"नमस्ते {first}," if first else "नमस्ते,"
        subject = "आपका PYQVerse खाता तैयार है"
        text = (f"{hello}\n\n"
                "आपका PYQVerse खाता तैयार है।\n\n"
                f"लॉगिन ईमेल: {email}\n\n"
                "PYQVerse पर जाकर Sign in / Login में अपना ईमेल और "
                "पासवर्ड दर्ज करके लॉगिन करें।\n\n"
                "यदि यह खाता आपने नहीं बनाया है, तो इस ईमेल को अनदेखा "
                "कर दें।\n\n"
                "PYQVerse")
        html = (f"<p>{html_escape(hello)}</p>"
                "<p>आपका PYQVerse खाता तैयार है।</p>"
                f"<p>लॉगिन ईमेल: <b>{html_escape(email)}</b></p>"
                "<p>PYQVerse पर जाकर Sign in / Login में अपना ईमेल और "
                "पासवर्ड दर्ज करके लॉगिन करें।</p>"
                "<p>यदि यह खाता आपने नहीं बनाया है, तो इस ईमेल को "
                "अनदेखा कर दें।</p>"
                "<p>PYQVerse</p>")
    else:
        hello = f"Hello {first}," if first else "Hello,"
        subject = "Your PYQVerse account is ready"
        text = (f"{hello}\n\n"
                "Your PYQVerse account is ready.\n\n"
                f"Login email: {email}\n\n"
                "Go to PYQVerse and log in from Sign in / Login with "
                "your email and password.\n\n"
                "If you did not create this account, you can ignore "
                "this email.\n\n"
                "PYQVerse")
        html = (f"<p>{html_escape(hello)}</p>"
                "<p>Your PYQVerse account is ready.</p>"
                f"<p>Login email: <b>{html_escape(email)}</b></p>"
                "<p>Go to PYQVerse and log in from Sign in / Login "
                "with your email and password.</p>"
                "<p>If you did not create this account, you can ignore "
                "this email.</p>")
    return _send_email(email, subject, text, _email_html_shell(html))


# Free math captcha (server-generated, one-time, 5-minute expiry).
# No external/paid captcha service.
CAPTCHA_TTL_MINUTES = 5


def _captcha_hash(captcha_id, answer):
    return hmac.new(SECRET_KEY.encode(),
                    f"captcha:{captcha_id}:{answer}".encode(),
                    hashlib.sha256).hexdigest()


def _issue_captcha(db):
    a = secrets.randbelow(40) + 11        # 11..50
    b = secrets.randbelow(40) + 11
    kind = secrets.randbelow(3)
    if kind == 0:
        question, answer = f"{a} + {b} = ?", a + b
    elif kind == 1:
        hi, lo = max(a, b), min(a, b)
        question, answer = f"{hi} - {lo} = ?", hi - lo
    else:
        x, y = secrets.randbelow(8) + 3, secrets.randbelow(8) + 3
        question, answer = f"{x} * {y} = ?", x * y
    captcha_id = secrets.token_urlsafe(18)
    expires = (datetime.now(timezone.utc)
               + timedelta(minutes=CAPTCHA_TTL_MINUTES)).isoformat()
    # Opportunistic cleanup of dead captchas.
    db.execute("DELETE FROM captchas WHERE expires_at < ?",
               (datetime.now(timezone.utc).isoformat(),))
    db.execute("INSERT INTO captchas(id, answer_hash, expires_at) "
               "VALUES (?, ?, ?)",
               (captcha_id, _captcha_hash(captcha_id, str(answer)), expires))
    db.commit()
    return {"captcha_id": captcha_id, "question": question,
            "expires_in": CAPTCHA_TTL_MINUTES * 60}


def _verify_captcha(db, captcha_id, answer):
    """One-time check: the captcha is consumed on ANY attempt (right or
    wrong), so it cannot be brute-forced. Returns True only once."""
    if not captcha_id or answer is None:
        return False
    answer = str(answer).strip()
    if not re.fullmatch(r"-?\d{1,3}", answer):
        return False
    row = db.execute("SELECT * FROM captchas WHERE id=?",
                     (captcha_id,)).fetchone()
    if not row or int(row["used"] or 0):
        return False
    # Atomic one-time claim: parallel requests cannot both consume it.
    claimed = db.execute(
        "UPDATE captchas SET used=1 WHERE id=? AND used=0", (captcha_id,))
    db.commit()
    if claimed.rowcount != 1:
        return False
    try:
        expires = datetime.fromisoformat(str(row["expires_at"]))
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
    except ValueError:
        return False
    if expires < datetime.now(timezone.utc):
        return False
    return hmac.compare_digest(_captcha_hash(captcha_id, answer),
                               row["answer_hash"])


def _signup_otp_hash(email, otp):
    return hmac.new(SECRET_KEY.encode(), f"signup-otp:{email}:{otp}".encode(),
                    hashlib.sha256).hexdigest()


def _issue_signup_otp(db, email, name, lang="en"):
    """Store/replace a pending signup and email its OTP.
    Returns (response_dict, status). No account exists yet."""
    lang = norm_lang(lang) or "en"
    if not _smtp_configured() and not DEV_OTP:
        return ({"error": msg("email_service_unavailable", lang),
                 "detail": msg("smtp_not_configured_otp", lang)}, 503)
    otp = f"{secrets.randbelow(1_000_000):06d}"
    expires = (datetime.now(timezone.utc)
               + timedelta(minutes=OTP_TTL_MINUTES)).isoformat()
    db.execute(
        "INSERT INTO pending_signups(email, name, otp_hash, expires_at, "
        "attempts, lang) VALUES (?, ?, ?, ?, 0, ?) "
        "ON CONFLICT(email) DO UPDATE SET name=excluded.name, "
        "otp_hash=excluded.otp_hash, expires_at=excluded.expires_at, "
        "attempts=0, lang=excluded.lang",
        (email, name, _signup_otp_hash(email, otp), expires, lang))
    db.commit()
    try:
        sent = _send_otp_email(email, otp, name, lang)
    except Exception as e:
        _alert_admin("otp_email_failed", "OTP email failed to send",
                     f"{type(e).__name__}: {e}", "POST /api/register (signup OTP)")
        db.execute("DELETE FROM pending_signups WHERE email=?", (email,))
        db.commit()
        return ({"error": msg("otp_email_failed", lang)}, 502)
    resp = {"otp_required": True, "email": email,
            "detail": msg("otp_sent", lang, email=email,
                          minutes=OTP_TTL_MINUTES)}
    if not sent:
        resp["dev_otp"] = otp
        resp["detail"] = msg("dev_otp_detail", lang, otp=otp)
    return resp, 200


def _make_signup_token(email, name, lang="en"):
    payload = {"purpose": "signup", "jti": secrets.token_urlsafe(16),
               "email": email, "name": name,
               "lang": norm_lang(lang) or "en",
               "exp": int(time.time()) + 15 * 60}
    body = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
    sig = hmac.new(SECRET_KEY.encode(), body.encode(), hashlib.sha256).hexdigest()
    return body + "." + sig


def _parse_signup_token(token):
    try:
        body, sig = token.rsplit(".", 1)
        expected = hmac.new(SECRET_KEY.encode(), body.encode(),
                            hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(base64.urlsafe_b64decode(body.encode()))
        if payload.get("purpose") != "signup":
            return None
        if payload["exp"] < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def _issue_otp(db, user, purpose, lang=None):
    """Create + email a fresh 6-digit OTP. Returns (response_dict, status).
    No token is ever issued here - only /api/login/verify-otp does that.
    Language: explicit lang, else the stored user language."""
    lang = norm_lang(lang) or norm_lang(user.get("lang")) or "en"
    if not _smtp_configured() and not DEV_OTP:
        return ({"error": msg("email_service_unavailable", lang),
                 "detail": msg("smtp_not_configured_otp", lang)}, 503)
    otp = f"{secrets.randbelow(1_000_000):06d}"
    # Only the newest OTP works: kill every older unused one.
    db.execute("UPDATE login_otps SET used=1 WHERE user_id=? AND used=0",
               (user["id"],))
    expires = (datetime.now(timezone.utc)
               + timedelta(minutes=OTP_TTL_MINUTES)).isoformat()
    db.execute(
        "INSERT INTO login_otps(user_id, otp_hash, purpose, expires_at) "
        "VALUES (?, ?, ?, ?)",
        (user["id"], _otp_hash(user["id"], otp), purpose, expires))
    db.commit()
    sent = False
    try:
        sent = _send_otp_email(user["email"], otp,
                               user.get("name"), lang, purpose=purpose)
    except Exception as e:
        _alert_admin("otp_email_failed", "OTP email failed to send",
                     f"{type(e).__name__}: {e}", "login OTP")
        # Configured SMTP failed: invalidate the OTP, answer honestly.
        db.execute("UPDATE login_otps SET used=1 WHERE user_id=? AND used=0",
                   (user["id"],))
        db.commit()
        return ({"error": msg("otp_email_failed", lang)}, 502)
    resp = {"otp_required": True, "email": user["email"],
            "detail": msg("admin_otp_sent" if purpose == "super_admin"
                          else "otp_sent", lang, email=user["email"],
                          minutes=OTP_TTL_MINUTES)}
    if not sent:
        # Local development only (PYQVERSE_DEV_OTP=1, no SMTP): hand the
        # OTP back so the flow can be tested. Never in production.
        resp["dev_otp"] = otp
        resp["detail"] = msg("dev_otp_detail", lang, otp=otp)
    return resp, 200


def _check_credentials(email, password):
    """Shared email+password check. Returns user dict or None (with the
    same PBKDF2 burn for unknown emails, so timing can't enumerate)."""
    db = get_db()
    row = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    if not row:
        hash_password(password or "x", salt=b"pyqverse-dummy00")
        return None
    if not row["passhash"]:
        hash_password(password or "x", salt=b"pyqverse-dummy00")
        return None
    if not check_password(password, row["passhash"]):
        return None
    return dict(row)


@app.get("/api/register/captcha")
def register_captcha():
    """Fresh math captcha for the signup last step."""
    if rate_limited(f"captcha:{client_ip()}", 30):
        return too_many()
    return jsonify(_issue_captcha(get_db()))


@app.post("/api/register")
def register():
    """Signup step 1: name + email -> OTP on email. No account yet,
    no password yet (that comes after OTP verification)."""
    if rate_limited(f"register:{client_ip()}", 10):
        return too_many()
    data = request.get_json(force=True, silent=True) or {}
    lang = remember_lang(resolve_lang(data))
    email = body_str(data, "email", 200)
    name_raw = body_str(data, "name", 80)
    if email is None or name_raw is None:
        return jsonify({"error": msg("invalid_registration")}), 400
    email = email.strip().lower()
    name = " ".join(name_raw.split())
    if not name:
        return jsonify({"error": msg("name_required")}), 400
    if not EMAIL_RE.match(email):
        return jsonify({"error": msg("valid_email")}), 400
    if rate_limited(f"register-email:{email}", 5, 3600):
        return too_many()
    db = get_db()
    if db.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone():
        # Founder decision (13 Dec 2026): tell the user clearly that
        # the account already exists (UI offers Sign in / Forgot
        # password). No OTP is issued for an existing account.
        return jsonify({"error": msg("email_registered", lang),
                        "account_exists": True, "email": email}), 409
    resp, status = _issue_signup_otp(db, email, name, lang)
    return jsonify(resp), status


@app.post("/api/register/resend-otp")
def register_resend_otp():
    data = request.get_json(force=True, silent=True) or {}
    email = body_str(data, "email", 200)
    if email is None:
        return jsonify({"error": msg("valid_email")}), 400
    email = email.strip().lower()
    if rate_limited(f"signup-resend:{client_ip()}:{email}", 3):
        return too_many()
    if rate_limited(f"signup-resend-email:{email}", 5, 3600):
        return too_many()
    db = get_db()
    row = db.execute("SELECT * FROM pending_signups WHERE email=?",
                     (email,)).fetchone()
    if not row:
        lang = remember_lang(resolve_lang(data))
        return jsonify({"otp_required": True, "email": email,
                        "detail": msg("otp_sent", lang, email=email,
                                      minutes=OTP_TTL_MINUTES)})
    lang = remember_lang(resolve_lang(data, fallback=row.get("lang")))
    resp, status = _issue_signup_otp(db, email, row["name"], lang)
    return jsonify(resp), status


@app.post("/api/register/verify-otp")
def register_verify_otp():
    """Signup step 2: OTP verify -> short-lived signup token (NOT a
    session token). Password is set in step 3."""
    data = request.get_json(force=True, silent=True) or {}
    email = body_str(data, "email", 200)
    otp = body_str(data, "otp", 20)
    if email is None or otp is None:
        return jsonify({"error": msg("otp_invalid")}), 401
    email = email.strip().lower()
    otp = otp.strip()
    if rate_limited(f"signup-verify:{client_ip()}:{email}", 20):
        return too_many()
    db = get_db()
    row = db.execute("SELECT * FROM pending_signups WHERE email=?",
                     (email,)).fetchone()
    if row:
        remember_lang(resolve_lang(data, fallback=row.get("lang")))
    if not row or not re.fullmatch(r"\d{6}", otp):
        return jsonify({"error": msg("otp_invalid")}), 401
    try:
        expires = datetime.fromisoformat(str(row["expires_at"]))
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
    except ValueError:
        expires = None
    if not expires or expires < datetime.now(timezone.utc):
        db.execute("DELETE FROM pending_signups WHERE email=?", (email,))
        db.commit()
        return jsonify({"error": msg("otp_expired")}), 401
    # Atomic attempt claim (M3): parallel guesses cannot exceed the cap.
    claimed = db.execute(
        "UPDATE pending_signups SET attempts=attempts+1 "
        "WHERE email=? AND attempts<?", (email, OTP_MAX_ATTEMPTS))
    db.commit()
    if claimed.rowcount != 1:
        db.execute("DELETE FROM pending_signups WHERE email=?", (email,))
        db.commit()
        return jsonify({"error": msg("otp_too_many_wrong")}), 401
    attempts = db.execute(
        "SELECT attempts FROM pending_signups WHERE email=?",
        (email,)).fetchone()["attempts"]
    if not hmac.compare_digest(_signup_otp_hash(email, otp), row["otp_hash"]):
        if attempts >= OTP_MAX_ATTEMPTS:
            db.execute("DELETE FROM pending_signups WHERE email=?", (email,))
            db.commit()
            return jsonify({"error": msg("otp_too_many_wrong")}), 401
        left = OTP_MAX_ATTEMPTS - attempts
        return jsonify({"error": msg("otp_invalid_left", left=left)}), 401
    name = row["name"]
    db.execute("DELETE FROM pending_signups WHERE email=?", (email,))
    db.commit()
    lang = resolve_lang(data, fallback=row.get("lang"))
    return jsonify({"otp_verified": True, "email": email, "name": name,
                    "signup_token": _make_signup_token(email, name, lang),
                    "detail": msg("email_verified_set_password", lang)})


@app.post("/api/register/set-password")
def register_set_password():
    """Signup last step: password + confirm password + math captcha ->
    account created (email verified) + welcome email. NO session token:
    the user then goes to the login page and logs in with email +
    password, like every other website."""
    if rate_limited(f"set-password:{client_ip()}", 10):
        return too_many()
    data = request.get_json(force=True, silent=True) or {}
    token = body_str(data, "signup_token", 1000) or ""
    password = data.get("password")
    confirm = data.get("confirm_password")
    payload = _parse_signup_token(token)
    if not payload:
        return jsonify({"error": msg("signup_session_expired")}), 401
    if not valid_new_password(password):
        return jsonify({"error": msg("password_weak_common")}), 400
    if confirm != password:
        return jsonify({"error": msg("password_mismatch")}), 400
    email, name = payload["email"], payload["name"]
    lang = remember_lang(resolve_lang(data, fallback=payload.get("lang")))
    db = get_db()
    if not payload.get("jti") or db.execute(
            "SELECT jti FROM used_signup_tokens WHERE jti=?",
            (payload["jti"],)).fetchone():
        return jsonify({"error": msg("signup_session_expired")}), 401
    captcha_id = body_str(data, "captcha_id", 100) or ""
    if not _verify_captcha(db, captcha_id, data.get("captcha_answer")):
        return jsonify({"error": msg("captcha_wrong"),
                        "captcha_error": True}), 400
    try:
        with _LIMIT_LOCK:
            db.execute("INSERT INTO used_signup_tokens(jti) VALUES (?)",
                       (payload["jti"],))
            db.execute(
                "INSERT INTO users(email, passhash, name, email_verified, "
                "lang) VALUES (?, ?, ?, 1, ?)",
                (email, hash_password(password), name, lang))
            db.commit()
    except Exception:
        db.rollback()
        return jsonify({"error": msg("email_registered"),
                        "account_exists": True, "email": email}), 409
    # Welcome / account-created notification. A mail failure must not
    # undo the account; report honestly whether it was sent.
    welcome_sent = False
    try:
        welcome_sent = bool(_send_welcome_email(email, name, lang))
    except Exception:
        welcome_sent = False
    return jsonify({"account_created": True, "email": email, "name": name,
                    "welcome_email_sent": welcome_sent,
                    "detail": msg("account_created_detail")}), 201


@app.post("/api/login")
def login():
    """Email + password, direct login (no OTP every time) - but the
    email must be verified. A legacy unverified account gets a one-time
    OTP verification here, then direct login forever after."""
    data = request.get_json(force=True, silent=True) or {}
    email = body_str(data, "email", 200)
    password = data.get("password")
    if email is None or not isinstance(password, str):
        return jsonify({"error": msg("invalid_credentials")}), 401
    email = email.strip().lower()
    if rate_limited(f"login-ip:{client_ip()}", 50):
        return too_many()
    if rate_limited(f"login:{client_ip()}:{email}", 10):
        return too_many()
    # Per-account cap across ALL IPs: a distributed brute-force
    # (many IPs, one victim) must also slow down. 100/hour is far
    # above any human's typos, far below a useful guessing rate
    # against PBKDF2-600k hashes.
    if rate_limited(f"login-email:{email}", 100, 3600):
        return too_many()
    user = _check_credentials(email, password)
    if not user:
        _note_login_failure()  # admin alert on a failure spike
        return jsonify({"error": msg("invalid_credentials")}), 401
    lang = remember_lang(resolve_lang(data, user=user))
    if _strong_lang(data) and _strong_lang(data) != norm_lang(user.get("lang")):
        # Password verified: an explicitly requested language becomes
        # the stored preference for future emails/messages.
        get_db().execute("UPDATE users SET lang=? WHERE id=?",
                         (lang, user["id"]))
        get_db().commit()
        user["lang"] = lang
    if not user.get("email_verified"):
        resp, status = _issue_otp(get_db(), user, "verify-email", lang)
        if status == 200:
            resp["email_verification_required"] = True
            if "dev_otp" not in resp:
                resp["detail"] = (msg("email_verify_pending", lang) +
                                  resp["detail"])
        return jsonify(resp), status
    return jsonify({"token": make_token(user["id"],
                                         user.get("token_version") or 0),
                    "user": public_user(user)})


@app.post("/api/login/resend-otp")
def resend_otp():
    data = request.get_json(force=True, silent=True) or {}
    email = body_str(data, "email", 200)
    password = data.get("password")
    if email is None or not isinstance(password, str):
        return jsonify({"error": msg("invalid_credentials")}), 401
    email = email.strip().lower()
    if rate_limited(f"otp-resend:{client_ip()}:{email}", 3):
        return too_many()
    if rate_limited(f"otp-resend-email:{email}", 5, 3600):
        return too_many()
    user = _check_credentials(email, password)
    if not user:
        return jsonify({"error": msg("invalid_credentials")}), 401
    lang = remember_lang(resolve_lang(data, user=user))
    if _strong_lang(data) and _strong_lang(data) != norm_lang(user.get("lang")):
        get_db().execute("UPDATE users SET lang=? WHERE id=?",
                         (lang, user["id"]))
        get_db().commit()
        user["lang"] = lang
    resp, status = _issue_otp(get_db(), user, "login", lang)
    return jsonify(resp), status


@app.post("/api/login/verify-otp")
def verify_otp():
    data = request.get_json(force=True, silent=True) or {}
    email = body_str(data, "email", 200)
    otp = body_str(data, "otp", 20)
    if email is None or otp is None:
        return jsonify({"error": msg("otp_invalid")}), 401
    email = email.strip().lower()
    otp = otp.strip()
    if rate_limited(f"otp-verify:{client_ip()}:{email}", 20):
        return too_many()
    if rate_limited(f"otp-verify-email:{email}", 30, 3600):
        return too_many()
    db = get_db()
    row = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    if row:
        remember_lang(resolve_lang(data, fallback=row.get("lang")))
    if not row or not re.fullmatch(r"\d{6}", otp):
        return jsonify({"error": msg("otp_invalid")}), 401
    # Purpose-scoped: a Super Admin OTP must never mint a normal login
    # token here, and a login OTP must never open the admin panel.
    rec = db.execute(
        "SELECT * FROM login_otps WHERE user_id=? AND used=0 "
        "AND purpose IN ('login', 'verify-email') "
        "ORDER BY id DESC", (row["id"],)).fetchone()
    if not rec:
        return jsonify({"error": msg("otp_expired")}), 401
    try:
        expires = datetime.fromisoformat(str(rec["expires_at"]))
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
    except ValueError:
        expires = None
    if not expires or expires < datetime.now(timezone.utc):
        db.execute("UPDATE login_otps SET used=1 WHERE id=?", (rec["id"],))
        db.commit()
        return jsonify({"error": msg("otp_expired")}), 401
    claimed = db.execute(
        "UPDATE login_otps SET attempts=attempts+1 "
        "WHERE id=? AND used=0 AND attempts<?",
        (rec["id"], OTP_MAX_ATTEMPTS))
    db.commit()
    if claimed.rowcount != 1:
        db.execute("UPDATE login_otps SET used=1 WHERE id=?", (rec["id"],))
        db.commit()
        return jsonify({"error": msg("otp_too_many_wrong")}), 401
    attempts = db.execute("SELECT attempts FROM login_otps WHERE id=?",
                          (rec["id"],)).fetchone()["attempts"]
    if not hmac.compare_digest(_otp_hash(row["id"], otp), rec["otp_hash"]):
        if attempts >= OTP_MAX_ATTEMPTS:
            db.execute("UPDATE login_otps SET used=1 WHERE id=?", (rec["id"],))
            db.commit()
            return jsonify({"error": msg("otp_too_many_wrong")}), 401
        left = OTP_MAX_ATTEMPTS - attempts
        return jsonify({"error": msg("otp_invalid_left", left=left)}), 401
    db.execute("UPDATE login_otps SET used=1 WHERE user_id=?", (row["id"],))
    if _strong_lang(data):
        db.execute("UPDATE users SET email_verified=1, lang=? WHERE id=?",
                   (_strong_lang(data), row["id"]))
    else:
        db.execute("UPDATE users SET email_verified=1 WHERE id=?", (row["id"],))
    db.commit()
    user = dict(db.execute("SELECT * FROM users WHERE id=?",
                           (row["id"],)).fetchone())
    return jsonify({"token": make_token(user["id"],
                                         user.get("token_version") or 0),
                    "user": public_user(user)})


@app.post("/api/logout")
@login_required
def logout():
    """Server-side revocation: bump token_version so every issued
    session token (including a stolen copy) stops working (M4)."""
    db = get_db()
    db.execute("UPDATE users SET token_version=COALESCE(token_version,0)+1 "
               "WHERE id=?", (g.user["id"],))
    db.commit()
    return jsonify({"ok": True})


@app.post("/api/change-password")
@login_required
def change_password():
    data = request.get_json(force=True, silent=True) or {}
    current = data.get("current_password")
    new = data.get("new_password")
    if rate_limited(f"change-pw:{g.user['id']}", 5, 3600):
        return too_many()
    if not isinstance(current, str) or not g.user.get("passhash") \
            or not check_password(current, g.user["passhash"]):
        return jsonify({"error": msg("invalid_credentials")}), 401
    if not valid_new_password(new):
        return jsonify({"error": msg("password_weak")}), 400
    db = get_db()
    db.execute("UPDATE users SET passhash=?, "
               "token_version=COALESCE(token_version,0)+1 WHERE id=?",
               (hash_password(new), g.user["id"]))
    db.commit()
    user = dict(db.execute("SELECT * FROM users WHERE id=?",
                           (g.user["id"],)).fetchone())
    return jsonify({"ok": True,
                    "token": make_token(user["id"],
                                        user.get("token_version") or 0),
                    "user": public_user(user)})


@app.get("/api/me")
@login_required
def me():
    return jsonify({"user": public_user(g.user)})


# --------------------------------------------------------------------------
# API: catalogue (guest-readable)
# --------------------------------------------------------------------------
# Catalogue payload cache: counts only change when seeding tops up, so a
# short TTL avoids re-running aggregates on every hit (Render 512MB).
_CATALOGUE_CACHE = {"at": 0.0, "payload": None}
_CATALOGUE_LOCK = threading.Lock()
_CATALOGUE_TTL = 600


def _invalidate_catalogue_cache():
    with _CATALOGUE_LOCK:
        _CATALOGUE_CACHE["at"] = 0.0
        _CATALOGUE_CACHE["payload"] = None


def _catalogue_payload(db):
    """Exam->subject->topic counts in 3 aggregate queries total.
    The old N+1 version ran a COUNT per topic/subject (thousands of
    queries over a 287k bank) and OOM-killed the worker."""
    exam_rows = sorted(db.execute(
        "SELECT id, code, name FROM exams").fetchall(),
        key=lambda e: exam_sort_key(e["code"]))
    subj_rows = db.execute(
        """SELECT s.id, s.exam_id, s.name, COUNT(q.id) AS n
           FROM subjects s LEFT JOIN questions q ON q.subject_id = s.id
           GROUP BY s.id, s.exam_id, s.name ORDER BY s.name""").fetchall()
    topic_rows = db.execute(
        """SELECT t.id, t.subject_id, t.name, COUNT(q.id) AS n
           FROM topics t JOIN questions q ON q.topic_id = t.id
           GROUP BY t.id, t.subject_id, t.name ORDER BY t.name""").fetchall()
    topics_by_subject = {}
    for t in topic_rows:
        topics_by_subject.setdefault(t["subject_id"], []).append(
            {"id": t["id"], "name": t["name"], "questions": t["n"]})
    subjects_by_exam = {}
    for subj in subj_rows:
        subjects_by_exam.setdefault(subj["exam_id"], []).append(
            {"id": subj["id"], "name": subj["name"], "questions": subj["n"],
             "topics": topics_by_subject.get(subj["id"], [])})
    out = []
    for exam in exam_rows:
        subjects = subjects_by_exam.get(exam["id"], [])
        total = sum(s_["questions"] for s_ in subjects)
        out.append({"id": exam["id"], "code": exam["code"], "name": exam["name"],
                    "category": exam_category(exam["code"]),
                    "questions": total, "available": total > 0,
                    "coming_soon": total == 0, "subjects": subjects})
    return {"exams": out, "categories": categories_payload(db)}


@app.get("/api/exams")
def exams():
    now = time.time()
    with _CATALOGUE_LOCK:
        cached = _CATALOGUE_CACHE["payload"]
        fresh = cached is not None and now - _CATALOGUE_CACHE["at"] < _CATALOGUE_TTL
    if fresh:
        return jsonify(cached)
    payload = _catalogue_payload(get_db())
    with _CATALOGUE_LOCK:
        _CATALOGUE_CACHE["at"] = now
        _CATALOGUE_CACHE["payload"] = payload
    return jsonify(payload)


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
    # Honest year coverage: a lone old question must not turn the landing
    # claim into "1988-2026". Coverage = years with 50+ questions; older
    # questions are counted and reported separately.
    year_counts = {str(r["year"]): r["n"] for r in db.execute(
        "SELECT year, COUNT(*) AS n FROM questions WHERE year IS NOT NULL "
        "GROUP BY year ORDER BY year")}
    covered = [int(y) for y, n in year_counts.items() if n >= 50]
    older = {y: n for y, n in year_counts.items()
             if covered and int(y) < min(covered)}
    difficulty = {str(r["difficulty"]): r["n"] for r in db.execute(
        "SELECT difficulty, COUNT(*) AS n FROM questions GROUP BY difficulty")}
    types = {r["type"]: r["n"] for r in db.execute(
        "SELECT type, COUNT(*) AS n FROM questions GROUP BY type")}
    exams = []
    exam_rows = sorted(db.execute(
        """SELECT e.id, e.code, e.name,
                  (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS n,
                  (SELECT COUNT(*) FROM subjects s WHERE s.exam_id = e.id) AS subjects,
                  (SELECT COUNT(*) FROM topics t JOIN subjects s2
                     ON s2.id = t.subject_id WHERE s2.exam_id = e.id) AS topics
           FROM exams e""").fetchall(),
        key=lambda e: exam_sort_key(e["code"]))
    for exam in exam_rows:
        n = exam["n"]
        exams.append({"id": exam["id"], "code": exam["code"], "name": exam["name"],
                      "category": exam_category(exam["code"]),
                      "questions": n, "available": n > 0, "coming_soon": n == 0,
                      "subjects": exam["subjects"], "topics": exam["topics"]})
    # One real, medium, solution-backed MCQ as the landing "try a question" demo.
    demo_row = db.execute(
        QUESTION_SELECT + """ WHERE q.type='MCQ' AND q.difficulty=2
           AND q.solution IS NOT NULL AND q.solution != ''
           ORDER BY q.year DESC, q.id LIMIT 1""").fetchone()
    return jsonify({
        "total_questions": total,
        "with_solutions": with_solutions,
        "year_min": years["lo"], "year_max": years["hi"],
        "year_counts": year_counts,
        "coverage_year_min": min(covered) if covered else years["lo"],
        "coverage_year_max": max(covered) if covered else years["hi"],
        "older_questions": sum(older.values()),
        "older_year_min": min((int(y) for y in older), default=None),
        "older_year_max": max((int(y) for y in older), default=None),
        "difficulty": difficulty, "types": types,
        "exams": exams,
        "categories": categories_payload(db),
        # Gated: no answer/solution until the guest submits an attempt
        # via POST /api/guest/attempt.
        "demo_question": question_dict(demo_row) if demo_row else None,
    })


# --------------------------------------------------------------------------
# PW-style faceted filtering for the PYQ library.
# Every dimension accepts comma-separated values (multi-select). Facet
# counts in /api/filters are computed with all OTHER filters applied
# (the dimension itself excluded), so counts are always real and live.
# chapter/session/shift/paper only appear when the bank actually has
# those values - never invented.
# --------------------------------------------------------------------------
_FILTER_COLS = {
    "exam": "q.exam_id", "subject": "q.subject_id", "topic": "q.topic_id",
    "chapter": "q.chapter", "year": "q.year", "session": "q.session",
    "shift": "q.shift", "paper": "q.paper",
    "difficulty": "q.difficulty", "type": "q.type",
}
_STATUS_VALUES = ("attempted", "unattempted", "bookmarked", "wrong",
                  "correct")
_SORT_ORDERS = {
    "newest": "q.year DESC, q.id DESC",
    "oldest": "q.year ASC, q.id ASC",
    "chapter": "s.name ASC, COALESCE(q.chapter, t.name) ASC, t.name ASC, "
               "q.year DESC, q.id",
    # subject A-Z, newest first inside each subject
    "subject": "s.name ASC, q.year DESC, q.id",
    # grouped by subject, biggest subject first, A-Z inside equal sizes
    "subject_group": "(SELECT COUNT(*) FROM questions q2 "
                     "WHERE q2.subject_id = q.subject_id) DESC, "
                     "s.name ASC, q.year DESC, q.id",
    "difficulty": "q.difficulty ASC, q.year DESC, q.id",
    "difficulty_desc": "q.difficulty DESC, q.year DESC, q.id",
}


def _filter_values(name):
    raw = request.args.get(name) or ""
    return [v.strip() for v in raw.split(",") if v.strip()][:50]


def _status_clause(status, user_id):
    """SQL for one personal-status filter (attempted/bookmarked/...).
    'wrong'/'correct' look at the LATEST attempt, matching the
    mistakes notebook."""
    if status == "attempted":
        return ("EXISTS (SELECT 1 FROM attempts a WHERE a.user_id=? "
                "AND a.question_id=q.id)"), [user_id]
    if status == "unattempted":
        return ("NOT EXISTS (SELECT 1 FROM attempts a WHERE a.user_id=? "
                "AND a.question_id=q.id)"), [user_id]
    if status == "bookmarked":
        return ("EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id=? "
                "AND b.question_id=q.id)"), [user_id]
    if status in ("wrong", "correct"):
        want = 0 if status == "wrong" else 1
        return ("EXISTS (SELECT 1 FROM attempts a WHERE a.user_id=? "
                "AND a.question_id=q.id AND a.correct=? AND a.id = "
                "(SELECT MAX(a2.id) FROM attempts a2 "
                "WHERE a2.user_id=a.user_id "
                "AND a2.question_id=a.question_id))"), [user_id, want]
    return None, []


# Cascade dimensions also drop their descendants when counting facets,
# otherwise picking a subject would collapse the exam list to one exam
# (subject ids belong to a single exam) and the user could never switch.
_FACET_EXCLUDE = {
    "exam": {"exam", "subject", "chapter", "topic", "session", "shift",
             "paper"},
    "subject": {"subject", "chapter", "topic"},
    "chapter": {"chapter", "topic"},
}


_INT_FILTERS = {"exam", "subject", "topic", "year", "difficulty"}


def _coerce_filter_values(db, key, vals):
    """Integer-column filters must reach Postgres as ints, not strings:
    production 500'd on /api/questions?exam=GATE-EC (InvalidTextRepresentation)
    because query-string values were passed through raw. Exam codes resolve
    to ids; difficulty words map via _difficulty; anything unresolvable
    yields no values, which the caller turns into an empty result."""
    if key not in _INT_FILTERS:
        return vals
    out = []
    for v in vals:
        if key == "difficulty" and not v.lstrip("-").isdigit():
            out.append(_difficulty(v))
            continue
        try:
            out.append(int(v))
            continue
        except ValueError:
            pass
        if key == "exam" and db is not None:
            row = db.execute("SELECT id FROM exams WHERE code=?",
                             (v.upper(),)).fetchone()
            if row:
                out.append(row["id"])
    return out


def _question_where(user, exclude=None, db=None):
    """(clauses, params) for the current request's filters.
    exclude drops one dimension (facet-count computation)."""
    excluded = _FACET_EXCLUDE.get(exclude, {exclude} if exclude else set())
    clauses, params = [], []
    for key, col in _FILTER_COLS.items():
        if key in excluded:
            continue
        vals = _coerce_filter_values(db, key, _filter_values(key))
        if _filter_values(key) and not vals:
            clauses.append("1=0")
        elif vals:
            clauses.append("%s IN (%s)" % (col, ",".join("?" * len(vals))))
            params.extend(vals)
    if exclude != "status":
        statuses = [v for v in _filter_values("status")
                    if v in _STATUS_VALUES]
        if statuses and user:
            parts = []
            for st in statuses:
                clause, p = _status_clause(st, user["id"])
                if clause:
                    parts.append(clause)
                    params.extend(p)
            if parts:
                clauses.append("(" + " OR ".join(parts) + ")")
    if exclude != "q":
        search = (request.args.get("q") or "").strip()
        if search:
            # Question text only (EN + Hindi): searching solutions would
            # leak answers before an attempt (search oracle).
            like = "%" + search.replace("\\", "\\\\") \
                .replace("%", "\\%").replace("_", "\\_") + "%"
            clauses.append("(q.text LIKE ? ESCAPE '\\' OR "
                           "COALESCE(q.text_hi,'') LIKE ? ESCAPE '\\')")
            params.extend([like, like])
    return clauses, params


def _where_sql(clauses):
    return (" WHERE " + " AND ".join(clauses)) if clauses else ""


@app.get("/api/questions")
def questions_list():
    db = get_db()
    user = current_user()
    statuses = [v for v in _filter_values("status") if v in _STATUS_VALUES]
    if statuses and not user:
        return jsonify({"error": msg("login_required")}), 401
    clauses, params = _question_where(user, db=db)
    where = _where_sql(clauses)
    total = db.execute("SELECT COUNT(*) AS n FROM questions q" + where,
                       params).fetchone()["n"]
    try:
        limit = int(request.args.get("limit") or 50)
    except ValueError:
        limit = 50
    try:
        offset = int(request.args.get("offset") or 0)
    except ValueError:
        offset = 0
    limit = max(1, min(limit, 50))
    offset = max(0, min(offset, 50000))
    order = _SORT_ORDERS.get(request.args.get("sort") or "newest",
                             _SORT_ORDERS["newest"])
    rows = db.execute(QUESTION_SELECT + where +
                      f" ORDER BY {order} LIMIT ? OFFSET ?",
                      params + [limit, offset]).fetchall()
    bookmarked, attempted = set(), {}
    if user:
        bookmarked = {r["question_id"] for r in db.execute(
            "SELECT question_id FROM bookmarks WHERE user_id=?",
            (user["id"],))}
        if rows:
            ids = [r["id"] for r in rows]
            for r in db.execute(
                    "SELECT a.question_id AS qid, a.correct AS correct "
                    "FROM attempts a WHERE a.user_id=? AND a.question_id "
                    "IN (%s) AND a.id = (SELECT MAX(a2.id) FROM attempts "
                    "a2 WHERE a2.user_id=a.user_id AND "
                    "a2.question_id=a.question_id)"
                    % ",".join("?" * len(ids)), [user["id"]] + ids):
                attempted[r["qid"]] = bool(r["correct"])
    questions = []
    for r in rows:
        q = question_dict(r, bookmarked_ids=bookmarked)
        q["attempted"] = r["id"] in attempted
        q["last_correct"] = attempted.get(r["id"])
        questions.append(q)
    # Gated: browsing never includes answer/solution - they are returned
    # only after an attempt is submitted (see /api/attempt, /api/guest/attempt).
    return jsonify({"questions": questions,
                    "count": total, "returned": len(rows),
                    "limit": limit, "offset": offset,
                    "has_more": offset + len(rows) < total})


@app.get("/api/filters")
def question_filters():
    """Facet options + live counts for the library filter panel.
    Each dimension's counts respect every other active filter."""
    db = get_db()
    user = current_user()

    def facet(dim, select, group, order, extra_where=""):
        clauses, params = _question_where(user, exclude=dim, db=db)
        if extra_where:
            clauses = clauses + [extra_where]
        sql = ("SELECT " + select + ", COUNT(*) AS n FROM questions q "
               "JOIN exams e ON e.id = q.exam_id "
               "JOIN subjects s ON s.id = q.subject_id "
               "JOIN topics t ON t.id = q.topic_id" +
               _where_sql(clauses) + " GROUP BY " + group +
               " ORDER BY " + order)
        return [dict(r) for r in db.execute(sql, params)]

    clauses, params = _question_where(user, db=db)
    total = db.execute("SELECT COUNT(*) AS n FROM questions q" +
                       _where_sql(clauses), params).fetchone()["n"]
    out = {
        "total": total,
        "exams": facet("exam", "e.id AS id, e.code AS code, e.name AS name",
                       "e.id, e.code, e.name", "n DESC"),
        "subjects": facet("subject", "s.id AS id, s.name AS name, "
                          "s.exam_id AS exam_id",
                          "s.id, s.name, s.exam_id", "s.name ASC"),
        "chapters": facet("chapter", "q.chapter AS name",
                          "q.chapter", "q.chapter ASC",
                          "q.chapter IS NOT NULL AND q.chapter != ''"),
        "topics": facet("topic", "t.id AS id, t.name AS name, "
                        "t.subject_id AS subject_id",
                        "t.id, t.name, t.subject_id", "t.name ASC"),
        "years": facet("year", "q.year AS year", "q.year", "q.year DESC",
                       "q.year IS NOT NULL"),
        "sessions": facet("session", "q.session AS name", "q.session",
                          "q.session ASC",
                          "q.session IS NOT NULL AND q.session != ''"),
        "shifts": facet("shift", "q.shift AS name", "q.shift",
                        "q.shift ASC",
                        "q.shift IS NOT NULL AND q.shift != ''"),
        "papers": facet("paper", "q.paper AS name", "q.paper",
                        "q.paper ASC",
                        "q.paper IS NOT NULL AND q.paper != ''"),
        "difficulties": facet("difficulty", "q.difficulty AS difficulty",
                              "q.difficulty", "q.difficulty ASC"),
        "types": facet("type", "q.type AS type", "q.type", "q.type ASC"),
        "status": [],
    }
    if user:
        for st in _STATUS_VALUES:
            clauses, params = _question_where(user, exclude="status", db=db)
            clause, p = _status_clause(st, user["id"])
            clauses = clauses + [clause]
            n = db.execute("SELECT COUNT(*) AS n FROM questions q" +
                           _where_sql(clauses),
                           params + p).fetchone()["n"]
            out["status"].append({"status": st, "n": n})
    return jsonify(out)


@app.get("/api/questions/<int:qid>")
def question_one(qid):
    row = get_db().execute(QUESTION_SELECT + " WHERE q.id=?", (qid,)).fetchone()
    if not row:
        return jsonify({"error": msg("question_not_found")}), 404
    return jsonify({"question": question_dict(row)})


@app.post("/api/guest/attempt")
def guest_attempt():
    """Guest (landing demo / guest library & chapter practice) attempt check.
    The answer + solution are returned ONLY in response to a submitted
    choice; nothing is recorded. A missing choice is not an attempt."""
    if rate_limited(f"guest:{client_ip()}", 20):
        return too_many()
    data = request.get_json(force=True, silent=True) or {}
    db = get_db()
    # Guest reveal is ONLY for the landing demo question (M6): anything
    # else needs a logged-in attempt, so the bank cannot be harvested
    # and active tests cannot be cheated via guest reveal.
    demo = db.execute(
        "SELECT id FROM questions WHERE type='MCQ' AND difficulty=2 "
        "AND solution IS NOT NULL AND solution != '' "
        "ORDER BY year DESC, id LIMIT 1").fetchone()
    if not demo or data.get("question_id") != demo["id"]:
        return jsonify({"error": msg("login_required")}), 401
    row = db.execute(QUESTION_SELECT + " WHERE q.id=?",
                     (data.get("question_id"),)).fetchone()
    if not row:
        return jsonify({"error": msg("unknown_question")}), 400
    if not valid_choice(row, data.get("chosen")):
        return jsonify({"error": msg("pick_answer")}), 400
    return jsonify({"correct": is_correct(row, data.get("chosen")),
                    "question": question_dict(row, include_answer=True)})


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
        return jsonify({"error": msg("unknown_topic")}), 400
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
    due = [question_dict(r) for r in due_rows]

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
        fresh = [question_dict(by_id[i]) for i in served_ids if i in by_id]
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
                fresh = [question_dict(by_id[i]) for i in picked]
    db.commit()
    return jsonify({"due": due, "fresh": fresh, "fresh_blocked": fresh_blocked,
                    "date": today_str()})


@app.post("/api/revision/new")
@login_required
def revision_new():
    """Request another fresh set today (plan-gated)."""
    with _LIMIT_LOCK:
        return _revision_new_locked()


def _revision_new_locked():
    db = get_db()
    uid = g.user["id"]
    if over_limit(g.user, "fresh_set", "fresh_sets_per_day"):
        return jsonify({"error": msg("plan_limit"),
                        "detail": msg("fresh_detail",
                                      limit=limits_for(g.user)["fresh_sets_per_day"]),
                        "upgrade": True}), 403
    served_row = db.execute(
        "SELECT question_ids FROM revision_served WHERE user_id=? AND date=?",
        (uid, today_str())).fetchone()
    served_ids = set(json.loads(served_row["question_ids"])) if served_row else set()
    picked = build_fresh_set(db, uid, served_ids)
    if not picked:
        return jsonify({"error": msg("no_questions_available"),
                        "detail": msg("no_questions_available_detail")}), 400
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
    return jsonify({"fresh": [question_dict(by_id[i]) for i in picked]})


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
        return jsonify({"error": msg("unknown_question")}), 400
    if not valid_choice(row, data.get("chosen")):
        # No real choice = no attempt = no answer/solution reveal.
        return jsonify({"error": msg("pick_answer")}), 400
    # Active-test integrity: a question inside an unsubmitted mock/
    # custom/paper session (last 6h) must not reveal its answer via
    # the practice endpoint mid-test.
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=6)).strftime(
        "%Y-%m-%d %H:%M:%S")
    for sess in db.execute(
            "SELECT question_ids FROM test_sessions WHERE user_id=? "
            "AND submitted=0 AND created_at >= ?",
            (g.user["id"], cutoff)):
        try:
            if row["id"] in json.loads(sess["question_ids"]):
                return jsonify({"error": msg("test_in_progress")}), 403
        except (ValueError, TypeError):
            continue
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
    # Gated: a bookmarked question may never have been attempted.
    return jsonify({"questions": [question_dict(r, bookmarked_ids={r["id"]})
                                  for r in rows]})


@app.post("/api/bookmarks")
@login_required
def bookmarks_toggle():
    data = request.get_json(force=True, silent=True) or {}
    qid = data.get("question_id")
    db = get_db()
    if not db.execute("SELECT id FROM questions WHERE id=?", (qid,)).fetchone():
        return jsonify({"error": msg("unknown_question")}), 400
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
    cap = limits_for(g.user)["mistakes_shown"]
    total = len(rows)
    if cap is not None:
        rows = rows[:cap]
    # Mistakes exception: every question here was already attempted (and
    # got wrong), so showing the answer/solution is allowed.
    return jsonify({"questions": [question_dict(r, include_answer=True) for r in rows],
                    "total": total, "shown": len(rows),
                    "capped": cap is not None and total > len(rows)})


# --------------------------------------------------------------------------
# API: mistake analysis (weak topics, improvement tracking) + leaderboard
# --------------------------------------------------------------------------
# A topic is only called "weak" after enough evidence: at least
# WEAK_MIN_ATTEMPTS attempts AND accuracy below WEAK_MAX_ACCURACY.
# One or two mistakes do not make a topic weak.
WEAK_MIN_ATTEMPTS = 5
WEAK_MAX_ACCURACY = 70.0


def _acc(correct, attempts):
    return round(100.0 * correct / attempts, 1) if attempts else None


def _parse_ts(ts):
    try:
        dt = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _improvement(history):
    """Accuracy change over time from attempt history [(ts, correct), ...]
    in chronological order. Preferred: last 7 days vs everything before.
    If either side has <3 attempts, fall back to first-half vs second-half
    of the attempt sequence. Returns None when there is not enough data
    to say anything honest."""
    if len(history) < 6:
        return None
    cutoff = datetime.now(timezone.utc) - timedelta(days=7)
    before = [c for ts, c in history if ts and ts < cutoff]
    recent = [c for ts, c in history if ts and ts >= cutoff]
    method = "last_7_days_vs_before"
    if len(before) < 3 or len(recent) < 3:
        half = len(history) // 2
        before = [c for _, c in history[:half]]
        recent = [c for _, c in history[half:]]
        method = "first_half_vs_second_half"
    if len(before) < 3 or len(recent) < 3:
        return None
    b_acc, r_acc = _acc(sum(before), len(before)), _acc(sum(recent), len(recent))
    # Weekly buckets (last 8 IST weeks) for a small trend chart.
    weeks = []
    today = today_ist()
    for back in range(7, -1, -1):
        start = today - timedelta(days=today.weekday() + 7 * back)
        end = start + timedelta(days=7)
        bucket = [c for ts, c in history
                  if ts and start <= (ts + timedelta(hours=5, minutes=30)).date() < end]
        weeks.append({"week_start": start.isoformat(),
                      "attempts": len(bucket), "correct": sum(bucket),
                      "accuracy": _acc(sum(bucket), len(bucket))})
    return {"method": method,
            "before_accuracy": b_acc, "before_attempts": len(before),
            "now_accuracy": r_acc, "now_attempts": len(recent),
            "change_pp": round(r_acc - b_acc, 1),
            "weekly": weeks}


def _topic_histories(db, uid):
    """{(exam, subject, topic_id): {...stats, history}} from real attempts."""
    rows = db.execute(
        """SELECT a.correct, a.ts, q.topic_id, t.name AS topic,
                  s.name AS subject, e.code AS exam, e.id AS exam_id,
                  s.id AS subject_id
           FROM attempts a JOIN questions q ON q.id = a.question_id
           JOIN topics t ON t.id = q.topic_id
           JOIN subjects s ON s.id = q.subject_id
           JOIN exams e ON e.id = q.exam_id
           WHERE a.user_id=? ORDER BY a.id""", (uid,)).fetchall()
    topics = {}
    for r in rows:
        t = topics.setdefault(r["topic_id"], {
            "topic_id": r["topic_id"], "topic": r["topic"],
            "subject": r["subject"], "subject_id": r["subject_id"],
            "exam": r["exam"], "exam_id": r["exam_id"],
            "attempted": 0, "correct": 0, "history": []})
        t["attempted"] += 1
        t["correct"] += 1 if r["correct"] else 0
        t["history"].append((_parse_ts(r["ts"]), 1 if r["correct"] else 0))
    for t in topics.values():
        t["wrong"] = t["attempted"] - t["correct"]
        t["accuracy"] = _acc(t["correct"], t["attempted"])
        t["is_weak"] = (t["attempted"] >= WEAK_MIN_ATTEMPTS
                        and t["accuracy"] is not None
                        and t["accuracy"] < WEAK_MAX_ACCURACY)
        t["improvement"] = _improvement(t["history"])
    return topics


def _public_topic(t):
    return {k: t[k] for k in ("topic_id", "topic", "subject", "subject_id",
                              "exam", "exam_id", "attempted", "correct",
                              "wrong", "accuracy", "is_weak", "improvement")}


@app.get("/api/mistakes/analysis")
@login_required
def mistakes_analysis():
    """Exam -> chapter (subject) -> topic accuracy breakdown, weakest
    topics ranked first, with improvement tracking per topic."""
    db = get_db()
    topics = _topic_histories(db, g.user["id"])
    # Nested exam -> chapter -> topics tree.
    exams = {}
    for t in topics.values():
        ex = exams.setdefault(t["exam"], {"exam": t["exam"],
                                          "exam_id": t["exam_id"],
                                          "attempted": 0, "correct": 0,
                                          "chapters": {}})
        ch = ex["chapters"].setdefault(t["subject"], {
            "chapter": t["subject"], "subject_id": t["subject_id"],
            "attempted": 0, "correct": 0, "topics": []})
        for node in (ex, ch):
            node["attempted"] += t["attempted"]
            node["correct"] += t["correct"]
        ch["topics"].append(_public_topic(t))
    exam_list = []
    for ex in exams.values():
        chapters = []
        for ch in ex["chapters"].values():
            ch["topics"].sort(key=lambda x: (x["accuracy"], -x["attempted"]))
            chapters.append({**ch, "wrong": ch["attempted"] - ch["correct"],
                             "accuracy": _acc(ch["correct"], ch["attempted"])})
        chapters.sort(key=lambda c: (c["accuracy"], -c["attempted"]))
        exam_list.append({**ex, "chapters": chapters,
                          "wrong": ex["attempted"] - ex["correct"],
                          "accuracy": _acc(ex["correct"], ex["attempted"])})
    exam_list.sort(key=lambda e: -e["attempted"])
    weak = sorted((t for t in topics.values() if t["is_weak"]),
                  key=lambda t: (t["accuracy"], -t["wrong"]))
    total_attempted = sum(t["attempted"] for t in topics.values())
    total_correct = sum(t["correct"] for t in topics.values())
    if not limits_for(g.user)["full_analysis"]:
        # Basic level (M8): totals only, no weak-topic breakdown.
        return jsonify({
            "analysis_level": "basic",
            "min_attempts_for_weak": WEAK_MIN_ATTEMPTS,
            "weak_accuracy_below": WEAK_MAX_ACCURACY,
            "totals": {"attempted": total_attempted,
                       "correct": total_correct,
                       "wrong": total_attempted - total_correct,
                       "accuracy": _acc(total_correct, total_attempted),
                       "topics_attempted": len(topics),
                       "weak_topics": len(weak)},
            "weak_topics": [], "exams": [], "upgrade": True})
    return jsonify({
        "analysis_level": "full",
        "min_attempts_for_weak": WEAK_MIN_ATTEMPTS,
        "weak_accuracy_below": WEAK_MAX_ACCURACY,
        "totals": {"attempted": total_attempted, "correct": total_correct,
                   "wrong": total_attempted - total_correct,
                   "accuracy": _acc(total_correct, total_attempted),
                   "topics_attempted": len(topics),
                   "weak_topics": len(weak)},
        "weak_topics": [_public_topic(t) for t in weak],
        "exams": exam_list,
    })


def _norm_name(s):
    return re.sub(r"[^a-z0-9]+", " ", str(s or "").lower()).strip()


def _matching_study_material(exam, subject, topic):
    """Existing notes/flashcards for a topic. Exact topic match first;
    subject-level material is labelled as such, never passed off as
    topic-specific."""
    t_norm, s_norm = _norm_name(topic), _norm_name(subject)

    def level(item):
        if item.get("exam") != exam:
            return None
        item_topic = _norm_name(item.get("topic"))
        if item_topic and (item_topic == t_norm
                           or item_topic in t_norm or t_norm in item_topic):
            return "topic"
        if _norm_name(item.get("subject")) == s_norm:
            return "subject"
        return None

    notes, cards = [], []
    for n in load_notes():
        lv = level(n)
        if lv:
            notes.append({**n, "match_level": lv})
    for c in load_flashcards():
        lv = level(c)
        if lv:
            cards.append({**c, "match_level": lv})
    notes.sort(key=lambda n: 0 if n["match_level"] == "topic" else 1)
    cards.sort(key=lambda c: 0 if c["match_level"] == "topic" else 1)
    return notes[:6], cards[:12]


@app.get("/api/mistakes/topic/<int:topic_id>")
@login_required
def mistakes_topic(topic_id):
    """Weak-topic detail: stats + improvement, existing short notes and
    flashcards, a revision card built ONLY from solutions of questions
    this user already attempted in the topic (nothing invented, no
    unattempted solution leaks), and gated practice questions."""
    db = get_db()
    meta = db.execute(
        """SELECT t.id, t.name AS topic, s.id AS subject_id,
                  s.name AS subject, e.id AS exam_id, e.code AS exam
           FROM topics t JOIN subjects s ON s.id = t.subject_id
           JOIN exams e ON e.id = s.exam_id WHERE t.id=?""",
        (topic_id,)).fetchone()
    if not meta:
        return jsonify({"error": msg("topic_not_found")}), 404
    topics = _topic_histories(db, g.user["id"])
    mine = topics.get(topic_id)
    stats = (_public_topic(mine) if mine else {
        "topic_id": topic_id, "topic": meta["topic"],
        "subject": meta["subject"], "subject_id": meta["subject_id"],
        "exam": meta["exam"], "exam_id": meta["exam_id"],
        "attempted": 0, "correct": 0, "wrong": 0, "accuracy": None,
        "is_weak": False, "improvement": None})
    notes, cards = _matching_study_material(
        meta["exam"], meta["subject"], meta["topic"])
    if not limits_for(g.user)["full_analysis"]:
        # Free plan (M8): material only from the fixed preview sets and
        # only for topics the user actually attempted.
        if not mine:
            notes, cards = [], []
        else:
            note_cap = limits_for(g.user)["notes_shown"]
            card_cap = limits_for(g.user)["flashcards_shown"]
            preview_notes = {id(n) for n in _preview_set(load_notes(), note_cap)}
            preview_cards = {c["id"] for c in _preview_cards(card_cap)}
            notes = [n for n in notes
                     if any(n.get("title") == pn.get("title")
                            for pn in _preview_set(load_notes(), note_cap))]
            cards = [c for c in cards if c["id"] in preview_cards]
    # Revision card from the user's own attempted questions in this topic
    # (wrong ones first). Solutions shown only for attempted questions.
    last_attempts = db.execute(
        """SELECT a.question_id, a.correct FROM attempts a
           JOIN questions q ON q.id = a.question_id
           WHERE a.user_id = ? AND q.topic_id = ?
             AND a.id = (SELECT MAX(a2.id) FROM attempts a2
                         WHERE a2.user_id = a.user_id
                           AND a2.question_id = a.question_id)
           ORDER BY a.correct ASC, a.id DESC LIMIT 8""",
        (g.user["id"], topic_id)).fetchall()
    # Free plan: revision points only for questions inside the global
    # mistakes cap (latest wrong set), same as /api/mistakes (M8).
    mistake_cap = limits_for(g.user)["mistakes_shown"]
    allowed_mistakes = None
    if mistake_cap is not None:
        allowed_mistakes = {r["question_id"] for r in db.execute(
            """SELECT a.question_id FROM attempts a
               WHERE a.user_id=? AND a.correct=0 AND a.id = (
                   SELECT MAX(a2.id) FROM attempts a2
                   WHERE a2.user_id=a.user_id
                     AND a2.question_id=a.question_id)
               ORDER BY a.id DESC LIMIT ?""",
            (g.user["id"], mistake_cap))}
    revision_points = []
    generated_cards = []
    for la in last_attempts:
        if allowed_mistakes is not None and not la["correct"] \
                and la["question_id"] not in allowed_mistakes:
            continue
        r = db.execute(QUESTION_SELECT + " WHERE q.id=?",
                       (la["question_id"],)).fetchone()
        q = question_dict(r, include_answer=True)
        point = {"question_id": q["id"], "question": q["question"],
                 "answer": answer_label_text(q), "solution": q["solution"],
                 "you_got_it_right": bool(la["correct"])}
        revision_points.append(point)
        if not cards and q["solution"]:
            generated_cards.append({
                "id": f"gen-{q['id']}", "exam": meta["exam"],
                "subject": meta["subject"], "topic": meta["topic"],
                "title": meta["topic"],
                "front": "Recall the key idea: " + q["question"][:220],
                "back": q["solution"], "match_level": "from_your_mistakes",
                "generated": True})
    # Practice: this topic's questions, wrong/unattempted first, gated.
    practice_rows = db.execute(
        QUESTION_SELECT + """ WHERE q.topic_id=?
           ORDER BY CASE WHEN q.id IN (
               SELECT question_id FROM attempts
               WHERE user_id=? AND correct=1) THEN 1 ELSE 0 END,
             RANDOM() LIMIT 10""", (topic_id, g.user["id"])).fetchall()
    return jsonify({
        "topic": dict(meta), "stats": stats,
        "notes": notes, "flashcards": cards or generated_cards,
        "flashcards_generated": not cards and bool(generated_cards),
        "revision_card": {
            "title": f"{meta['topic']} — revision from your attempts",
            "points": revision_points,
            "source": "Built from solutions of questions you already "
                      "attempted in this topic. Nothing added."},
        "practice_questions": [question_dict(r) for r in practice_rows],
    })


def answer_label_text(q):
    if q["type"] == "MCQ" and q.get("options"):
        return "ABCD"[q["answer"]] + ". " + str(q["options"][q["answer"]])
    return str(q["answer"])


# Leaderboard points: only the FIRST attempt at a question counts, so
# re-answering a known question cannot farm points.
# correct = 10 points, wrong = 2 (showing up counts, accuracy wins).
def _leaderboard_rows(db, period):
    today = today_str()
    if period == "daily":
        # Today's daily-challenge questions only, first attempt each.
        sql = """SELECT u.id, u.display_name, a.question_id, a.correct, a.id AS aid
                 FROM attempts a JOIN users u ON u.id = a.user_id
                 JOIN daily_challenges dc
                   ON dc.user_id = a.user_id AND dc.date = ?
                 WHERE u.leaderboard_opt_in = 1
                   AND u.display_name IS NOT NULL AND u.display_name != ''
                   AND date(datetime(a.ts, '+5 hours', '30 minutes')) = ?
                 ORDER BY a.id"""
        rows = db.execute(sql, (today, today)).fetchall()
        challenge = {}
        for r in db.execute(
                "SELECT user_id, question_ids FROM daily_challenges WHERE date=?",
                (today,)):
            challenge[r["user_id"]] = set(json.loads(r["question_ids"]))
        rows = [r for r in rows
                if r["question_id"] in challenge.get(r["id"], set())]
    else:
        rows = db.execute(
            """SELECT u.id, u.display_name, a.question_id, a.correct, a.id AS aid
               FROM attempts a JOIN users u ON u.id = a.user_id
               WHERE u.leaderboard_opt_in = 1
                 AND u.display_name IS NOT NULL AND u.display_name != ''
               ORDER BY a.id""").fetchall()
    seen, board = set(), {}
    for r in rows:
        key = (r["id"], r["question_id"])
        if key in seen:
            continue
        seen.add(key)
        entry = board.setdefault(r["id"], {
            "user_id": r["id"], "display_name": r["display_name"],
            "points": 0, "attempted": 0, "correct": 0})
        entry["attempted"] += 1
        entry["correct"] += 1 if r["correct"] else 0
        entry["points"] += 10 if r["correct"] else 2
    ranked = sorted(board.values(),
                    key=lambda e: (-e["points"], -e["correct"],
                                   e["display_name"].lower()))
    for i, entry in enumerate(ranked, 1):
        entry["rank"] = i
        entry["accuracy"] = _acc(entry["correct"], entry["attempted"])
    return ranked


@app.get("/api/leaderboard")
def leaderboard():
    """Real registered users only, opt-in with a chosen display name.
    No fake names, no fake scores; empty board says so honestly."""
    period = request.args.get("period", "overall")
    if period not in ("daily", "overall"):
        return jsonify({"error": msg("period_invalid")}), 400
    db = get_db()
    ranked = _leaderboard_rows(db, period)
    user = current_user()
    me = None
    if user:
        me = next((e for e in ranked if e["user_id"] == user["id"]), None)
    joined = db.execute(
        "SELECT COUNT(*) AS n FROM users WHERE leaderboard_opt_in=1 "
        "AND display_name IS NOT NULL AND display_name != ''").fetchone()["n"]
    return jsonify({
        "period": period,
        "entries": [{k: e[k] for k in ("rank", "display_name", "points",
                                        "attempted", "correct", "accuracy")}
                    for e in ranked[:50]],
        "total_ranked": len(ranked),
        "total_joined": joined,
        "me": ({k: me[k] for k in ("rank", "display_name", "points",
                                   "attempted", "correct", "accuracy")}
               if me else None),
        "you_joined": bool(user and user.get("leaderboard_opt_in")),
        "your_display_name": user.get("display_name") if user else None,
        "points_rule": msg("points_rule"),
    })


@app.post("/api/leaderboard/join")
@login_required
def leaderboard_join():
    data = request.get_json(force=True, silent=True) or {}
    db = get_db()
    if data.get("opt_in") is False:
        db.execute("UPDATE users SET leaderboard_opt_in=0 WHERE id=?",
                   (g.user["id"],))
        db.commit()
        return jsonify({"ok": True, "leaderboard_opt_in": False,
                        "display_name": g.user.get("display_name")})
    name = re.sub(r"\s+", " ", str(data.get("display_name") or "")).strip()
    if not (2 <= len(name) <= 30) or "@" in name or "<" in name or ">" in name:
        return jsonify({"error": msg("display_name_invalid")}), 400
    clash = db.execute(
        "SELECT id FROM users WHERE leaderboard_opt_in=1 AND id != ? "
        "AND LOWER(display_name) = LOWER(?)", (g.user["id"], name)).fetchone()
    if clash:
        return jsonify({"error": msg("display_name_taken")}), 409
    db.execute(
        "UPDATE users SET display_name=?, leaderboard_opt_in=1 WHERE id=?",
        (name, g.user["id"]))
    db.commit()
    return jsonify({"ok": True, "leaderboard_opt_in": True,
                    "display_name": name})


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
           WHERE a.user_id=? GROUP BY s.id, s.name, e.code ORDER BY n DESC""", (uid,)).fetchall()
    days = {r["d"] for r in db.execute(
        "SELECT DISTINCT date(datetime(ts, '+5 hours', '30 minutes')) AS d FROM attempts WHERE user_id=?", (uid,))}
    streak, cursor = 0, today_ist()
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
        day = today_ist() - timedelta(days=back)
        row = db.execute(
            """SELECT COUNT(*) AS n, COALESCE(SUM(correct),0) AS c
               FROM attempts WHERE user_id=? AND date(datetime(ts, '+5 hours', '30 minutes'))=?""",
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
def start_test_session(db, user_id, kind, question_ids, total_seconds=None):
    """Server-side test session: submit is bound to the exact questions
    served, once. Without this, /api/mock/submit was a solution-harvest
    and free-limit bypass."""
    sid = secrets.token_urlsafe(24)
    db.execute(
        "INSERT INTO test_sessions(id, user_id, kind, question_ids, total_seconds)"
        " VALUES (?, ?, ?, ?, ?)",
        (sid, user_id, kind, json.dumps(question_ids), total_seconds))
    return sid
@app.post("/api/mock")
@login_required
def mock():
    data = request.get_json(force=True, silent=True) or {}
    db = get_db()
    exam_id = data.get("exam_id")
    if not db.execute("SELECT id FROM exams WHERE id=?", (exam_id,)).fetchone():
        return jsonify({"error": msg("unknown_exam")}), 400
    max_q = limits_for(g.user)["mock_max_questions"]
    try:
        count = int(data.get("count") or 15)
    except (TypeError, ValueError):
        count = 15
    count = max(1, min(count, max_q))
    subject_id = data.get("subject_id")
    if subject_id and not db.execute(
            "SELECT id FROM subjects WHERE id=? AND exam_id=?",
            (subject_id, exam_id)).fetchone():
        return jsonify({"error": msg("subject_not_in_exam")}), 400
    with _LIMIT_LOCK:
        if over_limit(g.user, "mock", "mocks_per_day"):
            return jsonify({"error": msg("plan_limit"),
                            "detail": msg("mock_detail",
                                          limit=limits_for(g.user)["mocks_per_day"]),
                            "upgrade": True}), 403
        if subject_id:
            rows = db.execute(
                QUESTION_SELECT + " WHERE q.exam_id=? AND q.subject_id=? ORDER BY RANDOM() LIMIT ?",
                (exam_id, subject_id, count)).fetchall()
        else:
            rows = db.execute(
                QUESTION_SELECT + " WHERE q.exam_id=? ORDER BY RANDOM() LIMIT ?",
                (exam_id, count)).fetchall()
        if not rows:
            return jsonify({"error": msg("no_questions_selection")}), 400
        bump_usage(db, g.user["id"], "mock")
        sid = start_test_session(db, g.user["id"], "mock",
                                 [r["id"] for r in rows], len(rows) * 120)
        db.commit()
    return jsonify({
        "questions": [question_dict(r, include_answer=False) for r in rows],
        "count": len(rows), "exam_id": exam_id, "subject_id": subject_id,
        "seconds_per_question": 120, "session_id": sid,
    })


def analyse_review(review, seconds_taken=None):
    """Subject/chapter/difficulty breakdown of one submitted test."""
    def bucket(keyfn):
        out = {}
        for item in review:
            k = keyfn(item["question"])
            key = tuple(sorted(k.items()))
            b = out.setdefault(key, {"total": 0, "correct": 0, "seconds": 0,
                                     "_meta": k})
            b["total"] += 1
            b["correct"] += 1 if item["correct"] else 0
            b["seconds"] += int(item.get("seconds") or 0)
        rows = []
        for b in out.values():
            row = {kk: vv for kk, vv in b.items() if kk != "_meta"}
            row.update(b["_meta"])
            row["accuracy"] = round(100.0 * b["correct"] / b["total"], 1)
            rows.append(row)
        return sorted(rows, key=lambda r: (r["accuracy"], -r["total"]))

    by_subject = bucket(lambda q: {"subject": q["subject"], "exam": q["exam"]})
    by_chapter = bucket(lambda q: {"chapter": q["topic"], "subject": q["subject"],
                                   "exam": q["exam"], "topic_id": q["topic_id"]})
    by_difficulty = bucket(lambda q: {"difficulty": q["difficulty"]})
    total_seconds = seconds_taken
    if total_seconds is None:
        total_seconds = sum(int(i.get("seconds") or 0) for i in review) or None
    return {
        "by_subject": by_subject,
        "by_chapter": by_chapter,
        "weak_chapters": [c for c in by_chapter if c["accuracy"] < 100][:5],
        "by_difficulty": by_difficulty,
        "seconds_taken": total_seconds,
        "avg_seconds_per_question": (round(total_seconds / len(review), 1)
                                     if total_seconds and review else None),
    }


@app.post("/api/mock/submit")
@login_required
def mock_submit():
    data = request.get_json(force=True, silent=True) or {}
    items = data.get("items")
    if not isinstance(items, list) or not items or len(items) > 200:
        return jsonify({"error": msg("items_list")}), 400
    if any(not isinstance(i, dict) for i in items):
        return jsonify({"error": msg("item_object")}), 400
    db = get_db()
    with _LIMIT_LOCK:
        sess = db.execute(
            "SELECT * FROM test_sessions WHERE id=? AND user_id=?",
            (data.get("session_id"), g.user["id"])).fetchone()
        if not sess:
            return jsonify({"error": msg("start_test_first")}), 400
        if sess["submitted"]:
            return jsonify({"error": msg("test_already_submitted")}), 409
        db.execute("UPDATE test_sessions SET submitted=1 WHERE id=?", (sess["id"],))
        db.commit()
    allowed = json.loads(sess["question_ids"])
    kind = sess["kind"] if sess["kind"] in ("mock", "custom", "paper") else "mock"
    title_raw = body_str(data, "title", 120)
    title = (title_raw or ("Custom test" if kind == "custom" else
             "Previous-year paper" if kind == "paper" else "Mock test"))
    try:
        seconds_taken = int(data["seconds_taken"]) if data.get("seconds_taken") else None
    except (TypeError, ValueError):
        seconds_taken = None
    cap = (sess["total_seconds"] or 0) + 600
    if seconds_taken is not None:
        seconds_taken = max(0, min(seconds_taken, cap if cap else seconds_taken))
    chosen_by_id = {}
    for item in items:
        qid = item.get("question_id")
        if qid in allowed and qid not in chosen_by_id:
            chosen_by_id[qid] = item
    review, score = [], 0
    for qid in allowed:
        item = chosen_by_id.get(qid, {})
        row = db.execute("SELECT * FROM questions WHERE id=?", (qid,)).fetchone()
        if not row:
            continue
        chosen = item.get("chosen")
        attempted = valid_choice(row, chosen)
        correct = attempted and is_correct(row, chosen)
        score += 1 if correct else 0
        if attempted:
            db.execute(
                "INSERT INTO attempts(user_id, question_id, correct, chosen) VALUES (?, ?, ?, ?)",
                (g.user["id"], row["id"], 1 if correct else 0, str(chosen)))
            update_card(db, g.user["id"], row["id"], correct)
        full = db.execute(QUESTION_SELECT + " WHERE q.id=?", (row["id"],)).fetchone()
        try:
            secs = int(item["seconds"]) if item.get("seconds") is not None else None
        except (TypeError, ValueError):
            secs = None
        if secs is not None:
            secs = max(0, min(secs, 3600))
        # Solution only for attempted questions (M9).
        review.append({"question": question_dict(full, include_answer=attempted),
                       "chosen": chosen if attempted else None,
                       "correct": correct, "seconds": secs})
    result_id = None
    if review:
        cur = db.execute(
            """INSERT INTO test_results(user_id, kind, title, score, total, seconds_taken)
               VALUES (?, ?, ?, ?, ?, ?) RETURNING id""" if db.postgres else
            """INSERT INTO test_results(user_id, kind, title, score, total, seconds_taken)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (g.user["id"], kind, title, score, len(review), seconds_taken))
        result_id = (cur.fetchone()["id"] if db.postgres else cur.lastrowid)
        for item in review:
            db.execute(
                """INSERT INTO test_result_items(result_id, question_id, chosen, correct, seconds)
                   VALUES (?, ?, ?, ?, ?)""",
                (result_id, item["question"]["id"], str(item["chosen"]),
                 1 if item["correct"] else 0, item["seconds"]))
    db.commit()
    return jsonify({"score": score, "total": len(review), "review": review,
                    "result_id": result_id,
                    "analysis": analyse_review(review, seconds_taken)})


@app.get("/api/plans")
def plans():
    user = current_user()
    return jsonify({
        "plans": PLANS,
        "current": user["plan"] if user else None,
        "plan_until": user.get("plan_until") if user and user["plan"] != "free" else None,
        "payments_live": bool(PAYMENTS_ENABLED and UPI_ID),
        "early_access": not PAYMENTS_ENABLED,
        "note": (msg("pricing_note_paid")
                 if PAYMENTS_ENABLED and UPI_ID else
                 msg("pricing_note_free")),
    })


@app.post("/api/upgrade")
@login_required
def upgrade():
    # Legacy direct-activation endpoint: deliberately impossible over HTTP
    # unless PYQVERSE_DEV_UNLOCK=1 (local dev/testing). Real activation goes
    # through the UPI QR + UTR flow below, approved by the admin.
    if not DEV_UNLOCK:
        return jsonify({
            "error": msg("upi_flow"),
            "detail": msg("upi_flow_detail"),
        }), 402
    data = request.get_json(force=True, silent=True) or {}
    target = data.get("plan") if data.get("plan") == "pro49" else "pro49"
    db = get_db()
    now = datetime.now(timezone.utc)
    db.execute("UPDATE users SET plan=?, plan_since=?, plan_until=? WHERE id=?",
               (target, now.isoformat(),
                (now + timedelta(days=30)).isoformat(), g.user["id"]))
    db.commit()
    user = dict(db.execute("SELECT * FROM users WHERE id=?", (g.user["id"],)).fetchone())
    user["plan"] = normalise_plan(user.get("plan"))
    return jsonify({"user": public_user(user), "dev_mode": True})


# --------------------------------------------------------------------------
# Payments: UPI QR + UTR, admin-approved (no gateway, 0% commission).
# Amount is ALWAYS taken from PLANS server-side; the client only picks the
# plan. An order starts 'created' (QR shown), becomes 'pending' when the
# user submits the UTR, and 'approved'/'rejected' by the admin. Approval
# sets users.plan + plan_until = +30 days (extends on renewal).
# --------------------------------------------------------------------------
PAID_PLANS = ("pro49",)
UTR_RE = re.compile(r"^[A-Z0-9]{12,22}$")


def is_admin(user):
    # Dormant UPI-payment approval: the configured ADMIN_EMAIL, and
    # always the Super Admin founder account.
    return bool(user) and (is_super_admin(user) or (bool(ADMIN_EMAIL)
                           and user["email"].lower() == ADMIN_EMAIL))


def admin_required(view):
    """Payment-admin endpoints. The founder must ALSO have done the
    email-OTP step-up (X-Admin-Token): a stolen 30-day login token
    alone must never approve payments or read buyer emails. A
    non-founder ADMIN_EMAIL approver (env-chosen, dormant flow) keeps
    the plain login path."""
    @wraps(view)
    def wrapper(*args, **kwargs):
        admin = current_super_admin()
        if admin:
            g.user = admin
            return view(*args, **kwargs)
        user = current_user()
        if not user:
            return jsonify({"error": msg("login_required")}), 401
        if is_super_admin(user):
            return jsonify({"error": msg("admin_otp_required"),
                            "admin_otp_required": True}), 403
        if not is_admin(user):
            return jsonify({"error": msg("admin_only")}), 403
        g.user = user
        return view(*args, **kwargs)
    return wrapper


def upi_uri(order):
    params = {
        "pa": UPI_ID, "pn": UPI_NAME, "am": f"{order['amount']:.2f}",
        "cu": "INR",
        "tn": f"PYQVerse {PLANS.get(order['plan'], {}).get('name', 'Pro')} {order['ref']}",
        "tr": order["ref"],
    }
    return "upi://pay?" + urllib.parse.urlencode(params)


def qr_svg(uri):
    """QR as inline SVG (pure-python qrcode lib, no Pillow needed)."""
    try:
        import qrcode
        import qrcode.image.svg
        img = qrcode.make(uri, image_factory=qrcode.image.svg.SvgPathImage,
                          box_size=10, border=2)
        buf = io.BytesIO()
        img.save(buf)
        return buf.getvalue().decode()
    except Exception:
        return None


def order_dict(row, with_qr=False):
    out = {
        "id": row["id"], "ref": row["ref"], "plan": row["plan"],
        "plan_name": PLANS.get(row["plan"], {}).get("name", "Pro"),
        "amount": row["amount"],
        "utr": row["utr"], "status": row["status"],
        "created_at": str(row["created_at"]) if row["created_at"] else None,
        "decided_at": row["decided_at"],
    }
    if with_qr and row["status"] == "created" and UPI_ID:
        uri = upi_uri(row)
        out["upi_uri"] = uri
        out["upi_id"] = UPI_ID
        out["qr_svg"] = qr_svg(uri)
    return out


@app.post("/api/payments/orders")
@login_required
def payment_order_create():
    if not PAYMENTS_ENABLED:
        return jsonify({"error": msg("everything_free"),
                        "detail": msg("everything_free_detail")}), 503
    if not UPI_ID:
        return jsonify({"error": msg("payments_soon"),
                        "detail": msg("payments_soon_detail")}), 503
    if rate_limited(f"pay-order:{g.user['id']}", 10, 3600):
        return too_many()
    data = request.get_json(force=True, silent=True) or {}
    plan = data.get("plan")
    if plan not in PAID_PLANS:
        return jsonify({"error": msg("unknown_plan")}), 400
    db = get_db()
    pending = db.execute(
        "SELECT * FROM payment_orders WHERE user_id=? AND status='pending' "
        "ORDER BY id DESC LIMIT 1", (g.user["id"],)).fetchone()
    if pending:
        return jsonify({"error": msg("payment_awaiting"),
                        "order": order_dict(pending)}), 409
    # Reuse an unpaid 'created' order for the same plan instead of spamming
    # new refs every time the pricing page is opened.
    existing = db.execute(
        "SELECT * FROM payment_orders WHERE user_id=? AND plan=? "
        "AND status='created' ORDER BY id DESC LIMIT 1",
        (g.user["id"], plan)).fetchone()
    if existing:
        return jsonify({"order": order_dict(existing, with_qr=True)})
    ref = "PV" + secrets.token_hex(5).upper()
    amount = PLANS[plan]["price_inr"]  # server-side, never from the client
    cur = db.execute(
        """INSERT INTO payment_orders(ref, user_id, plan, amount)
           VALUES (?, ?, ?, ?) RETURNING id""" if db.postgres else
        """INSERT INTO payment_orders(ref, user_id, plan, amount)
           VALUES (?, ?, ?, ?)""",
        (ref, g.user["id"], plan, amount))
    oid = cur.fetchone()["id"] if db.postgres else cur.lastrowid
    db.commit()
    row = db.execute("SELECT * FROM payment_orders WHERE id=?", (oid,)).fetchone()
    return jsonify({"order": order_dict(row, with_qr=True)}), 201


@app.post("/api/payments/orders/<ref>/utr")
@login_required
def payment_order_utr(ref):
    if rate_limited(f"pay-utr:{g.user['id']}", 10, 3600):
        return too_many()
    data = request.get_json(force=True, silent=True) or {}
    utr = body_str(data, "utr", 40)
    if utr is None:
        return jsonify({"error": msg("utr_text")}), 400
    utr = re.sub(r"[\s-]", "", utr).upper()
    if not UTR_RE.match(utr):
        return jsonify({"error": msg("utr_invalid")}), 400
    db = get_db()
    row = db.execute("SELECT * FROM payment_orders WHERE ref=? AND user_id=?",
                     (ref, g.user["id"])).fetchone()
    if not row:
        return jsonify({"error": msg("order_not_found")}), 404
    if row["status"] != "created":
        return jsonify({"error": msg("order_already_status", status=row["status"]),
                        "order": order_dict(row)}), 409
    dupe = db.execute("SELECT id FROM payment_orders WHERE utr=?", (utr,)).fetchone()
    if dupe:
        return jsonify({"error": msg("utr_already")}), 409
    pending = db.execute(
        "SELECT COUNT(*) AS n FROM payment_orders "
        "WHERE user_id=? AND status='pending'", (g.user["id"],)).fetchone()["n"]
    if pending >= 2:
        return jsonify({"error": msg("payments_awaiting_wait")}), 409
    try:
        db.execute("UPDATE payment_orders SET utr=?, status='pending' WHERE id=?",
                   (utr, row["id"]))
        db.commit()
    except Exception:
        db.rollback()
        return jsonify({"error": msg("utr_already")}), 409
    row = db.execute("SELECT * FROM payment_orders WHERE id=?", (row["id"],)).fetchone()
    return jsonify({"order": order_dict(row),
                    "detail": msg("utr_received_detail")})


@app.get("/api/payments/orders")
@login_required
def payment_orders_mine():
    rows = get_db().execute(
        "SELECT * FROM payment_orders WHERE user_id=? ORDER BY id DESC LIMIT 20",
        (g.user["id"],)).fetchall()
    return jsonify({"orders": [order_dict(r) for r in rows],
                    "plan": g.user["plan"],
                    "plan_until": g.user.get("plan_until")
                    if g.user["plan"] != "free" else None})


# --------------------------------------------------------------------------
# Super Admin panel (founder only, 14 Dec 2026).
# Two locks, both server-side: (1) normal login as SUPER_ADMIN_EMAIL,
# (2) a fresh email OTP (purpose 'super_admin', 10-min expiry, hashed,
# max 5 attempts, rate-limited below) exchanged for a 2-hour token
# with scope='super_admin'. No shared password exists anywhere: the
# founder uses his own account password + the OTP in his own inbox.
# --------------------------------------------------------------------------
@app.post("/api/admin/request-otp")
@login_required
def admin_request_otp():
    if not is_super_admin(g.user):
        return jsonify({"error": msg("admin_only")}), 403
    if not g.user.get("email_verified"):
        return jsonify({"error": msg("admin_only")}), 403
    # Tight buckets: this endpoint mails the founder, so it must not be
    # usable as an inbox-flooding button even with his login token.
    if rate_limited(f"admin-otp:{g.user['id']}", 5, 3600):
        return too_many()
    if rate_limited(f"admin-otp-ip:{client_ip()}", 10, 3600):
        return too_many()
    resp, status = _issue_otp(get_db(), g.user, "super_admin")
    return jsonify(resp), status


@app.post("/api/admin/verify-otp")
@login_required
def admin_verify_otp():
    if not is_super_admin(g.user):
        return jsonify({"error": msg("admin_only")}), 403
    data = request.get_json(force=True, silent=True) or {}
    otp = body_str(data, "otp", 20)
    if otp is None or not re.fullmatch(r"\d{6}", otp.strip()):
        return jsonify({"error": msg("otp_invalid")}), 401
    otp = otp.strip()
    if rate_limited(f"admin-otp-verify:{g.user['id']}", 15, 3600):
        return too_many()
    if rate_limited(f"admin-otp-verify-ip:{client_ip()}", 30, 3600):
        return too_many()
    db = get_db()
    rec = db.execute(
        "SELECT * FROM login_otps WHERE user_id=? AND used=0 "
        "AND purpose='super_admin' ORDER BY id DESC",
        (g.user["id"],)).fetchone()
    if not rec:
        return jsonify({"error": msg("otp_expired")}), 401
    try:
        expires = datetime.fromisoformat(str(rec["expires_at"]))
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
    except ValueError:
        expires = None
    if not expires or expires < datetime.now(timezone.utc):
        db.execute("UPDATE login_otps SET used=1 WHERE id=?", (rec["id"],))
        db.commit()
        return jsonify({"error": msg("otp_expired")}), 401
    # Atomic attempt claim (same pattern as login OTP): parallel
    # guesses cannot exceed OTP_MAX_ATTEMPTS.
    claimed = db.execute(
        "UPDATE login_otps SET attempts=attempts+1 "
        "WHERE id=? AND used=0 AND attempts<?",
        (rec["id"], OTP_MAX_ATTEMPTS))
    db.commit()
    if claimed.rowcount != 1:
        db.execute("UPDATE login_otps SET used=1 WHERE id=?", (rec["id"],))
        db.commit()
        return jsonify({"error": msg("otp_too_many_wrong")}), 401
    attempts = db.execute("SELECT attempts FROM login_otps WHERE id=?",
                          (rec["id"],)).fetchone()["attempts"]
    if not hmac.compare_digest(_otp_hash(g.user["id"], otp),
                               rec["otp_hash"]):
        if attempts >= OTP_MAX_ATTEMPTS:
            db.execute("UPDATE login_otps SET used=1 WHERE id=?",
                       (rec["id"],))
            db.commit()
            return jsonify({"error": msg("otp_too_many_wrong")}), 401
        return jsonify({"error": msg(
            "otp_invalid_left", left=OTP_MAX_ATTEMPTS - attempts)}), 401
    # One-time: every outstanding OTP for this account dies now.
    db.execute("UPDATE login_otps SET used=1 WHERE user_id=?",
               (g.user["id"],))
    db.commit()
    token = make_token(g.user["id"], g.user.get("token_version") or 0,
                       scope="super_admin",
                       ttl_seconds=ADMIN_TOKEN_TTL_SECONDS)
    return jsonify({"admin_token": token,
                    "expires_in": ADMIN_TOKEN_TTL_SECONDS,
                    "user": public_user(g.user)})


def _ist_day_utc_range(day):
    """UTC [start, end) text bounds for one IST calendar day, matching
    the 'YYYY-MM-DD HH:MM:SS' UTC text stored in created_at/ts."""
    start = datetime(day.year, day.month, day.day, tzinfo=IST) \
        .astimezone(timezone.utc)
    fmt = "%Y-%m-%d %H:%M:%S"
    return start.strftime(fmt), (start + timedelta(days=1)).strftime(fmt)


def _parse_stored_ts(value):
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


@app.get("/api/admin/dashboard")
@super_admin_required
def admin_dashboard():
    """Everything the Super Admin panel shows, in one call. Counts are
    read live from the database - the panel never shows a number the
    bank/users table does not back."""
    db = get_db()
    today = today_ist()
    t_start, t_end = _ist_day_utc_range(today)

    def one(sql, params=()):
        return db.execute(sql, params).fetchone()["n"]

    users = {
        "total": one("SELECT COUNT(*) AS n FROM users"),
        "verified": one("SELECT COUNT(*) AS n FROM users "
                        "WHERE email_verified=1"),
        "signups_today": one(
            "SELECT COUNT(*) AS n FROM users "
            "WHERE created_at>=? AND created_at<?", (t_start, t_end)),
        "paid": one("SELECT COUNT(*) AS n FROM users "
                    "WHERE plan='pro49'"),
    }
    # Signups per IST day, last 7 days (today included).
    week_start, _ = _ist_day_utc_range(today - timedelta(days=6))
    per_day = {(today - timedelta(days=i)).isoformat(): 0
               for i in range(6, -1, -1)}
    for r in db.execute(
            "SELECT created_at FROM users WHERE created_at>=?",
            (week_start,)):
        dt = _parse_stored_ts(r["created_at"])
        if dt:
            key = dt.astimezone(IST).date().isoformat()
            if key in per_day:
                per_day[key] += 1
    users["signups_last_7_days"] = [
        {"date": d, "count": per_day[d]} for d in sorted(per_day)]

    q = (request.args.get("q") or "").strip()[:100]
    recent_sql = (
        "SELECT u.id, u.name, u.email, u.plan, u.email_verified, "
        "u.lang, u.created_at, "
        "(SELECT COUNT(*) FROM attempts a WHERE a.user_id=u.id) "
        "AS attempts FROM users u ")
    recent_params = ()
    if q:
        # Parameterised LIKE; %/_ in the search text are escaped so
        # they cannot widen the match. (Translator turns LIKE into
        # ILIKE on Postgres, so search is case-insensitive there;
        # SQLite LIKE is case-insensitive for ASCII by default.)
        like = "%" + q.replace("\\", "\\\\").replace("%", "\\%") \
                      .replace("_", "\\_") + "%"
        recent_sql += ("WHERE (u.email LIKE ? ESCAPE '\\' "
                       "OR u.name LIKE ? ESCAPE '\\') ")
        recent_params = (like, like)
    recent_sql += "ORDER BY u.id DESC LIMIT 50"
    recent_users = [{
        "id": r["id"], "name": r["name"], "email": r["email"],
        "plan": normalise_plan(r["plan"]),
        "email_verified": bool(r["email_verified"]),
        "lang": norm_lang(r["lang"]) or "en",
        "created_at": str(r["created_at"]) if r["created_at"] else None,
        "attempts": r["attempts"],
    } for r in db.execute(recent_sql, recent_params)]

    activity = {
        "attempts_total": one("SELECT COUNT(*) AS n FROM attempts"),
        "attempts_today": one(
            "SELECT COUNT(*) AS n FROM attempts "
            "WHERE ts>=? AND ts<?", (t_start, t_end)),
        "active_users_today": one(
            "SELECT COUNT(DISTINCT user_id) AS n FROM attempts "
            "WHERE ts>=? AND ts<?", (t_start, t_end)),
        "tests_total": one("SELECT COUNT(*) AS n FROM test_results"),
        "pending_payment_orders": one(
            "SELECT COUNT(*) AS n FROM payment_orders "
            "WHERE status='pending'"),
    }

    bank = {
        "total_questions": one("SELECT COUNT(*) AS n FROM questions"),
        "exams": one("SELECT COUNT(*) AS n FROM exams"),
        "exams_with_questions": one(
            "SELECT COUNT(DISTINCT exam_id) AS n FROM questions"),
        "subjects": one("SELECT COUNT(*) AS n FROM subjects"),
        "topics": one("SELECT COUNT(*) AS n FROM topics"),
        "with_solution": one(
            "SELECT COUNT(*) AS n FROM questions WHERE solution "
            "IS NOT NULL AND solution != ''"),
        "with_hindi": one(
            "SELECT COUNT(*) AS n FROM questions WHERE text_hi "
            "IS NOT NULL AND text_hi != ''"),
    }
    years_row = db.execute(
        "SELECT MIN(year) AS lo, MAX(year) AS hi FROM questions "
        "WHERE year IS NOT NULL").fetchone()
    bank["year_min"] = years_row["lo"]
    bank["year_max"] = years_row["hi"]
    bank["year_counts"] = {
        str(r["year"]): r["n"] for r in db.execute(
            "SELECT year, COUNT(*) AS n FROM questions "
            "WHERE year IS NOT NULL GROUP BY year ORDER BY year")}

    # Per-exam coverage, incl. the year-by-year split the founder
    # asked for (which years of each exam are in, and how deep).
    exam_years = {}
    for r in db.execute(
            "SELECT exam_id, year, COUNT(*) AS n FROM questions "
            "WHERE year IS NOT NULL GROUP BY exam_id, year "
            "ORDER BY year"):
        exam_years.setdefault(r["exam_id"], {})[str(r["year"])] = r["n"]
    exams_out = []
    for e in sorted(db.execute("SELECT * FROM exams").fetchall(),
                    key=lambda x: exam_sort_key(x["code"])):
        n = one("SELECT COUNT(*) AS n FROM questions WHERE exam_id=?",
                (e["id"],))
        yrs = exam_years.get(e["id"], {})
        exams_out.append({
            "code": e["code"], "name": e["name"],
            "category": exam_category(e["code"]),
            "questions": n,
            "subjects": one("SELECT COUNT(*) AS n FROM subjects "
                            "WHERE exam_id=?", (e["id"],)),
            "topics": one(
                "SELECT COUNT(*) AS n FROM topics t "
                "JOIN subjects s ON s.id=t.subject_id "
                "WHERE s.exam_id=?", (e["id"],)),
            "with_hindi": one(
                "SELECT COUNT(*) AS n FROM questions WHERE exam_id=? "
                "AND text_hi IS NOT NULL AND text_hi != ''",
                (e["id"],)),
            "with_solution": one(
                "SELECT COUNT(*) AS n FROM questions WHERE exam_id=? "
                "AND solution IS NOT NULL AND solution != ''",
                (e["id"],)),
            "year_min": min((int(y) for y in yrs), default=None),
            "year_max": max((int(y) for y in yrs), default=None),
            "years": yrs,
        })
    bank["exams_detail"] = exams_out

    try:
        db.execute("SELECT 1").fetchone()
        db_status = "ok"
    except Exception:
        db_status = "error"
    health = {
        "db": db_status,
        "db_engine": "postgres" if USE_POSTGRES else "sqlite",
        "email_configured": _email_configured(),
        "email_providers": {
            "brevo": bool(_brevo_api_key()),
            "resend": bool(_resend_api_key()),
            "smtp": bool(os.environ.get("SMTP_HOST", "").strip()),
        },
        "payments_enabled": PAYMENTS_ENABLED,
        "google_login_enabled": GOOGLE_LOGIN_ENABLED,
        "production": IS_PRODUCTION,
        "server_time_ist": datetime.now(IST).strftime(
            "%Y-%m-%d %H:%M:%S IST"),
        "uptime_seconds": int(time.time() - _PROCESS_STARTED_AT),
    }
    return jsonify({
        "admin_email": g.admin["email"],
        "users": users, "recent_users": recent_users,
        "activity": activity, "bank": bank, "health": health,
    })


@app.get("/api/admin/stats")
@admin_required
def admin_stats():
    db = get_db()
    total = db.execute("SELECT COUNT(*) AS n FROM users").fetchone()["n"]
    paid = db.execute(
        "SELECT COUNT(*) AS n FROM users WHERE plan = 'pro49'"
    ).fetchone()["n"]
    pending = db.execute(
        "SELECT COUNT(*) AS n FROM payment_orders WHERE status='pending'"
    ).fetchone()["n"]
    return jsonify({"total_users": total, "paid_users": paid,
                    "pending_orders": pending,
                    "payments_enabled": PAYMENTS_ENABLED,
                    "payments_live": bool(PAYMENTS_ENABLED and UPI_ID)})


@app.get("/api/admin/payment-orders")
@admin_required
def admin_payment_orders():
    status = request.args.get("status", "pending")
    if status not in ("created", "pending", "approved", "rejected", "all"):
        return jsonify({"error": msg("unknown_status")}), 400
    sql = ("SELECT o.*, u.email AS user_email, u.name AS user_name "
           "FROM payment_orders o JOIN users u ON u.id = o.user_id ")
    params = ()
    if status != "all":
        sql += "WHERE o.status=? "
        params = (status,)
    sql += "ORDER BY o.id DESC LIMIT 100"
    rows = get_db().execute(sql, params).fetchall()
    out = []
    for r in rows:
        d = order_dict(r)
        d["user_email"] = r["user_email"]
        d["user_name"] = r["user_name"]
        out.append(d)
    counts = {r["status"]: r["n"] for r in get_db().execute(
        "SELECT status, COUNT(*) AS n FROM payment_orders GROUP BY status")}
    return jsonify({"orders": out, "counts": counts})


@app.post("/api/admin/payment-orders/<int:oid>/<decision>")
@admin_required
def admin_payment_decide(oid, decision):
    if decision not in ("approve", "reject"):
        return jsonify({"error": msg("decision_invalid")}), 400
    db = get_db()
    row = db.execute("SELECT * FROM payment_orders WHERE id=?", (oid,)).fetchone()
    if not row:
        return jsonify({"error": msg("order_not_found")}), 404
    if row["status"] != "pending":
        return jsonify({"error": msg("order_not_pending", status=row["status"])}), 409
    confirm = request.get_json(force=True, silent=True) or {}
    if decision == "approve":
        # If the admin UI sends what it verified against the bank
        # statement, it must match the order exactly (L13).
        if confirm.get("confirm_amount") is not None:
            try:
                confirmed = int(confirm["confirm_amount"])
            except (TypeError, ValueError):
                return jsonify({"error": msg("bad_request")}), 400
            if confirmed != int(row["amount"]):
                return jsonify({"error": msg("bad_request")}), 400
        if confirm.get("confirm_utr") and \
                str(confirm["confirm_utr"]).upper() != str(row["utr"] or ""):
            return jsonify({"error": msg("bad_request")}), 400
    now = datetime.now(timezone.utc)
    new_status = "approved" if decision == "approve" else "rejected"
    db.execute(
        "UPDATE payment_orders SET status=?, decided_at=?, decided_by=? WHERE id=?",
        (new_status, now.isoformat(), g.user["email"], oid))
    plan_until = None
    if decision == "approve":
        buyer = db.execute("SELECT * FROM users WHERE id=?",
                           (row["user_id"],)).fetchone()
        base = now
        # Renewing an active plan extends from its current expiry
        # instead of wasting the days already paid for.
        if buyer and normalise_plan(buyer["plan"]) in PAID_PLANS \
                and buyer["plan_until"]:
            try:
                cur_until = datetime.fromisoformat(buyer["plan_until"])
                if cur_until.tzinfo is None:
                    cur_until = cur_until.replace(tzinfo=timezone.utc)
                if cur_until > base:
                    base = cur_until
            except ValueError:
                pass
        plan_until = (base + timedelta(days=30)).isoformat()
        db.execute("UPDATE users SET plan=?, plan_since=?, plan_until=? WHERE id=?",
                   (row["plan"], now.isoformat(), plan_until, row["user_id"]))
    db.commit()
    row = db.execute("SELECT * FROM payment_orders WHERE id=?", (oid,)).fetchone()
    return jsonify({"order": order_dict(row), "plan_until": plan_until})



# --------------------------------------------------------------------------
# API: stream-wise Updates (public read, Super Admin write)
# --------------------------------------------------------------------------
@app.get("/api/updates")
def updates_list():
    """Updates for one exam/stream (its own + family-wide), newest
    first, expired ones last and clearly marked. No exam param +
    logged in = the user's target exam; guests get all exams."""
    if rate_limited(f"updates:{client_ip()}", 120, 3600):
        return too_many()
    db = get_db()
    exam = (request.args.get("exam") or "").strip().upper()
    category = (request.args.get("category") or "").strip().lower()
    if category and category not in UPDATE_CATEGORIES:
        return jsonify({"error": msg("bad_request")}), 400
    user = current_user()
    selected = exam or None
    if not selected and user and user.get("target_exam_id"):
        row = db.execute("SELECT code FROM exams WHERE id=?",
                         (user["target_exam_id"],)).fetchone()
        if row:
            selected = row["code"]
    if selected and selected not in EXAM_NAMES \
            and selected not in UPDATE_FAMILIES:
        return jsonify({"error": msg("bad_request")}), 400
    try:
        limit = max(1, min(100, int(request.args.get("limit", 50))))
    except (TypeError, ValueError):
        limit = 50
    include_expired = request.args.get("include_expired") == "1"
    sql = ("SELECT * FROM exam_updates WHERE is_active=1 AND deleted=0")
    params = []
    if selected:
        codes = update_exam_codes_for(selected)
        sql += " AND exam_code IN (" + ",".join("?" * len(codes)) + ")"
        params.extend(codes)
    if category:
        sql += " AND category=?"
        params.append(category)
    rows = db.execute(sql, tuple(params)).fetchall()
    today = today_ist()
    items = [update_dict(r, today) for r in rows]
    # Live first (soonest deadline first), then dateless/newest, and
    # expired always at the back - an old job never reads as current.
    def sort_key(u):
        expired = 1 if u["status"] == "expired" else 0
        deadline = u["last_date"] or u["event_date"] or "9999-12-31"
        posted = u["posted_date"] or ""
        return (expired, deadline, _NegStr(posted), -u["id"])
    items.sort(key=sort_key)
    expired_count = sum(1 for u in items if u["status"] == "expired")
    if not include_expired:
        items = [u for u in items if u["status"] != "expired"]
    total = len(items)
    items = items[:limit]
    counts = {}
    for r in db.execute(
            "SELECT exam_code, COUNT(*) AS n FROM exam_updates "
            "WHERE is_active=1 AND deleted=0 GROUP BY exam_code"):
        counts[r["exam_code"]] = r["n"]
    return jsonify({
        "updates": items, "total": total,
        "expired_count": expired_count,
        "selected_exam": selected,
        "selected_exam_name": (EXAM_NAMES.get(selected)
                               or UPDATE_FAMILIES.get(selected)),
        "categories": list(UPDATE_CATEGORIES),
        "families": [{"code": c, "name": n}
                     for c, n in UPDATE_FAMILIES.items()],
        "counts_by_exam": counts,
        "today": today.isoformat(),
    })


class _NegStr(str):
    """String that sorts descending inside an ascending tuple sort."""
    def __lt__(self, other):
        return str(self) > str(other)


@app.get("/api/admin/updates")
@super_admin_required
def admin_updates_list():
    rows = get_db().execute(
        "SELECT * FROM exam_updates WHERE deleted=0 "
        "ORDER BY id DESC LIMIT 200").fetchall()
    today = today_ist()
    return jsonify({"updates": [update_dict(r, today) for r in rows],
                    "categories": list(UPDATE_CATEGORIES),
                    "families": [{"code": c, "name": n}
                                 for c, n in UPDATE_FAMILIES.items()]})


@app.post("/api/admin/updates")
@super_admin_required
def admin_updates_create():
    if rate_limited(f"admin-updates:{g.admin['id']}", 60, 3600):
        return too_many()
    data = request.get_json(force=True, silent=True) or {}
    clean = validate_update_payload(data)
    if clean is None:
        return jsonify({"error": msg("update_invalid")}), 400
    if not clean["posted_date"]:
        clean["posted_date"] = today_str()
    db = get_db()
    cols = ("exam_code", "category", "title", "title_hi", "summary",
            "summary_hi", "source_name", "source_url", "posted_date",
            "last_date", "event_date")
    cur = db.execute(
        "INSERT INTO exam_updates(" + ", ".join(cols) +
        ", created_by) VALUES (" + ", ".join("?" * len(cols)) + ", ?)"
        + (" RETURNING id" if db.postgres else ""),
        tuple(clean[c] for c in cols) + (g.admin["email"],))
    uid = cur.fetchone()["id"] if db.postgres else cur.lastrowid
    db.commit()
    row = db.execute("SELECT * FROM exam_updates WHERE id=?",
                     (uid,)).fetchone()
    return jsonify({"update": update_dict(row)}), 201


@app.patch("/api/admin/updates/<int:uid>")
@super_admin_required
def admin_updates_patch(uid):
    db = get_db()
    row = db.execute(
        "SELECT * FROM exam_updates WHERE id=? AND deleted=0",
        (uid,)).fetchone()
    if not row:
        return jsonify({"error": msg("update_not_found")}), 404
    data = request.get_json(force=True, silent=True) or {}
    merged = {k: row.get(k) for k in
              ("exam_code", "category", "title", "title_hi", "summary",
               "summary_hi", "source_name", "source_url", "posted_date",
               "last_date", "event_date")}
    for k in merged:
        if k in data:
            merged[k] = data[k]
    clean = validate_update_payload(merged)
    if clean is None:
        return jsonify({"error": msg("update_invalid")}), 400
    is_active = row.get("is_active", 1)
    if "is_active" in data:
        is_active = 1 if data["is_active"] else 0
    cols = tuple(merged.keys())
    db.execute(
        "UPDATE exam_updates SET " +
        ", ".join(c + "=?" for c in cols) +
        ", is_active=? WHERE id=?",
        tuple(clean[c] for c in cols) + (is_active, uid))
    db.commit()
    row = db.execute("SELECT * FROM exam_updates WHERE id=?",
                     (uid,)).fetchone()
    return jsonify({"update": update_dict(row)})


@app.delete("/api/admin/updates/<int:uid>")
@super_admin_required
def admin_updates_delete(uid):
    db = get_db()
    row = db.execute(
        "SELECT * FROM exam_updates WHERE id=? AND deleted=0",
        (uid,)).fetchone()
    if not row:
        return jsonify({"error": msg("update_not_found")}), 404
    # Soft delete: a deleted seed row must not resurrect on next boot.
    db.execute("UPDATE exam_updates SET deleted=1, is_active=0 "
               "WHERE id=?", (uid,))
    db.commit()
    return jsonify({"ok": True, "id": uid})


# --------------------------------------------------------------------------
# API: chapter-wise browsing + practice
# --------------------------------------------------------------------------
@app.get("/api/chapters")
def chapters():
    """Exam -> subject -> chapter tree with real counts and (when logged in)
    per-chapter attempted/correct progress. Aggregate queries only -
    the old per-subject loop OOM'd on the 287k bank."""
    db = get_db()
    user = current_user()
    exam_id = request.args.get("exam_id")
    exam_rows = sorted(db.execute(
        "SELECT id, code, name FROM exams").fetchall(),
        key=lambda e: exam_sort_key(e["code"]))
    if exam_id:
        exam_rows = [e for e in exam_rows if str(e["id"]) == str(exam_id)]
    progress = {}
    if user:
        for r in db.execute(
                """SELECT q.topic_id AS tid, COUNT(DISTINCT a.question_id) AS attempted,
                          COUNT(DISTINCT CASE WHEN a.correct=1 THEN a.question_id END) AS correct
                   FROM attempts a JOIN questions q ON q.id = a.question_id
                   WHERE a.user_id=? GROUP BY q.topic_id""", (user["id"],)):
            progress[r["tid"]] = (r["attempted"], r["correct"])
    subj_rows = db.execute(
        "SELECT id, exam_id, name FROM subjects ORDER BY name").fetchall()
    topic_rows = db.execute(
        """SELECT t.id, t.subject_id, t.name, COUNT(q.id) AS n,
                  SUM(CASE WHEN q.difficulty=1 THEN 1 ELSE 0 END) AS easy,
                  SUM(CASE WHEN q.difficulty=3 THEN 1 ELSE 0 END) AS hard
           FROM topics t LEFT JOIN questions q ON q.topic_id = t.id
           GROUP BY t.id, t.subject_id, t.name ORDER BY t.name""").fetchall()
    chapters_by_subject = {}
    for topic in topic_rows:
        attempted, correct = progress.get(topic["id"], (0, 0))
        chapters_by_subject.setdefault(topic["subject_id"], []).append({
            "id": topic["id"], "name": topic["name"],
            "questions": topic["n"], "easy": topic["easy"] or 0,
            "hard": topic["hard"] or 0,
            "attempted": attempted, "correct": correct,
            "progress": round(100.0 * attempted / topic["n"], 1)
            if topic["n"] else 0,
        })
    subjects_by_exam = {}
    for subj in subj_rows:
        chapters_ = chapters_by_subject.get(subj["id"], [])
        subjects_by_exam.setdefault(subj["exam_id"], []).append(
            {"id": subj["id"], "name": subj["name"],
             "questions": sum(c["questions"] for c in chapters_),
             "chapters": chapters_})
    out = []
    for exam in exam_rows:
        subjects = subjects_by_exam.get(exam["id"], [])
        total = sum(s_["questions"] for s_ in subjects)
        out.append({"id": exam["id"], "code": exam["code"], "name": exam["name"],
                    "category": exam_category(exam["code"]),
                    "questions": total, "available": total > 0,
                    "coming_soon": total == 0, "subjects": subjects})
    return jsonify({"exams": out, "categories": categories_payload(db)})


@app.get("/api/chapters/<int:topic_id>/questions")
def chapter_questions(topic_id):
    db = get_db()
    meta = db.execute(
        """SELECT t.id, t.name AS chapter, s.id AS subject_id, s.name AS subject,
                  e.id AS exam_id, e.code AS exam
           FROM topics t JOIN subjects s ON s.id = t.subject_id
           JOIN exams e ON e.id = s.exam_id WHERE t.id=?""", (topic_id,)).fetchone()
    if not meta:
        return jsonify({"error": msg("chapter_not_found")}), 404
    difficulty = request.args.get("difficulty")
    clauses, params = ["q.topic_id=?"], [topic_id]
    if difficulty:
        clauses.append("q.difficulty=?")
        params.append(difficulty)
    order = "RANDOM()" if request.args.get("order") == "random" else "q.year DESC, q.id"
    # Bounded payload: an unbounded topic dump burns Neon transfer
    # quota and can OOM the 512MB worker. Client may page with
    # limit/offset (max 500 per call).
    try:
        limit = int(request.args.get("limit") or 500)
    except ValueError:
        limit = 500
    try:
        offset = int(request.args.get("offset") or 0)
    except ValueError:
        offset = 0
    limit = max(1, min(limit, 500))
    offset = max(0, min(offset, 50000))
    total = db.execute(
        "SELECT COUNT(*) AS n FROM questions q WHERE " + " AND ".join(clauses),
        params).fetchone()["n"]
    rows = db.execute(
        QUESTION_SELECT + " WHERE " + " AND ".join(clauses) +
        f" ORDER BY {order} LIMIT ? OFFSET ?",
        params + [limit, offset]).fetchall()
    user = current_user()
    bookmarked, attempted = set(), {}
    if user:
        bookmarked = {r["question_id"] for r in db.execute(
            "SELECT question_id FROM bookmarks WHERE user_id=?", (user["id"],))}
        for r in db.execute(
                """SELECT a.question_id, a.correct FROM attempts a
                   JOIN questions q ON q.id = a.question_id
                   WHERE a.user_id=? AND q.topic_id=?
                     AND a.id = (SELECT MAX(a2.id) FROM attempts a2
                                 WHERE a2.user_id=a.user_id
                                   AND a2.question_id=a.question_id)""",
                (user["id"], topic_id)):
            attempted[r["question_id"]] = bool(r["correct"])
    questions = []
    for r in rows:
        q = question_dict(r, bookmarked_ids=bookmarked)
        q["attempted"] = r["id"] in attempted
        q["last_correct"] = attempted.get(r["id"])
        questions.append(q)
    return jsonify({"chapter": dict(meta), "questions": questions,
                    "count": total, "returned": len(questions),
                    "limit": limit, "offset": offset,
                    "has_more": offset + len(questions) < total})


# --------------------------------------------------------------------------
# API: daily goal + daily challenge
# --------------------------------------------------------------------------
def _streak(db, uid):
    days = {str(r["d"])[:10] for r in db.execute(
        "SELECT DISTINCT date(datetime(ts, '+5 hours', '30 minutes')) AS d FROM attempts WHERE user_id=?", (uid,))}
    streak, cursor = 0, today_ist()
    if cursor.isoformat() not in days:
        cursor -= timedelta(days=1)
    while cursor.isoformat() in days:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def _challenge_ids(db, user):
    today = today_str()
    row = db.execute(
        "SELECT question_ids FROM daily_challenges WHERE user_id=? AND date=?",
        (user["id"], today)).fetchone()
    if row:
        return json.loads(row["question_ids"])
    exam_id = user.get("target_exam_id")
    if exam_id and not db.execute(
            "SELECT id FROM exams WHERE id=?", (exam_id,)).fetchone():
        exam_id = None
    # Sample in SQL: loading every id+difficulty (287k rows) OOM'd.
    rng = random.Random(f"pyqverse-{user['id']}-{today}")
    picked = []
    for diff, want in ((1, 3), (2, 4), (3, 3)):
        sql = "SELECT id FROM questions WHERE difficulty=?"
        params = [diff]
        if exam_id:
            sql += " AND exam_id=?"
            params.append(exam_id)
        sql += " ORDER BY RANDOM() LIMIT ?"
        params.append(want)
        picked.extend(r["id"] for r in db.execute(sql, params))
    if len(picked) < 10:
        sql = "SELECT id FROM questions"
        params = []
        clauses = []
        if exam_id:
            clauses.append("exam_id=?")
            params.append(exam_id)
        if picked:
            clauses.append("id NOT IN (%s)" % ",".join("?" * len(picked)))
            params.extend(picked)
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY RANDOM() LIMIT ?"
        params.append(10 - len(picked))
        picked.extend(r["id"] for r in db.execute(sql, params))
    rng.shuffle(picked)
    db.execute(
        "INSERT OR IGNORE INTO daily_challenges(user_id, date, question_ids) VALUES (?, ?, ?)",
        (user["id"], today, json.dumps(picked)))
    db.commit()
    return picked


@app.get("/api/daily")
@login_required
def daily():
    db = get_db()
    uid = g.user["id"]
    goal = g.user.get("daily_goal") or 20
    done = db.execute(
        "SELECT COUNT(DISTINCT question_id) AS n FROM attempts WHERE user_id=? AND date(datetime(ts, '+5 hours', '30 minutes'))=?",
        (uid, today_str())).fetchone()["n"]
    ids = _challenge_ids(db, g.user)
    questions = []
    if ids:
        rows = db.execute(
            QUESTION_SELECT + " WHERE q.id IN (%s)" % ",".join("?" * len(ids)),
            ids).fetchall()
        by_id = {r["id"]: r for r in rows}
        bookmarked = {r["question_id"] for r in db.execute(
            "SELECT question_id FROM bookmarks WHERE user_id=?", (uid,))}
        questions = [question_dict(by_id[i], bookmarked_ids=bookmarked)
                     for i in ids if i in by_id]
    attempted = {}
    for r in db.execute(
            """SELECT question_id, correct FROM attempts
               WHERE user_id=? AND date(datetime(ts, '+5 hours', '30 minutes'))=? ORDER BY id""", (uid, today_str())):
        # First attempt of the day counts - re-answering after seeing the
        # solution must not inflate the challenge score.
        attempted.setdefault(r["question_id"], bool(r["correct"]))
    challenge_done = [i for i in ids if i in attempted]
    return jsonify({
        "date": today_str(), "goal": goal, "done_today": done,
        "goal_met": done >= goal, "streak": _streak(db, uid),
        "challenge": {
            "questions": questions, "total": len(questions),
            "attempted_ids": challenge_done,
            "correct": sum(1 for i in challenge_done if attempted[i]),
            "completed": len(challenge_done) >= len(questions) and bool(questions),
        },
    })


@app.post("/api/goal")
@login_required
def set_goal():
    data = request.get_json(force=True, silent=True) or {}
    db = get_db()
    if norm_lang(data.get("lang")):
        db.execute("UPDATE users SET lang=? WHERE id=?",
                   (norm_lang(data.get("lang")), g.user["id"]))
        g.user["lang"] = norm_lang(data.get("lang"))
        remember_lang(g.user["lang"])
    if data.get("daily_goal") is not None:
        try:
            goal = int(data["daily_goal"])
        except (TypeError, ValueError):
            return jsonify({"error": msg("daily_goal_number")}), 400
        goal = max(5, min(goal, 200))
        db.execute("UPDATE users SET daily_goal=? WHERE id=?", (goal, g.user["id"]))
    if data.get("target_exam_id") is not None:
        exam_id = data["target_exam_id"] or None
        if exam_id and not db.execute(
                "SELECT id FROM exams WHERE id=?", (exam_id,)).fetchone():
            return jsonify({"error": msg("unknown_exam")}), 400
        db.execute("UPDATE users SET target_exam_id=? WHERE id=?",
                   (exam_id, g.user["id"]))
    db.commit()
    user = dict(db.execute("SELECT * FROM users WHERE id=?", (g.user["id"],)).fetchone())
    return jsonify({"user": public_user(user),
                    "target_exam_id": user.get("target_exam_id")})


# --------------------------------------------------------------------------
# API: custom test builder
# --------------------------------------------------------------------------
@app.post("/api/custom-test")
@login_required
def custom_test():
    data = request.get_json(force=True, silent=True) or {}
    db = get_db()
    exam_id = data.get("exam_id")
    if not db.execute("SELECT id FROM exams WHERE id=?", (exam_id,)).fetchone():
        return jsonify({"error": msg("unknown_exam")}), 400
    plan = limits_for(g.user)
    if over_limit(g.user, "custom_test", "custom_tests_per_day"):
        return jsonify({"error": msg("plan_limit"),
                        "detail": msg("custom_detail",
                                      limit=limits_for(g.user)["custom_tests_per_day"]),
                        "upgrade": True}), 403
    try:
        count = int(data.get("count") or 15)
    except (TypeError, ValueError):
        count = 15
    count = max(1, min(count, plan["mock_max_questions"]))
    try:
        minutes = int(data.get("minutes") or 0)
    except (TypeError, ValueError):
        minutes = 0
    minutes = max(0, min(minutes, 300))
    clauses, params = ["q.exam_id=?"], [exam_id]
    if data.get("subject_id"):
        clauses.append("q.subject_id=?")
        params.append(data["subject_id"])
    topic_ids = [t for t in (data.get("topic_ids") or []) if str(t).isdigit()]
    if topic_ids:
        clauses.append("q.topic_id IN (%s)" % ",".join("?" * len(topic_ids)))
        params.extend(int(t) for t in topic_ids)
    diffs = data.get("difficulties") or (
        [data["difficulty"]] if data.get("difficulty") else [])
    diffs = [int(d) for d in diffs if str(d) in ("1", "2", "3")]
    if diffs:
        clauses.append("q.difficulty IN (%s)" % ",".join("?" * len(diffs)))
        params.extend(diffs)
    years = [int(y) for y in (data.get("years") or []) if str(y).isdigit()]
    if years:
        clauses.append("q.year IN (%s)" % ",".join("?" * len(years)))
        params.extend(years)
    with _LIMIT_LOCK:
        if effective_plan(g.user) == "free" and usage_today(db, g.user["id"], "custom_test") >= 2:
            return jsonify({"error": msg("plan_limit"),
                            "detail": msg("free_custom_detail"),
                            "upgrade": True}), 403
        rows = db.execute(
            QUESTION_SELECT + " WHERE " + " AND ".join(clauses) +
            " ORDER BY RANDOM() LIMIT ?", params + [count]).fetchall()
        if not rows:
            return jsonify({"error": msg("no_questions_match"),
                            "detail": msg("no_questions_match_detail")}), 400
        bump_usage(db, g.user["id"], "custom_test")
        total_seconds = minutes * 60 if minutes else len(rows) * 120
        sid = start_test_session(db, g.user["id"], "custom",
                                 [r["id"] for r in rows], total_seconds)
        db.commit()
    return jsonify({
        "questions": [question_dict(r, include_answer=False) for r in rows],
        "count": len(rows), "exam_id": exam_id,
        "total_seconds": total_seconds, "kind": "custom", "session_id": sid,
    })


# --------------------------------------------------------------------------
# API: notebooks (organised bookmarks)
# --------------------------------------------------------------------------
def _own_notebook(db, notebook_id, uid):
    return db.execute(
        "SELECT * FROM notebooks WHERE id=? AND user_id=?",
        (notebook_id, uid)).fetchone()


@app.get("/api/notebooks")
@login_required
def notebooks_list():
    rows = get_db().execute(
        """SELECT n.id, n.name, n.created_at, COUNT(nq.question_id) AS questions
           FROM notebooks n LEFT JOIN notebook_questions nq ON nq.notebook_id = n.id
           WHERE n.user_id=? GROUP BY n.id, n.name, n.created_at ORDER BY n.id DESC""",
        (g.user["id"],)).fetchall()
    return jsonify({"notebooks": [dict(r) for r in rows]})


@app.post("/api/notebooks")
@login_required
def notebooks_create():
    data = request.get_json(force=True, silent=True) or {}
    name = (body_str(data, "name", 80) or "").strip()
    if not name:
        return jsonify({"error": msg("notebook_name_required")}), 400
    db = get_db()
    if db.postgres:
        cur = db.execute("INSERT INTO notebooks(user_id, name) VALUES (?, ?) RETURNING id",
                         (g.user["id"], name))
        nb_id = cur.fetchone()["id"]
    else:
        cur = db.execute("INSERT INTO notebooks(user_id, name) VALUES (?, ?)",
                         (g.user["id"], name))
        nb_id = cur.lastrowid
    db.commit()
    return jsonify({"notebook": {"id": nb_id, "name": name,
                                 "questions": 0}}), 201


@app.patch("/api/notebooks/<int:notebook_id>")
@login_required
def notebooks_rename(notebook_id):
    data = request.get_json(force=True, silent=True) or {}
    name = (body_str(data, "name", 80) or "").strip()
    if not name:
        return jsonify({"error": msg("notebook_name_required")}), 400
    db = get_db()
    if not _own_notebook(db, notebook_id, g.user["id"]):
        return jsonify({"error": msg("notebook_not_found")}), 404
    db.execute("UPDATE notebooks SET name=? WHERE id=?", (name, notebook_id))
    db.commit()
    return jsonify({"notebook": {"id": notebook_id, "name": name}})


@app.delete("/api/notebooks/<int:notebook_id>")
@login_required
def notebooks_delete(notebook_id):
    db = get_db()
    if not _own_notebook(db, notebook_id, g.user["id"]):
        return jsonify({"error": msg("notebook_not_found")}), 404
    db.execute("DELETE FROM notebook_questions WHERE notebook_id=?", (notebook_id,))
    db.execute("DELETE FROM notebooks WHERE id=?", (notebook_id,))
    db.commit()
    return jsonify({"ok": True})


@app.get("/api/notebooks/<int:notebook_id>")
@login_required
def notebook_detail(notebook_id):
    db = get_db()
    nb = _own_notebook(db, notebook_id, g.user["id"])
    if not nb:
        return jsonify({"error": msg("notebook_not_found")}), 404
    rows = db.execute(
        QUESTION_SELECT + """ JOIN notebook_questions nq ON nq.question_id = q.id
           WHERE nq.notebook_id=? ORDER BY nq.added_at DESC, q.id DESC""",
        (notebook_id,)).fetchall()
    return jsonify({"notebook": {"id": nb["id"], "name": nb["name"]},
                    # Gated: saved != attempted.
                    "questions": [question_dict(r) for r in rows]})


@app.post("/api/notebooks/<int:notebook_id>/questions")
@login_required
def notebook_add(notebook_id):
    data = request.get_json(force=True, silent=True) or {}
    db = get_db()
    if not _own_notebook(db, notebook_id, g.user["id"]):
        return jsonify({"error": msg("notebook_not_found")}), 404
    if not db.execute("SELECT id FROM questions WHERE id=?",
                      (data.get("question_id"),)).fetchone():
        return jsonify({"error": msg("unknown_question")}), 400
    db.execute(
        "INSERT OR IGNORE INTO notebook_questions(notebook_id, question_id) VALUES (?, ?)",
        (notebook_id, data["question_id"]))
    # Saving to a notebook also bookmarks it, so it shows in Bookmarks too.
    db.execute(
        "INSERT OR IGNORE INTO bookmarks(user_id, question_id) VALUES (?, ?)",
        (g.user["id"], data["question_id"]))
    db.commit()
    count = db.execute(
        "SELECT COUNT(*) AS n FROM notebook_questions WHERE notebook_id=?",
        (notebook_id,)).fetchone()["n"]
    return jsonify({"ok": True, "notebook_id": notebook_id, "questions": count})


@app.delete("/api/notebooks/<int:notebook_id>/questions/<int:question_id>")
@login_required
def notebook_remove(notebook_id, question_id):
    db = get_db()
    if not _own_notebook(db, notebook_id, g.user["id"]):
        return jsonify({"error": msg("notebook_not_found")}), 404
    db.execute(
        "DELETE FROM notebook_questions WHERE notebook_id=? AND question_id=?",
        (notebook_id, question_id))
    db.commit()
    return jsonify({"ok": True})


# --------------------------------------------------------------------------
# API: formula flashcards
# --------------------------------------------------------------------------
_FLASHCARDS = None


def load_flashcards():
    global _FLASHCARDS
    if _FLASHCARDS is None:
        _FLASHCARDS = _load_json_file(FLASHCARDS_PATH) + \
            _load_json_file(FLASHCARDS_EXTRA_PATH)
    return _FLASHCARDS


def _preview_cards(cap):
    """Fixed global free-preview deck (M7): round-robin across exams,
    topic cards first. Filters apply INSIDE this set, so filtering can
    never harvest beyond the cap."""
    cards = load_flashcards()
    if cap is None or len(cards) <= cap:
        return list(cards)
    by_exam = {}
    for c in cards:
        by_exam.setdefault(c["exam"], []).append(c)
    for exam_cards in by_exam.values():
        exam_cards.sort(key=lambda c: 0 if c.get("topic") else 1)
    mixed = []
    while len(mixed) < cap and any(by_exam.values()):
        for exam_cards in by_exam.values():
            if exam_cards and len(mixed) < cap:
                mixed.append(exam_cards.pop(0))
    return mixed


def _preview_set(items, cap):
    """Fixed global preview slice for notes (M7)."""
    if cap is None:
        return list(items)
    return list(items[:cap])


@app.get("/api/flashcards")
def flashcards():
    user = current_user()
    cap = limits_for(user)["flashcards_shown"]
    cards = _preview_cards(cap)
    total_matching = len(load_flashcards())
    exam = request.args.get("exam")
    subject = request.args.get("subject")
    topic = request.args.get("topic")
    if exam:
        cards = [c for c in cards if c["exam"] == exam]
    if subject:
        cards = [c for c in cards if c["subject"] == subject]
    if topic:
        cards = [c for c in cards if c.get("topic") == topic]
    known = {}
    if user:
        known = {r["card_id"]: bool(r["known"]) for r in get_db().execute(
            "SELECT card_id, known FROM flashcard_reviews WHERE user_id=?",
            (user["id"],))}
    out = [dict(c, known=known.get(c["id"])) for c in cards]
    subjects = sorted({(c["exam"], c["subject"]) for c in load_flashcards()})
    decks = {}
    for c in load_flashcards():
        key = (c["exam"], c["subject"], c.get("topic") or c["subject"])
        decks[key] = decks.get(key, 0) + 1
    return jsonify({"cards": out, "count": len(out),
                    "total": len(load_flashcards()),
                    "matching": len(out),
                    "capped": cap is not None and total_matching > cap,
                    "subjects": [{"exam": e, "subject": s} for e, s in subjects],
                    "decks": [{"exam": e, "subject": s, "topic": t, "cards": n}
                              for (e, s, t), n in sorted(decks.items())]})


@app.post("/api/flashcards/review")
@login_required
def flashcard_review():
    data = request.get_json(force=True, silent=True) or {}
    card_id = data.get("card_id")
    if card_id not in {c["id"] for c in load_flashcards()}:
        return jsonify({"error": msg("unknown_card")}), 400
    db = get_db()
    db.execute(
        """INSERT INTO flashcard_reviews(user_id, card_id, known) VALUES (?, ?, ?)
           ON CONFLICT(user_id, card_id) DO UPDATE SET known=excluded.known""",
        (g.user["id"], card_id, 1 if data.get("known") is True else 0))
    db.commit()
    return jsonify({"ok": True, "card_id": card_id,
                    "known": data.get("known") is True})



# --------------------------------------------------------------------------
# API: short notes, previous-year paper mode, topic weightage, planner
# --------------------------------------------------------------------------
@app.get("/api/notes")
def notes():
    user = current_user()
    cap = limits_for(user)["notes_shown"]
    items = _preview_set(load_notes(), cap)
    exam = request.args.get("exam")
    subject = request.args.get("subject")
    q = (request.args.get("q") or "").strip().lower()
    if exam:
        items = [n for n in items if n["exam"] == exam]
    if subject:
        items = [n for n in items if n["subject"] == subject]
    if q:
        items = [n for n in items if q in " ".join(
            [n.get("title", ""), n.get("topic", ""), n.get("subject", "")]
            + n.get("points", [])).lower()]
    exams = sorted({n["exam"] for n in load_notes()})
    # Subjects for the subject filter: scoped to the chosen exam so the
    # dropdown never offers a subject with zero notes for that exam.
    subjects = sorted({n["subject"] for n in load_notes()
                       if not exam or n["exam"] == exam})
    # True match count across the full bank (before any preview cap), so
    # the capped notice and "X of Y" line stay honest when filtering.
    matching = len([n for n in load_notes()
                    if (not exam or n["exam"] == exam)
                    and (not subject or n["subject"] == subject)
                    and (not q or q in " ".join(
                        [n.get("title", ""), n.get("topic", ""),
                         n.get("subject", "")]
                        + n.get("points", [])).lower())])
    return jsonify({"notes": items, "count": len(items),
                    "total": len(load_notes()), "matching": matching,
                    "capped": cap is not None and matching > len(items),
                    "exams": exams, "subjects": subjects})


@app.get("/api/papers")
def papers():
    db = get_db()
    exam_id = request.args.get("exam_id", type=int)
    sql = """SELECT e.id AS exam_id, e.code AS exam, q.year AS year,
                    COUNT(*) AS n
             FROM questions q JOIN exams e ON e.id = q.exam_id
             WHERE q.year IS NOT NULL"""
    args = []
    if exam_id:
        sql += " AND q.exam_id=?"
        args.append(exam_id)
    sql += " GROUP BY e.id, e.code, q.year ORDER BY e.code, q.year DESC"
    rows = db.execute(sql, args).fetchall()
    return jsonify({"papers": [dict(r) for r in rows]})


@app.post("/api/papers/start")
@login_required
def paper_start():
    data = request.get_json(force=True, silent=True) or {}
    db = get_db()
    exam_id, year = data.get("exam_id"), data.get("year")
    if not db.execute("SELECT id FROM exams WHERE id=?", (exam_id,)).fetchone():
        return jsonify({"error": msg("unknown_exam")}), 400
    with _LIMIT_LOCK:
        if over_limit(g.user, "mock", "mocks_per_day"):
            return jsonify({"error": msg("plan_limit"), "upgrade": True,
                            "detail": msg("daily_test_detail")}), 403
        rows = db.execute(
            QUESTION_SELECT + " WHERE q.exam_id=? AND q.year=? ORDER BY q.id",
            (exam_id, year)).fetchall()
        if not rows:
            return jsonify({"error": msg("no_questions_paper")}), 404
        full_total = len(rows)
        truncated = False
        if not limits_for(g.user)["full_paper"]:
            cap = limits_for(g.user)["mock_max_questions"]
            if full_total > cap:
                rows, truncated = rows[:cap], True
        bump_usage(db, g.user["id"], "mock")
        sid = start_test_session(db, g.user["id"], "paper",
                                 [r["id"] for r in rows], len(rows) * 120)
        db.commit()
    return jsonify({
        "questions": [question_dict(r, include_answer=False) for r in rows],
        "count": len(rows), "full_total": full_total, "truncated": truncated,
        "exam_id": exam_id, "year": year,
        "seconds_per_question": 120, "session_id": sid})


@app.get("/api/weightage")
def weightage():
    db = get_db()
    exam_id = request.args.get("exam_id", type=int)
    if not exam_id:
        return jsonify({"error": msg("exam_id_required")}), 400
    rows = db.execute(
        """SELECT s.name AS subject, t.name AS topic, q.year AS year,
                  COUNT(*) AS n
           FROM questions q JOIN subjects s ON s.id = q.subject_id
           JOIN topics t ON t.id = q.topic_id
           WHERE q.exam_id=? GROUP BY s.name, t.name, q.year""",
        (exam_id,)).fetchall()
    topics = {}
    years = set()
    for r in rows:
        key = (r["subject"], r["topic"])
        t = topics.setdefault(key, {"subject": r["subject"],
                                    "topic": r["topic"], "total": 0,
                                    "by_year": {}})
        t["total"] += r["n"]
        if r["year"]:
            years.add(r["year"])
            t["by_year"][str(r["year"])] = r["n"]
    out = sorted(topics.values(), key=lambda t: -t["total"])
    total = sum(t["total"] for t in out)
    for t in out:
        t["share_pct"] = round(100.0 * t["total"] / total, 2) if total else 0
    return jsonify({"topics": out, "years": sorted(years), "total": total})


@app.get("/api/planner")
@login_required
def planner_list():
    rows = get_db().execute(
        "SELECT id, title, date, done FROM study_tasks WHERE user_id=?"
        " ORDER BY date, id", (g.user["id"],)).fetchall()
    return jsonify({"tasks": [dict(r, done=bool(r["done"])) for r in rows]})


@app.post("/api/planner")
@login_required
def planner_add():
    data = request.get_json(force=True, silent=True) or {}
    title = (body_str(data, "title", 160) or "").strip()
    date_s = (body_str(data, "date", 10) or "").strip()
    try:
        datetime.strptime(date_s, "%Y-%m-%d")
        valid_date = True
    except ValueError:
        valid_date = False
    if not title or not valid_date:
        return jsonify({"error": msg("task_title_date")}), 400
    cap = limits_for(g.user)["planner_tasks"]
    db = get_db()
    # Check + insert under one lock so parallel adds cannot exceed cap.
    _planner_lock_acquired = _LIMIT_LOCK.acquire()
    try:
        return _planner_add_locked(db, title, date_s, cap)
    finally:
        if _planner_lock_acquired:
            _LIMIT_LOCK.release()


def _planner_add_locked(db, title, date_s, cap):
    if cap is not None:
        n = db.execute(
            "SELECT COUNT(*) AS n FROM study_tasks WHERE user_id=?",
            (g.user["id"],)).fetchone()["n"]
        if n >= cap:
            return jsonify({"error": msg("plan_limit"),
                            "detail": msg("planner_detail", limit=cap),
                            "upgrade": True}), 403
    if db.postgres:
        cur = db.execute(
            "INSERT INTO study_tasks(user_id, title, date) VALUES (?, ?, ?) RETURNING id",
            (g.user["id"], title, date_s))
        new_id = cur.fetchone()["id"]
    else:
        cur = db.execute(
            "INSERT INTO study_tasks(user_id, title, date) VALUES (?, ?, ?)",
            (g.user["id"], title, date_s))
        new_id = cur.lastrowid
    db.commit()
    return jsonify({"ok": True, "id": new_id})


@app.post("/api/planner/<int:task_id>/toggle")
@login_required
def planner_toggle(task_id):
    db = get_db()
    row = db.execute("SELECT done FROM study_tasks WHERE id=? AND user_id=?",
                     (task_id, g.user["id"])).fetchone()
    if not row:
        return jsonify({"error": msg("unknown_task")}), 404
    db.execute("UPDATE study_tasks SET done=? WHERE id=?",
               (0 if row["done"] else 1, task_id))
    db.commit()
    return jsonify({"ok": True, "done": not bool(row["done"])})


@app.delete("/api/planner/<int:task_id>")
@login_required
def planner_delete(task_id):
    db = get_db()
    if not db.execute("SELECT id FROM study_tasks WHERE id=? AND user_id=?",
                      (task_id, g.user["id"])).fetchone():
        return jsonify({"error": msg("unknown_task")}), 404
    db.execute("DELETE FROM study_tasks WHERE id=? AND user_id=?",
               (task_id, g.user["id"]))
    db.commit()
    return jsonify({"ok": True})


# --------------------------------------------------------------------------
# API: score analysis (overall)
# --------------------------------------------------------------------------
@app.get("/api/analysis")
@login_required
def analysis():
    db = get_db()
    uid = g.user["id"]
    by_subject = db.execute(
        """SELECT s.name AS subject, e.code AS exam, COUNT(*) AS n, SUM(a.correct) AS c
           FROM attempts a JOIN questions q ON q.id = a.question_id
           JOIN subjects s ON s.id = q.subject_id JOIN exams e ON e.id = q.exam_id
           WHERE a.user_id=? GROUP BY s.id, s.name, e.code ORDER BY n DESC""",
        (uid,)).fetchall()
    by_chapter = db.execute(
        """SELECT t.id AS topic_id, t.name AS chapter, s.name AS subject,
                  e.code AS exam, COUNT(*) AS n, SUM(a.correct) AS c
           FROM attempts a JOIN questions q ON q.id = a.question_id
           JOIN topics t ON t.id = q.topic_id
           JOIN subjects s ON s.id = q.subject_id JOIN exams e ON e.id = q.exam_id
           WHERE a.user_id=? GROUP BY t.id, t.name, s.name, e.code
           HAVING COUNT(*) >= 3 ORDER BY (SUM(a.correct) * 1.0 / COUNT(*)) ASC, n DESC
           LIMIT 8""", (uid,)).fetchall()
    tests = db.execute(
        """SELECT id, kind, title, score, total, seconds_taken, created_at
           FROM test_results WHERE user_id=? ORDER BY id DESC LIMIT 10""",
        (uid,)).fetchall()
    trend = []
    for back in range(13, -1, -1):
        day = today_ist() - timedelta(days=back)
        row = db.execute(
            """SELECT COUNT(*) AS n, COALESCE(SUM(correct),0) AS c FROM attempts
               WHERE user_id=? AND date(datetime(ts, '+5 hours', '30 minutes'))=?""", (uid, day.isoformat())).fetchone()
        trend.append({"date": day.isoformat(), "attempts": row["n"],
                      "correct": row["c"],
                      "accuracy": round(100.0 * row["c"] / row["n"], 1)
                      if row["n"] else None})
    timing = db.execute(
        """SELECT AVG(seconds) AS avg_s FROM test_result_items i
           JOIN test_results r ON r.id = i.result_id
           WHERE r.user_id=? AND i.seconds IS NOT NULL""", (uid,)).fetchone()

    def acc(r):
        return round(100.0 * r["c"] / r["n"], 1) if r["n"] else None

    full = limits_for(g.user)["full_analysis"]
    return jsonify({
        "analysis_level": "full" if full else "basic",
        "by_subject": [{"subject": r["subject"], "exam": r["exam"],
                        "attempts": r["n"], "correct": r["c"], "accuracy": acc(r)}
                       for r in by_subject],
        "weak_chapters": ([{"topic_id": r["topic_id"], "chapter": r["chapter"],
                           "subject": r["subject"], "exam": r["exam"],
                           "attempts": r["n"], "correct": r["c"],
                           "accuracy": acc(r)} for r in by_chapter] if full else []),
        "recent_tests": [dict(r) for r in tests],
        "trend_14d": trend,
        "avg_seconds_per_question": (round(float(timing["avg_s"]), 1)
                                     if full and timing and timing["avg_s"] is not None
                                     else None),
    })


# --------------------------------------------------------------------------
# API: Google Sign-In + forgot/reset password
# --------------------------------------------------------------------------
@app.get("/api/auth/config")
def auth_config():
    return jsonify({
        "google_enabled": bool(GOOGLE_LOGIN_ENABLED and GOOGLE_CLIENT_ID),
        "google_client_id": (GOOGLE_CLIENT_ID or None)
                            if GOOGLE_LOGIN_ENABLED else None,
        "email_enabled": _email_configured(),
    })


def _verify_google_id_token(credential):
    """Verify a Google ID token via Google's tokeninfo endpoint."""
    url = "https://oauth2.googleapis.com/tokeninfo?" + urllib.parse.urlencode(
        {"id_token": credential})
    try:
        with urllib.request.urlopen(url, timeout=10) as resp:
            info = json.loads(resp.read().decode())
    except Exception:
        return None
    if info.get("aud") != GOOGLE_CLIENT_ID:
        return None
    if info.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
        return None
    try:
        if int(info.get("exp", 0)) < int(time.time()):
            return None
    except (TypeError, ValueError):
        return None
    if str(info.get("email_verified")).lower() != "true" or not info.get("email"):
        return None
    return info


@app.post("/api/auth/google")
def google_login():
    if rate_limited(f"google:{client_ip()}", 20):
        return too_many()
    if not GOOGLE_LOGIN_ENABLED:
        return jsonify({
            "error": msg("google_off"),
            "detail": msg("google_off_detail"),
        }), 503
    if not GOOGLE_CLIENT_ID:
        return jsonify({
            "error": msg("google_not_configured"),
            "detail": msg("google_not_configured_detail"),
        }), 503
    data = request.get_json(force=True, silent=True) or {}
    credential = data.get("credential") or ""
    if not credential:
        return jsonify({"error": msg("google_credential_missing")}), 400
    info = _verify_google_id_token(credential)
    if not info:
        return jsonify({"error": msg("google_credential_invalid")}), 401
    db = get_db()
    email = info["email"].strip().lower()
    sub = info.get("sub")
    row = None
    if sub:
        row = db.execute("SELECT * FROM users WHERE google_sub=?", (sub,)).fetchone()
    if not row:
        row = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    if row:
        if _strong_lang(data):
            db.execute(
                "UPDATE users SET google_sub=?, email_verified=1, "
                "name=COALESCE(name, ?), lang=? WHERE id=?",
                (sub, info.get("name"), _strong_lang(data), row["id"]))
        else:
            db.execute(
                "UPDATE users SET google_sub=?, email_verified=1, "
                "name=COALESCE(name, ?) WHERE id=?",
                (sub, info.get("name"), row["id"]))
    else:
        db.execute(
            "INSERT INTO users(email, passhash, name, google_sub, lang, "
            "email_verified) VALUES (?, ?, ?, ?, ?, 1)",
            (email, "", info.get("name"), sub, resolve_lang(data)))
    db.commit()
    user = dict(db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone())
    return jsonify({"token": make_token(user["id"], user.get("token_version") or 0), "user": public_user(user)})


def _send_reset_email(email, link, lang="en"):
    """Password-reset email: From name PYQVerse, plain text + simple
    HTML, English unless lang is 'hi'."""
    if norm_lang(lang) == "hi":
        subject = "अपना PYQVerse पासवर्ड रीसेट करें"
        text = ("इस PYQVerse खाते के लिए पासवर्ड रीसेट करने का अनुरोध "
                "किया गया था।\n\n"
                "नया पासवर्ड सेट करने के लिए 1 घंटे के भीतर यह लिंक "
                f"खोलें:\n{link}\n\n"
                "यदि यह आपने नहीं किया था, तो इस ईमेल को अनदेखा करें — "
                "आपका पासवर्ड अपरिवर्तित रहेगा।\n\n"
                "PYQVerse")
        html = ("<p>इस PYQVerse खाते के लिए पासवर्ड रीसेट करने का "
                "अनुरोध किया गया था।</p>"
                "<p>नया पासवर्ड सेट करने के लिए 1 घंटे के भीतर यह लिंक "
                f'खोलें:<br><a href="{html_escape(link)}">'
                f"{html_escape(link)}</a></p>"
                "<p>यदि यह आपने नहीं किया था, तो इस ईमेल को अनदेखा "
                "करें — आपका पासवर्ड अपरिवर्तित रहेगा।</p>"
                "<p>PYQVerse</p>")
    else:
        subject = "Reset your PYQVerse password"
        text = ("Someone asked to reset the password for this PYQVerse "
                "account.\n\n"
                "Open this link within 1 hour to set a new password:\n"
                f"{link}\n\n"
                "If this wasn't you, ignore this email \u2014 your "
                "password stays unchanged.\n\n"
                "PYQVerse")
        html = ("<p>Someone asked to reset the password for this "
                "PYQVerse account.</p>"
                "<p>Open this link within 1 hour to set a new "
                f'password:<br><a href="{html_escape(link)}">'
                f"{html_escape(link)}</a></p>"
                "<p>If this wasn't you, ignore this email \u2014 your "
                "password stays unchanged.</p>")
    return _send_email(email, subject, text, _email_html_shell(html))


@app.post("/api/forgot-password")
def forgot_password():
    if rate_limited(f"forgot:{client_ip()}", 5):
        return too_many()
    data = request.get_json(force=True, silent=True) or {}
    email = (body_str(data, "email", 200) or "").strip().lower()
    if email and rate_limited(f"forgot-email:{email}", 3, 3600):
        return too_many()
    if not APP_BASE_URL and not DEV_UNLOCK:
        # H2: never build a reset link from the Host header. Without a
        # configured base URL the endpoint is unavailable for everyone
        # (same answer whether or not the account exists).
        return jsonify({"error": msg("reset_not_configured_detail")}), 503
    db = get_db()
    row = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    # Requested language wins; otherwise the stored user language.
    lang = remember_lang(resolve_lang(
        data, user=dict(row) if row else None))
    # Always answer the same way so the endpoint can't enumerate accounts.
    resp = {"ok": True, "detail": msg("reset_detail_sent", lang)}
    if row:
        token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        expires = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
        # Only the newest reset link is valid (L4).
        db.execute("UPDATE password_resets SET used=1 WHERE user_id=?",
                   (row["id"],))
        db.execute(
            "INSERT INTO password_resets(user_id, token_hash, expires_at) VALUES (?, ?, ?)",
            (row["id"], token_hash, expires))
        db.commit()
        base = APP_BASE_URL or request.host_url.rstrip("/")
        link = f"{base}/#/reset?token={token}"
        sent = False
        if DEV_UNLOCK and not _smtp_configured():
            sent = False
        else:
            # Async send (M2): response timing must not reveal whether
            # the account exists; detail is identical either way.
            threading.Thread(
                target=lambda: _send_reset_email(email, link, lang),
                daemon=True).start()
            sent = True
        if not sent and DEV_UNLOCK:
            # Local development only: no SMTP configured, hand the link back
            # so the flow can be tested end to end. Never in production.
            resp["dev_reset_link"] = link
            resp["detail"] = msg("reset_dev_detail", lang)
    return jsonify(resp)


@app.post("/api/reset-password")
def reset_password():
    if rate_limited(f"reset:{client_ip()}", 10):
        return too_many()
    data = request.get_json(force=True, silent=True) or {}
    token = body_str(data, "token", 500) or ""
    password = data.get("password")
    if not valid_new_password(password):
        return jsonify({"error": msg("password_weak")}), 400
    db = get_db()
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    row = db.execute(
        "SELECT * FROM password_resets WHERE token_hash=? AND used=0",
        (token_hash,)).fetchone()
    if row:
        owner = db.execute("SELECT lang FROM users WHERE id=?",
                           (row["user_id"],)).fetchone()
        remember_lang(resolve_lang(
            data, fallback=owner.get("lang") if owner else None))
    if not row:
        return jsonify({"error": msg("reset_link_invalid")}), 400
    try:
        expires = datetime.fromisoformat(str(row["expires_at"]))
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
    except ValueError:
        expires = None
    if not expires or expires < datetime.now(timezone.utc):
        return jsonify({"error": msg("reset_link_expired")}), 400
    db.execute(
        "UPDATE users SET passhash=?, email_verified=1, "
        "token_version=COALESCE(token_version,0)+1"
        " WHERE id=?", (hash_password(password), row["user_id"]))
    # Every outstanding reset link dies with this one.
    db.execute("UPDATE password_resets SET used=1 WHERE user_id=?",
               (row["user_id"],))
    db.commit()
    # No token here: after a reset the user logs in normally
    # (email + new password, direct).
    return jsonify({"ok": True,
                    "detail": msg("password_changed_detail")})


# --------------------------------------------------------------------------
# Frontend (static SPA)
# --------------------------------------------------------------------------
@app.get("/health")
def health():
    """UptimeRobot ping target: fast, no auth, real DB check.
    200 {"status":"ok","db":"ok"} when healthy, 503 otherwise.
    Also keeps the Render free instance awake. No user data here."""
    try:
        get_db().execute("SELECT 1").fetchone()
        db_status, code = "ok", 200
    except Exception as e:
        app.logger.error("health check DB failed: %s", e)
        db_status, code = "error", 503
    resp = jsonify({"status": "ok" if code == 200 else "error",
                    "db": db_status})
    resp.headers["Cache-Control"] = "no-store"
    return resp, code


_index_html_cache = {}


def _index_html():
    """index.html with the PostHog snippet injected when POSTHOG_KEY
    is set; byte-identical to the static file when it is not.
    Analytics is anonymous: no identify(), no email/name in events,
    autocapture and session recording off (see track() in app.js)."""
    if "html" not in _index_html_cache:
        with open(os.path.join(BASE_DIR, "static", "index.html"),
                  encoding="utf-8") as f:
            html = f.read()
        if POSTHOG_KEY:
            snippet = (
                "<script>!function(t,e){var o,n,p,r;e.__SV||"
                "(window.posthog=e,e._i=[],e.init=function(i,s,a){"
                "function g(t,e){var o=e.split('.');2==o.length&&"
                "(t=t[o[0]],e=o[1]),t[e]=function(){t.push("
                "[e].concat(Array.prototype.slice.call(arguments,0)))}}"
                "(p=t.createElement('script')).type='text/javascript',"
                "p.async=!0,p.src=s.api_host.replace('.i.posthog.com',"
                "'-assets.i.posthog.com')+'/static/array.js',"
                "(r=t.getElementsByTagName('script')[0]).parentNode."
                "insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:"
                "a='posthog',u.people=u.people||[],u.toString=function(t)"
                "{var e='posthog';return'posthog'!==a&&(e+='.'+a),"
                "t||(e+=' (stub)'),e},u.people.toString=function(){"
                "return u.toString(1)+'.people (stub)'},o='init capture "
                "register register_once unregister get_distinct_id "
                "get_session_id get_property getFeatureFlag "
                "getFeatureFlagPayload isFeatureEnabled "
                "reloadFeatureFlags onFeatureFlags onSessionId "
                "startSessionRecording stopSessionRecording opt_in_capturing "
                "has_opted_in_capturing has_opted_out_capturing "
                "opt_out_capturing reset set_config'.split(' '),"
                "n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},"
                "e.__SV=1)}(document,window.posthog||[]);"
                f"posthog.init('{POSTHOG_KEY}',{{api_host:'{POSTHOG_HOST}',"
                "autocapture:false,capture_pageview:false,"
                "disable_session_recording:true,"
                "person_profiles:'identified_only',"
                "persistence:'localStorage'}});</script>")
            html = html.replace("</head>", snippet + "</head>", 1)
        _index_html_cache["html"] = html
    return _index_html_cache["html"]


def _index_response():
    from flask import Response
    return Response(_index_html(), mimetype="text/html")


@app.get("/")
def index():
    return _index_response()


@app.get("/static/<path:name>")
def static_files(name):
    return send_from_directory(os.path.join(BASE_DIR, "static"), name)


# PWA files must live at root scope: the service worker controls "/"
# only when served from "/", and browsers expect the manifest MIME type.
@app.get("/sw.js")
def service_worker():
    resp = send_from_directory(os.path.join(BASE_DIR, "static"), "sw.js",
                               mimetype="application/javascript")
    resp.headers["Service-Worker-Allowed"] = "/"
    resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.get("/manifest.webmanifest")
def web_manifest():
    resp = send_from_directory(os.path.join(BASE_DIR, "static"),
                               "manifest.webmanifest",
                               mimetype="application/manifest+json")
    resp.headers["Cache-Control"] = "no-cache"
    return resp


@app.get("/offline.html")
def offline_page():
    return send_from_directory(os.path.join(BASE_DIR, "static"), "offline.html")


_ICON_SIZES = {"icon-192.png": 192, "icon-512.png": 512,
               "maskable-512.png": 512, "apple-touch-icon.png": 180}
_icon_cache = {}

@app.get("/static/icons/<name>")
def pwa_icon(name):
    # Icons are generated at runtime (Pillow) so the repo stays text-only.
    size = _ICON_SIZES.get(name)
    if not size:
        return jsonify({"error": msg("not_found")}), 404
    if name not in _icon_cache:
        import io
        from PIL import Image, ImageDraw, ImageFont
        img = Image.new("RGB", (size, size), "#0b7a5c")
        d = ImageDraw.Draw(img)
        try:
            font = ImageFont.load_default(size=int(size * 0.58))
        except TypeError:
            font = ImageFont.load_default()
        d.text((size / 2, size / 2), "P", font=font, fill="#ffffff",
               anchor="mm")
        r = max(6, size // 16)
        cx, cy = int(size * 0.72), int(size * 0.72)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill="#f2b33d")
        buf = io.BytesIO()
        img.save(buf, "PNG")
        _icon_cache[name] = buf.getvalue()
    from flask import Response
    resp = Response(_icon_cache[name], mimetype="image/png")
    resp.headers["Cache-Control"] = "public, max-age=86400"
    return resp

@app.get("/robots.txt")
def robots_txt():
    # Keep crawlers/scrapers out of the API (question bank harvesting);
    # the landing page itself stays indexable.
    from flask import Response
    return Response("User-agent: *\nDisallow: /api/\n",
                    mimetype="text/plain")


@app.get("/privacy")
def privacy_page():
    return send_from_directory(os.path.join(BASE_DIR, "static"), "privacy.html")


@app.errorhandler(404)
def not_found(_err):
    if request.path.startswith("/api/") or "." in request.path.rsplit("/", 1)[-1]:
        return jsonify({"error": msg("not_found")}), 404
    return _index_response()


# Seed in a background thread: init_db() streams the whole question bank
# (250k+ questions) into the DB, which takes far longer than Render's
# port-scan window. Running it at import time meant gunicorn never bound
# the port, every deploy timed out, and the old instance kept serving the
# old bank. The existing DB rows serve traffic while seeding tops up;
# /health answers immediately. Set PYQVERSE_SEED_SYNC=1 to force the old
# blocking behaviour (tests / local first run).
if os.environ.get("PYQVERSE_SEED_SYNC") == "1":
    init_db()
else:
    try:
        ensure_schema()
    except Exception:
        import traceback
        traceback.print_exc()
    import threading

    def _seed_in_background():
        try:
            init_db()
        except Exception:
            import traceback
            traceback.print_exc()

    threading.Thread(target=_seed_in_background, daemon=True,
                     name="pyqverse-seed").start()

if __name__ == "__main__":
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=PORT)
