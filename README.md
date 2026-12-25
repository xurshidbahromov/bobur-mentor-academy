<div align="center">

# Bobur Mentor Academy

**Full-Stack Education Platform, Interactive LMS & Telegram Bot Ecosystem**

[![Live Platform](https://img.shields.io/badge/-Live%20Platform-F3F4F6?style=for-the-badge&logo=vercel&logoColor=0B0F14&labelColor=3DD68C)](https://bobur-mentor-academy.vercel.app)
[![React 19](https://img.shields.io/badge/-React%2019-11161E?style=for-the-badge&logo=react&logoColor=C9D1D9&labelColor=21262D)](#tech-stack)
[![Supabase](https://img.shields.io/badge/-Supabase-11161E?style=for-the-badge&logo=supabase&logoColor=C9D1D9&labelColor=21262D)](#tech-stack)
[![Telegram Bot](https://img.shields.io/badge/-Telegraf%20Bot-11161E?style=for-the-badge&logo=telegram&logoColor=C9D1D9&labelColor=21262D)](#tech-stack)

</div>

---

## Overview

**Bobur Mentor Academy** is an end-to-end education platform built for modern learning centers and students — combining interactive STEM/math lessons, automated quizzes, a DTM exam calculator, gamified leaderboards, an admin CRM, and a serverless **Telegram Bot** for student auth and attendance notifications.

- **Live Deployment:** [bobur-mentor-academy.vercel.app](https://bobur-mentor-academy.vercel.app)
- **Multilingual UI:** Built-in support for **English (`en`)**, **Russian (`ru`)**, and **Uzbek (`uz`)**
- **Native Math Engine:** Renders complex mathematical formulas with **KaTeX** and interactive input via **MathLive**

---

## Key Features

| Module | Location | Highlights |
| :--- | :--- | :--- |
| **Courses & Lessons** | `CourseDetailPage`, `LessonDetailPage` | Structured curriculum browsing and rich lesson views with math rendering |
| **Quizzes Hub** | `QuizzesHubPage`, `QuizPage` | Timed interactive quizzes with KaTeX & MathLive formula support |
| **DTM Calculator** | `DtmCalculatorPage` | University entrance score calculator tailored for Uzbekistan applicants |
| **Gamification** | `LeaderboardPage`, `ShopPage` | Student rankings, XP/points economy, and rewards store |
| **Student Dashboard** | `DashboardPage`, `ProfilePage` | Progress tracking, achievements, and profile customization |
| **Admin & CRM** | `src/pages/admin/`, `crm_schema.sql` | Student management, cohorts, attendance, and CRM workflows |
| **Telegram Bot & Cron** | `api/bot.js`, `api/telegram-auth.js`, `api/attendance-cron.js` | Telegram authentication, bot commands, and automated attendance cron jobs |

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, Vite, React Router v7, Tailwind CSS v4, Framer Motion |
| **State & Data** | TanStack React Query v5, Supabase JS Client |
| **Math & UX** | KaTeX, MathLive, Lucide Icons, Sonner, NProgress, `canvas-confetti` |
| **Backend & Bot** | Supabase (PostgreSQL + Auth), Vercel Serverless Functions, Telegraf |
| **Observability** | Vercel Analytics, Vercel Speed Insights |

---

## Project Structure

```text
bobur-mentor-academy/
├── api/
│   ├── bot.js                # Telegraf Telegram bot webhook handler
│   ├── telegram-auth.js      # Telegram login verification endpoint
│   ├── attendance-cron.js    # Scheduled attendance notifications
│   └── cron.js               # Automated background jobs
├── src/
│   ├── pages/                # Dashboard, Courses, Quizzes, DTM Calculator, Leaderboard, Shop, Admin
│   ├── components/           # Reusable UI & domain components
│   ├── locales/              # en.js, ru.js, uz.js translations
│   ├── context/ & hooks/     # Auth, theme & custom data hooks
│   └── lib/ & utils/         # Supabase client and helpers
├── supabase/                 # Database migrations & Supabase config
└── crm_schema.sql            # Relational CRM schema definition
```

---

## Getting Started

```bash
# 1. Clone the repository
git clone https://github.com/xurshidbahromov/bobur-mentor-academy.git
cd bobur-mentor-academy

# 2. Install dependencies
npm install

# 3. Configure environment variables (.env)
# VITE_SUPABASE_URL=...
# VITE_SUPABASE_ANON_KEY=...
# TELEGRAM_BOT_TOKEN=...

# 4. Run development server
npm run dev
```

### Build & Lint

```bash
npm run build
npm run preview
npm run lint
```

---

## Author

**Xurshid Bahromov** — Full-Stack Software & AI/ML Engineer  
[GitHub](https://github.com/xurshidbahromov) · [LinkedIn](https://linkedin.com/in/xurshid-bahromov) · [Portfolio](https://xurshidbahromov.github.io)
