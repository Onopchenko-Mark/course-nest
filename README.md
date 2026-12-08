# CourseNest

[![Release](https://github.com/Onopchenko-Mark/course-nest/actions/workflows/release.yml/badge.svg)](https://github.com/Onopchenko-Mark/course-nest/actions/workflows/release.yml)
[![Smoke](https://github.com/Onopchenko-Mark/course-nest/actions/workflows/smoke.yml/badge.svg)](https://github.com/Onopchenko-Mark/course-nest/actions/workflows/smoke.yml)

A learning management system for programming courses. Instructors run courses with modules, assignments, quizzes and coding exercises checked against hidden tests; students hand in work and follow their grades and deadlines.

**Live: https://coursenest.dev - press Try the demo and pick Instructor or Student (no sign-up; the demo data resets every night)**

![The demo course's gradebook as its instructor: weighted current and final grades per student, the grade each student sees, and a late flag](docs/media/gradebook.png)

## Features

- **Courses and modules.** Draft, published or archived courses, public or private, organised into reorderable modules of files, assignments, quizzes and exercises.
- **Assignments.** Due dates with a time of day, file and comment submissions, late work flagged, marks with feedback files, released to students per assignment.
- **Quizzes.** Multiple choice with an optional time limit and one auto-marked attempt; answers appear after the due date.
- **Coding exercises** in JavaScript, Python and Java. Students edit starter code in the browser and run it against the instructor's hidden tests on a sandboxed runner.
- **Gradebook.** Weighted totals per student (current grade and final so far), a weight chart and CSV export. Students see only their released marks.
- **Live course document.** One shared document per course that its members edit together in real time, with presence and cursors.
- **TAs.** Added by email; they grade, release marks and manage announcements.
- **Deadline dashboard.** Everything due in the next 14 days across your courses; staff also get a "To grade" list.
- **Accounts.** Email and password or Google sign-in, with profile pictures.
- **Demo.** Shared instructor and student accounts in a seeded course with classmates, submissions and grades.

[docs/FEATURES.md](docs/FEATURES.md) has each feature in detail, every limit and what the demo holds.

| A coding exercise as a student | The shared course document |
| --- | --- |
| <img src="docs/media/exercise.png" alt="The FizzBuzz exercise: file list, code editor and the output panel with Run code" width="420"> | <img src="docs/media/document.png" alt="The course document in the editor with its toolbar and the Active Editors button" width="420"> |

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS 3, Monaco, Quill 2, Chart.js 4 |
| Backend | Node.js 24, Express 5, Socket.IO 4, Mongoose 8, zod 4, helmet 8 |
| Auth | Server-side sessions in MongoDB (express-session), bcrypt, Google OAuth |
| Data | MongoDB (Atlas in production), GridFS for files |
| Code runner | Self-hosted [Piston](https://github.com/engineer-man/piston) |
| Tests | Mocha 12 and Chai, Jest 29 and Testing Library, Playwright |
| Delivery | Docker Compose, GitHub Actions, GHCR, nginx-proxy with Let's Encrypt, AWS Lightsail |

## Architecture

```mermaid
flowchart TB
  browser([Browser])
  google[Google OAuth]
  atlas[("MongoDB Atlas: data, files, sessions")]
  subgraph gh["GitHub"]
    actions["Actions: CI, image builds, deploy, smoke tests"]
    ghcr[("GHCR")]
  end
  subgraph vm["AWS Lightsail VM"]
    proxy["nginx-proxy + Let's Encrypt"]
    next["Next.js"]
    api["Express: REST + Socket.IO"]
    piston["Piston code runner"]
  end
  browser -->|HTTPS, WebSocket| proxy
  proxy -->|coursenest.dev| next
  proxy -->|api.coursenest.dev| api
  api --> atlas
  api -->|program text| piston
  api -.->|sign-in| google
  actions -->|push images| ghcr
  actions -->|deploy over SSH| vm
  actions -.->|smoke tests after deploys and on a schedule| proxy
  ghcr -.->|pull images| vm
```

The browser calls the API directly with a session cookie. Everything goes through REST except the course document, which is edited over Socket.IO. Piston publishes no port and is not on the proxy network, so only the API can reach it.

## Engineering highlights

- **Collaborative editing:** operational transformation on Quill deltas. The server keeps the authoritative copy of each open document with a version number; a change names the version it was made against, is transformed past the changes accepted since, applied, acknowledged and relayed. A client keeps one change in flight and buffers the rest.
- **Document sockets:** authenticated by the same session as REST and admitted per course membership; a member who is removed or leaves loses the document at once. Socket payloads are validated with zod, and a change may carry only the formats the editor registers.
- **Code runner:** each run is sandboxed by Piston (isolate, no network, 256 MB, time limits). Only demo, Google-verified or day-old accounts may run code, at 10 runs a minute and 200 a day each, with at most 4 runs in flight (1 per user, 2 per address). Students get only a verdict, because the output could reveal the hidden tests.
- **Tests:** 630 server tests against a real MongoDB, 57 of them a security regression suite for access control; 559 client tests in 82 suites; 4 tests that run real JavaScript, Python and Java on Piston in CI; and 4 Playwright smoke tests against production.
- **CI:** four jobs on every pull request (server, client, Docker builds, runner), with ESLint at zero warnings, `tsc` and the production build. `main` accepts only pull requests whose four jobs passed, administrators included.
- **Supply chain:** a high or critical `npm audit` advisory in a production dependency fails CI. Every GitHub Action is pinned to a commit SHA, the Docker base images and Piston to a digest. Dependabot opens grouped updates weekly, and GitHub's CodeQL default setup scans the code.
- **Release:** a merge to `main` reruns CI, builds both images, pushes them to GHCR and deploys over SSH with a pinned host key. The server pulls with the run's own short-lived token, so no registry credential stays on it, and the job fails unless every service comes up healthy.
- **Operations:** Playwright smoke tests sign in to the demo after every deploy and, as the uptime check, on a 30-minute schedule that GitHub runs best-effort. A nightly job backs up the database and keeps the newest 7 archives; a storage guard refuses growth before the free database tier's hard cap.
- **Browser security:** helmet on the API (`default-src 'none'`, `frame-ancestors 'none'`), a Content-Security-Policy on the frontend with no third-party script origin (Monaco is served by the app, not a CDN), and uploaded files served by their name's type, never the uploader's claim, with HTML and SVG download-only.
- **Sessions and CSRF:** HttpOnly, SameSite=Lax cookies (Secure in production) with a new session id on every sign-in; state-changing requests from another Origin are refused. A password change signs out every other session and drops its sockets.
- **Google sign-in:** `state` and `nonce` are checked against the session, the ID token's signature and audience are verified, and only verified emails are accepted.
- **Rate limits and quotas:** 600 API requests a minute per address, tighter limits on sign-in, sign-up, uploads and submissions, and per-user storage quotas.

## Run locally

You need Docker. No accounts or `.env` files are needed.

```sh
git clone https://github.com/Onopchenko-Mark/course-nest.git
cd course-nest
docker compose up --build
```

Open http://localhost:3000 and sign up. The API runs on http://localhost:8080 and MongoDB on localhost:27017 (data is kept in the `mongo-data` volume).

- **Demo accounts:** build with `NEXT_PUBLIC_DEMO=true docker compose up -d --build`, then `docker compose exec backend npm run demo:seed`.
- **Without Docker, Google sign-in, the code runner, database migrations:** see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). Google sign-in and the code runner are optional and off by default; the runner needs x86-64 Linux.

## Tests

```sh
cd server && npm test                # Mocha; needs MongoDB and server/.env (the MONGO_URI_TEST database is dropped)
cd server && npm run test:security   # access-control and hardening regression suite
cd client && npm run lint && npm run typecheck && npm test
```

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#tests) has the setup, the runner and smoke tests, and what CI runs.

## Deployment

Production is `compose.prod.yaml` on one AWS Lightsail VM behind nginx-proxy, with the database on MongoDB Atlas. Every merge to `main` that changes more than Markdown is built, published and deployed by `.github/workflows/release.yml`. [docs/DEPLOY.md](docs/DEPLOY.md) is the runbook: the release pipeline, one-time setup, rollback, backups and restore, storage and memory limits, and the security notes for the code runner.

## Origin and my role

CourseNest started in January 2025 as LMS, a five-person team project for CSCC01 (Software Engineering) at the University of Toronto Scarborough. Between January and April 2025:

- **Mark Onopchenko (me):** the Next.js frontend setup, shared components and the first frontend tests, the course creation and editing pages, modules and file management, the code editor and the first coding exercises.
- **Alex Yang:** the landing, login and sign-up pages, publishing, deleting and member lists for courses, the announcement and assignment pages, and the first Docker images and GitHub Actions. Their assignment and announcement components are still in use.
- **Vincent Trung:** the first Express and MongoDB server with sessions, the course endpoints, profile pictures, the first real-time course document with live cursors and an active-editors list, and the student module and announcement pages, which are still in use.
- **apilina:** the backend for announcements, modules and module files, assignments, submissions and grades.
- **Manfred:** the first sign-up and login backend, persistent sessions, unit tests for the auth and course routes, and the Selenium integration tests.

Since 29 November 2026 every commit is mine: access control and the security regression suite, quizzes, the gradebook, TAs, deadlines, Google sign-in, the demo, the rewritten document sync, the Piston runner, the test suites, CI/CD and the production deployment. `git blame` dates about three quarters of the lines on `main` to that work. The 2026 rebuild was done with AI coding agents under my direction, with every change reviewed, tested and gated by CI.

## License

This is a course project; the code is not for commercial use.
