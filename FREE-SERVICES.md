# PYQVerse Free Services List
Source: ripienaar/free-for-dev (145k+ stars, scan 2026-12-13). Repo ka rule: sirf permanent free tier, trial nahi.
Note: "Card?" me jahan repo ne nahi likha wahan "verify" likha hai — signup ke time confirm karna. Koi signup abhi nahi kiya gaya.

## ⭐ Top 5 — Abhi Lagao
1. **Resend** (resend.com) — Password-reset + welcome email. 3,000 emails/month, 100/day, 3 custom domains free. Card nahi. Flask se API/SMTP dono chalega. Yahi sabse bada bacha kaam hai.
   Backup: **Brevo** (brevo.com) — 9,000/month, 300/day free, card nahi. Zyada limit chahiye to ye.
2. **UptimeRobot** (uptimerobot.com) — Site down ho to email alert + Render free ko jagaye rakhne ke liye ping. 50 monitors, 5-min check free. Card nahi.
3. **Sentry** (sentry.io) — Error monitoring, user ko error aaye to turant pata chale. 5,000 errors/month free. Card nahi.
4. **PostHog** (posthog.com) — Analytics: kitne user, kahan se, kaunsa exam popular. 1M events/month free. Card nahi.
   Saath me **Microsoft Clarity** (clarity.microsoft.com) — session recording + heatmap, bilkul free, no traffic limit.
5. **OneSignal** (onesignal.com) — Push notifications (daily challenge reminder) + 10,000 emails/month. Unlimited push free, card nahi.

## Email Sending (password reset / welcome)
| Service | Free limit | Card? | Link |
|---|---|---|---|
| Resend | 3,000/mo, 100/day, 3 domains | Nahi | resend.com |
| Brevo | 9,000/mo, 300/day | Nahi | brevo.com |
| Mailjet | 6,000/mo, 200/day | Verify | mailjet.com |
| Maileroo | 5,000/mo, unlimited domains | Verify | maileroo.com |
| turboSMTP | 6,000/mo, 200/day, free forever | Verify | serversmtp.com |
| Mailtrap | 4,000/mo, 150/day | Verify | mailtrap.io |
| Plunk | 3,000/mo | Verify | useplunk.com |
| MailerSend | 500/mo | Verify | mailersend.com |
| Zoho Mail | 5 users, 5GB/user, 1 domain (mailbox, support@ type) | Nahi | zoho.com |
| ImprovMX / forwardemail.net | Custom domain email forwarding free | Nahi | improvmx.com |

## Analytics
| Service | Free limit | Card? | Link |
|---|---|---|---|
| PostHog | 1M events/mo | Nahi | posthog.com |
| Google Analytics | Free | Nahi | analytics.google.com |
| Microsoft Clarity | Free, no traffic limit, recording+heatmap | Nahi | clarity.microsoft.com |
| Mixpanel | 100k monthly users | Nahi | mixpanel.com |
| Umami | Privacy-friendly, open-source | Verify | umami.is |
| GoatCounter | 100k pageviews/mo (non-commercial) | Nahi | goatcounter.com |
| Cloudflare Analytics | Free DNS ke saath | Nahi | cloudflare.com |

## Hosting (Render backup / users badhne par)
| Service | Free limit | Card? | Link |
|---|---|---|---|
| Oracle Cloud Always Free | 2 ARM cores + 12GB RAM VM, 200GB disk, 10TB bandwidth — sabse bada free server | **Haan, card verification** | oracle.com/cloud/free |
| Cloudflare Pages + Workers | 500 builds/mo, Workers 100k req/day, free SSL | Nahi | cloudflare.com |
| Google Cloud Run | 2M req/mo free | **Haan, card** | cloud.google.com |
| Northflank | 2 services + 1 database free | Verify | northflank.com |
| PythonAnywhere | 1 Python web app, 512MB, MySQL | Nahi | pythonanywhere.com |
| Alwaysdata | 1GB hosting, Python/PHP/Node, SSH | Nahi | alwaysdata.com |
| Appwrite | Auth + DB + storage + functions, no pausing | Nahi | appwrite.io |
| Vercel/Netlify (static/portfolio) | Free static hosting + SSL | Nahi | vercel.com / netlify.com |

## Database (Neon ke alawa backup)
| Service | Free limit | Card? | Link |
|---|---|---|---|
| Neon (abhi use ho raha) | 0.5GB/project, 100 CU-hours/mo | Nahi | neon.com |
| Supabase | Postgres + Auth + Storage free plan | Nahi | supabase.com |
| Turso | SQLite edge, 9GB, 500 DBs | Nahi | turso.tech |
| MongoDB Atlas | 512MB free | Nahi | mongodb.com |
| Upstash Redis | 500k commands/mo, 256MB (cache/rate-limit) | Nahi | upstash.com |
| Aiven | Free Postgres/Redis, 1GB | Verify | aiven.io |
| Prisma Postgres | 1GB, 200k ops/mo | Nahi | prisma.io |
| CockroachDB | 10GiB free/mo | Verify | cockroachlabs.com |

## Monitoring / Error Tracking
| Service | Free limit | Card? | Link |
|---|---|---|---|
| UptimeRobot | 50 monitors, 5-min check | Nahi | uptimerobot.com |
| Sentry | 5,000 errors/mo | Nahi | sentry.io |
| Better Stack | 10 monitors, 3-min check, status page | Nahi | betterstack.com |
| Healthchecks.io | 20 cron checks (daily jobs ke liye) | Nahi | healthchecks.io |
| Grafana Cloud | 50GB logs, 10 dashboards | Nahi | grafana.com |
| Axiom | 0.5TB logs, 30-day retention | Verify | axiom.co |

## Storage / CDN / Images
| Service | Free limit | Card? | Link |
|---|---|---|---|
| Cloudflare R2 | 10GB storage, 1M writes/mo, no egress fee | Nahi* | cloudflare.com |
| Cloudinary | 25 credits/mo (image transform/storage/CDN) | Nahi | cloudinary.com |
| ImageKit | 20GB bandwidth/mo image CDN | Nahi | imagekit.io |
| Backblaze B2 | 10GB object storage | Verify | backblaze.com |
| Tigris | 5GB S3 storage, no egress | Nahi | tigrisdata.com |
| Gumlet | 250GB video + 30GB image /mo (reels ke liye) | Verify | gumlet.com |
| jsDelivr / cdnjs | Free CDN libraries ke liye | Nahi | jsdelivr.com |

*R2 signup par kabhi card maang sakta hai, verify karna.

## Domain / SSL / DNS
| Service | Kya milta hai | Card? | Link |
|---|---|---|---|
| DigitalPlat (abhi pyqverse.dpdns.org yahi se) | Free subdomains | Nahi | domain.digitalplat.org |
| isroot.in | Free .isroot.in subdomain (India wala) | Nahi | isroot.in |
| Cloudflare DNS + SSL | Free DNS, CDN, SSL, DDoS protection | Nahi | cloudflare.com |
| Let's Encrypt | Free SSL certificate | Nahi | letsencrypt.org |
| GitHub Student Pack | .me/.tech domain offers (card/eligibility issue raha) | — | education.github.com |

## Push Notifications
| Service | Free limit | Card? | Link |
|---|---|---|---|
| OneSignal | Unlimited push, 10k emails/mo | Nahi | onesignal.com |
| Pusher Beams | 2,000 monthly users free push | Verify | pusher.com |
| Firebase Cloud Messaging | Free push (Google) | Nahi | firebase.google.com |

## AI APIs (free credits / free models)
| Service | Free limit | Card? | Link |
|---|---|---|---|
| Google AI Studio (Gemini) | Free Flash models, daily limit | Nahi | aistudio.google.com |
| OpenRouter | Free models (DeepSeek, Llama) rate-limited | Nahi | openrouter.ai |
| Pollinations.AI | Free image generation API, no signup | Nahi | pollinations.ai |
| Kaggle | Free GPU 30 hrs/week (phone verify) | Nahi | kaggle.com |
| Google Colab | Free Jupyter + GPU kabhi-kabhi | Nahi | colab.research.google.com |
| Modal | $30/mo free compute credits | Verify | modal.com |

## Misc Kaam Ki
- **Algolia** — Search (question search tez karne ke liye): 10k searches/mo free — algolia.com
- **Formspree/Formcarry type** — Portfolio contact form backend free tier
- **Buttondown** — Newsletter 100 subscribers free — buttondown.com
- **Canva / Photopea / Figma** — Design free tiers (reel thumbnails, posters)
- **Excalidraw** — Diagrams free — excalidraw.com
- **GitHub Actions** — CI/CD free minutes (tests auto chalane ke liye)
- **ngrok / Cloudflare Tunnel** — Localhost ko public URL demo ke liye

## Salah
Abhi Render + Neon theek hai. Pehle Resend (email) + UptimeRobot + Sentry + PostHog lagao — chaaro free, card nahi, ek din ka kaam. Users 1000+ ho jayein to Oracle Cloud VM (card lagega) ya Cloudflare par shift sochna.
