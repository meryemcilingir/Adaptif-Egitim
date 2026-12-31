# 🎓 Adaptif — Adaptive learning platform

[Türkçe](README.tr.md) · **English**

A role-based learning management system built around **Outcome-Based Education (OBE)** and
**adaptive learning**. It covers programs and courses, learning content, a question bank with a
review workflow, exam blueprints, timed exam sessions, grading, learning analytics and
rule-based study recommendations, all in one application with six user roles.

- **Live demo:** https://adaptif-web.onrender.com. The free servers sleep when idle, so the first
  load can take **30–60 seconds**. Pick any role on the sign-in page; every demo account uses the
  password `demo1234`. The interface is available in English and Turkish (TR/EN switch in the top bar).
- **Tech stack:** Angular 21 (standalone, zoneless, Signals) · TypeScript · RxJS · SCSS ·
  Transloco (i18n) · ApexCharts · NestJS 12 · PostgreSQL 17 · Prisma 7 · JWT · Docker · GitHub Actions
- **Run it locally:** `cp .env.example .env`, fill in `POSTGRES_PASSWORD` and `JWT_SECRET`, then
  `docker compose up -d --build` and open http://localhost:8080. Details are in
  *Running locally* below.

---

# 🚀 Features

## 👥 Role-Based Access Control (RBAC)

The platform supports six user roles:

- Platform Administrator
- Program Manager
- Instructor
- Assessment Specialist
- Student
- Observer

Each role only reaches the screens that belong to its responsibilities.

---

# 📚 Program Management

- Programs
- Course management
- Learning outcome management
- Learning outcome map
- Prerequisite relationships
- Publish workflow

---

# 📄 Content Management

Supported content types:

- Video
- PDF
- Presentation
- Quiz
- Assignment
- External link

Features:

- Content CRUD
- Content per course
- Filtering
- Search
- Pagination

---

# ❓ Question Bank

A central place to manage questions.

Supported features:

- Question CRUD
- Question versioning
- Question preview
- Filtering
- Search
- Pagination
- Bulk operations
- Version history

---

# ✅ Question Review Workflow

Questions are never used in exams straight away.

Every question goes through this quality-control process:

```text
Instructor

↓

Draft

↓

Under Review

↓

Revision Requested

↓

Under Review

↓

Approved

↓

Published

↓

Archived
```

### Instructor

- Writes the question
- Updates the question
- Submits it for review
- Applies requested revisions

### Assessment Specialist

- Reviews the question
- Requests revisions
- Leaves comments
- Approves it
- Analyses question quality

---

# 📝 Exam Blueprint

Exams are not assembled at random.

An exam blueprint is prepared first. The blueprint defines:

- how questions are distributed across learning outcomes
- difficulty levels
- the number of questions
- learning outcome coverage

Once the blueprint is complete, the system selects matching questions automatically.

---

# 🧪 Exam System

- Exam builder
- Blueprint validation
- Automatic question selection
- Preview
- Publish workflow
- Timer
- Autosave
- Offline support
- Reconnect
- Question navigation
- Flagging questions
- Attempt management

---

# 📊 Analytics

Each role gets its own analytics screens.

## Program Manager

- Overview
- Trends
- Cohort analytics
- Learning velocity
- Top performers
- Recommendation analytics

## Assessment Specialist

- Learning outcome analytics
- Mastery heatmap
- Item difficulty analysis
- Item analysis
- Assessment quality reports

## Instructor

- Student progress
- Course analytics
- Exam results

## Student

- Weekly progress
- Learning streak
- Personal analytics
- Learning path

---

# 🤖 Adaptive Learning

The student dashboard includes these cards:

- Continue learning
- Today's goal
- Learning streak
- Recommended for you
- Weekly progress

The system recommends content based on the student's progress. Recommendations are rule-based
and explainable: every recommendation states why it was made.

---

# 🔐 Security

- Role-based access control
- Route guards
- Permission-based navigation
- Blocking direct URL access without permission
- Hiding actions the user is not allowed to perform

---

# 🎨 User Interface

- Responsive design
- Modern dashboard
- In-house component library (`shared/components`: table, form fields, dialog, chart card…); no UI framework
- Lucide icons, ApexCharts charts
- Light and dark theme
- English and Turkish interface (Transloco, switchable at runtime)

---

# 🏗️ Project Architecture

The project uses a **feature-based architecture**.

```
src/app/
├── core/          API client and interceptors, session and permissions, i18n, global stores
├── shared/        domain-agnostic components, pipes, validators, utilities
├── layout/        app shell: sidebar + top bar
└── features/
    ├── adaptive-learning/   programs, courses, learning outcomes, content, question bank,
    │                        exam blueprints, exams and sessions, grading, analytics, learning path
    ├── administration/      users, roles, terms, notifications, settings, audit log
    ├── auth/                sign-in page
    └── system/              403, 404, developer panel
public/i18n/       translation files (en.json, tr.json; feature scopes in subfolders)
backend/           NestJS + Prisma API
```

---

# 🛠️ Technologies

- **Frontend:** Angular 21 (standalone, zoneless, Signals), TypeScript, RxJS, SCSS
- **Internationalization:** Transloco, with `en` and `tr` JSON files loaded per feature
- **Backend:** NestJS 12, PostgreSQL 17, Prisma 7 (`backend/`)
- **Authentication:** JWT + bcrypt; roles, permissions and data scope are enforced on the server
- **Deployment:** Docker Compose (PostgreSQL + API + nginx); the live demo runs on Render + Neon
- **CI:** GitHub Actions builds and tests the frontend and backend and checks translation keys
- Feature-based architecture

---

# ▶️ Running locally

## One command (Docker)

```bash
cp .env.example .env                              # fill in POSTGRES_PASSWORD and JWT_SECRET
docker compose up -d --build                      # http://localhost:8080
docker compose --profile seed run --rm seed       # loads the demo data (deletes existing data)
SEED_LANG=en docker compose --profile seed run --rm seed   # the same demo data in English
```

To generate a `JWT_SECRET`: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
The API refuses to start with a weak or empty secret.

## Development setup

```bash
cd backend && cp .env.example .env && npm install   # create .env first: the install step needs DATABASE_URL
docker compose up -d                  # PostgreSQL only (backend/docker-compose.yml)
npm run db:migrate && npm run db:seed
npm run start:dev                     # API: http://localhost:3000/api

cd .. && npm install && npm start     # App: http://localhost:4200 (/api → proxy → backend)
```

`SEED_LANG=en|tr` (default `tr`) picks the language of the demo data: names, titles, programs,
courses, outcomes, content, questions, exams, tags, cohorts, notifications and campaigns. IDs and
demo logins are the same in both languages, e.g. `SEED_LANG=en npm run db:seed`. Records written
while the app runs (session timelines, audit changes, version notes) are stored as Turkish text and
shown in the active language from their stored type.

Every demo account uses the password `demo1234` (for example `student@adaptif.dev`,
`instructor@adaptif.dev`, `specialist@adaptif.dev`, `manager@adaptif.dev`, `observer@adaptif.dev`,
`admin@adaptif.dev`).

Useful checks (the same ones CI runs):

```bash
npm run build && npm test -- --watch=false   # frontend
npm run i18n:check                           # every translation key exists in both en and tr
cd backend && npm run build && npm test      # backend
```

## Demo mode

The live demo shares six accounts and one public password, so the API can run in demo mode:
set `DEMO_MODE=true` (default: off; `render.yaml` turns it on for `adaptif-api`). In demo mode:

- failed sign-ins on the six demo accounts are not counted, so nobody can lock them;
- deleting, suspending, archiving or resetting the password of a demo account is blocked;
- changing or archiving the six system roles is blocked;
- saving system settings and sending notifications are blocked.

Blocked actions return HTTP 403 with the error code `DEMO_DISABLED` (shown as "Disabled in the
demo"). Everything else, including creating and editing programs, courses, questions, exams and
users, works as usual. The app shows a small dismissible note when the API reports demo mode.

## Deploying to Render

The database runs on [Neon](https://neon.tech) (free, no time limit); the API and the app run on
Render. [`render.yaml`](render.yaml) in the repository root defines both services: the API
(`adaptif-api`, Docker) and the app (`adaptif-web`, static site). The app talks to the API
**directly** (the API origin is set at build time with `--define API_ORIGIN`, and the API allows
it through `CORS_ORIGIN`); the `/api/*` rewrite is only kept as a fallback.

1. Create a project on Neon (region: Frankfurt) and copy the **direct** connection string
   (Connect → "Connection pooling" off; `postgresql://...?sslmode=require`).
2. Render dashboard → **New → Blueprint** → choose this repository and branch. When asked for
   `DATABASE_URL`, paste the Neon connection string → **Apply**. Render generates `JWT_SECRET`;
   migrations run automatically every time the API starts.
3. If the API did not get the address `https://adaptif-api.onrender.com` (the name was taken),
   update `API_ORIGIN` (in the build command), the rewrite target and `CORS_ORIGIN` in
   `render.yaml` with the real addresses and push.
4. Load the demo data **once** (this deletes existing data):

   ```bash
   cd backend
   DATABASE_URL="<Neon connection string>" npx prisma db seed
   ```

   (PowerShell: `$env:DATABASE_URL="<Neon connection string>"; npx prisma db seed`)

   For the English demo, add `SEED_LANG=en`:

   ```bash
   cd backend
   DATABASE_URL="<Neon connection string>" npx prisma migrate deploy
   DATABASE_URL="<Neon connection string>" SEED_LANG=en npx prisma db seed
   ```

   (PowerShell: `$env:DATABASE_URL="<Neon connection string>"; $env:SEED_LANG="en"; npx prisma db seed`)

On the free plan the API sleeps when idle (the first request takes about a minute); the Neon
database also sleeps but wakes up within seconds.

Backend details: [`backend/README.md`](backend/README.md) · Migration history and architecture
decisions: [`docs/BackendRoadmap.md`](docs/BackendRoadmap.md) (in Turkish, like the other files
in `docs/`).

---

# 👨‍💻 Development Principles

- Clean code
- Single responsibility principle
- Reusable components
- Lazy loading
- Responsive first
- Modular architecture
- Pagination
- Search
- Filtering
- Input validation
- Character limits

---

# 📌 Core Workflow

```text
Program Manager
        │
        ▼
Program & Course Management
        │
        ▼
Instructor
        │
        ▼
Question Draft
        │
        ▼
Assessment Specialist Review
        │
        ▼
Approved Question Bank
        │
        ▼
Exam Blueprint
        │
        ▼
Automatic Question Selection
        │
        ▼
Published Exam
        │
        ▼
Student
        │
        ▼
Automatic / Manual Grading
        │
        ▼
Analytics
```

# 📄 License

This project was built for education and development purposes.
