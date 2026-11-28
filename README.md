# Project Vercel — AMSB Ultra-Fast Mobile Hifz Portal

Standalone, zero-bloat Vercel + Supabase web application replacing Streamlit for **Al Madrasa-tus-Saifiyah-tul-Burhaniyah (AMSB)** across all 4 programs (**Main / Mukhayyam**, **Inter-School**, **After-School**, **Sibyaan**).

## Key Highlights
- **100% Mobile-First (`360px` safe, ZERO horizontal scroll):** Wrapped 1-tap pill grids (`6+5` Marks, `5+5` Pages, `5+5+3` Makharij) and vertical day-cards in Monthly Takhteet.
- **`< 45-Second` Single-Scroll Tasmee Sheet:** Murajat, Juz'ul Hali, Jadeed (no Volume, no Timer), and Homework on one smooth scrollable screen with `< 5 ms` instant response.
- **Strict Forward-Only Jadeed Guard:** Blocks accidental backward Surah/Page/Ayah entries for all teachers (keeps E-learning automation clean); **Admin (`Burooj`)** has an explicit override toggle.
- **Mobile Monthly Takhteet (1-Month Jadeed Planner):** Clean 2nd tab with instant holiday-skip ripple, lockable even without email, and live Planned vs. Actual progress.
- **Upgraded 4-School Collective Admin USR Portal (`/admin.html` or `APP_MODE=admin`):**
  1. **📊 Jadeed Pages** — Segment-Delta page counting (credits skipped days accurately!) + `Class` & `Program` badges + `Teacher` filter.
  2. **🔍 Student USR** — 3-in-1 monthly view with `Teacher Name`, `Class`, fixed `ذ` Makhraj & Sipara names, Mon–Sat schedule (future-ready for per-student `scheduled_days`).
  3. **✉️ Daily Email & Activity Log** — Collective daily status + client-driven batch `Send All Unsent`.
  4. **💾 1-Click Full-DB Backup** — Paginated export of all 12 tables (zero 1,000-row truncation).

## Deploying on Vercel (1 Repo → 5 Projects)

### A) 4 Teacher App Projects (`amsb-main`, `amsb-inter`, `amsb-afterschool`, `amsb-sibyaan`)
Connect this repo (`main` branch) to 4 separate Vercel projects, each with:
```env
APP_MODE=teacher
PROGRAM_ID=sibyaan
PROGRAM_NAME=Sibyaan
PROGRAM_COLOR=#d97706
SUPABASE_URL=https://fgvqhccghotlaqoosyfs.supabase.co
SUPABASE_KEY=<anon_key>
SMTP_SERVER=smtp.gmail.com
SMTP_PORT=465
SENDER_EMAIL=msb.mukhayyam53@gmail.com
SENDER_PASSWORD=<gmail_app_password>
```

### B) 1 Collective 4-School Admin USR Portal Project (`amsb-admin`)
Connect the same repo with:
```env
APP_MODE=admin
SUPABASE_SOURCES_JSON=<your 4-school KEY=VALUE or JSON block>
SMTP_SERVER=smtp.gmail.com
SMTP_PORT=465
SENDER_EMAIL=msb.mukhayyam53@gmail.com
SENDER_PASSWORD=<gmail_app_password>
```

## Optional Non-Breaking DB Upgrade (Class & Future Timetable)
Run `supabase/migration_add_class_and_schedule.sql` once in each Supabase SQL Editor to enable `class_name` badges and future per-student `scheduled_days`.

