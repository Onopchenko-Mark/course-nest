# Developing CourseNest

Local setup beyond the Docker quick start, the optional services, tests, continuous integration and repository rules. To get the app running first, see [Run locally](../README.md#run-locally); for production, see [DEPLOY.md](DEPLOY.md).

- [Without Docker](#without-docker)
- [Google sign-in](#google-sign-in)
- [Code runner](#code-runner)
- [Demo data](#demo-data)
- [Upgrading an existing database](#upgrading-an-existing-database)
- [Tests](#tests)
- [Smoke tests](#smoke-tests)
- [Continuous integration](#continuous-integration)
- [Branch protection](#branch-protection)

## Without Docker

Requires Node.js 24+ (`.nvmrc`; CI and the Docker images use it) and a MongoDB instance (for example `docker compose up -d mongo`).

```sh
cp server/.env.example server/.env   # set SESSION_SECRET
cp client/.env.example client/.env
(cd server && npm install && npm run dev)   # terminal 1: API on :8080
(cd client && npm install && npm run dev)   # terminal 2: UI on :3000
```

The server exits with a clear message if a required variable is missing.

## Google sign-in

Optional. "Continue with Google" appears only when the server has `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Create a "Web application" OAuth client in Google Cloud Console, add `http://localhost:8080/api/auth/google/callback` as an authorized redirect URI, and set:

| Variable | Meaning |
| --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The OAuth client's credentials |
| `SERVER_PUBLIC_URL` | Public URL of the API for the callback (default `http://localhost:<SERVER_PORT>`) |

Put them in `server/.env`, or export `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` before `docker compose up` (the compose file passes those two through). The production settings are step 7 of the [one-time setup](DEPLOY.md#one-time-setup).

A verified Google email that matches an existing account signs in to that account. Signup does not verify emails, so linking removes the account's password and signs it out everywhere else: whoever registered the address can no longer sign in, and the owner can set a new password in their profile. New users get a username from their email, which they can change in their profile, and can set a password there later. An account linked to Google keeps its Google email: the profile cannot change it.

## Code runner

Optional. Exercise runs go through the API to a self-hosted Piston (`PISTON_URL`). Without it, "Run" answers "Code runner is not configured" (no `PISTON_URL`) or "Code runner unavailable" (Piston not reachable). Piston's sandbox needs x86-64 Linux with privileged containers: on Apple-silicon Macs it starts under emulation but cannot execute code, so CI (the `runner` job) is where runs are verified.

```sh
docker compose --profile runner up --build             # adds the piston service (API on localhost:2000)
docker compose exec backend npm run runner:install     # once: installs Node 20, Python 3.12 and Java 15 into a volume
```

Without Docker for the API, start only Piston with `docker compose --profile runner up -d piston`, set `PISTON_URL=http://localhost:2000` in `server/.env` and run `cd server && npm run runner:install`.

Who may run code and how often is under Coding exercises in [FEATURES.md](FEATURES.md#features); the production limits and risks are in [Memory](DEPLOY.md#memory) and [Security notes](DEPLOY.md#security-notes).

## Demo data

The demo accounts and course are described in [The demo](FEATURES.md#the-demo). `npm run demo:seed` (in `server/`, on the database for `NODE_ENV`) creates the demo when there are no demo users. `npm run demo:reset` deletes everything the demo users touched (the courses they teach with all their content, their submissions, quiz attempts, memberships in other courses, sessions and profile pictures, then the users) and seeds again. Demo data is found by the users' `demo` flag: the courses demo users teach are deleted with everything in them (including other users' work there); outside those courses only the demo users' own records are removed. With the Docker dev stack:

```sh
NEXT_PUBLIC_DEMO=true docker compose up -d --build   # the landing and login pages show "Try the demo"
docker compose exec backend npm run demo:seed        # or demo:reset to start over
```

## Upgrading an existing database

Assignment due dates used to be stored as `YYYY-MM-DD` strings. Convert them to dates once (it is safe to run again):

```sh
cd server && npm run migrate:due-dates               # without Docker
docker compose exec backend npm run migrate:due-dates # with Docker
```

Each course has one shared document that records its course, and private notes no longer exist. This backfills older course documents and **permanently deletes every stored private note**. Run it once (it is safe to run again):

```sh
cd server && npm run migrate:documents               # without Docker
docker compose exec backend npm run migrate:documents # with Docker
```

Usernames are unique, enforced by a database index that cannot be built while two accounts share a name. This renames every duplicate but the oldest account (`name` becomes `name1`, `name2`, ...) and builds the index. Run it once (it is safe to run again):

```sh
cd server && npm run migrate:usernames               # without Docker
docker compose exec backend npm run migrate:usernames # with Docker
```

Titles are now unique in the database: course titles per instructor, and module, assignment and exercise titles per course. Rename existing duplicates (the oldest keeps its title, the others get a ` (2)`, ` (3)` ... suffix) and build the indexes once (it is safe to run again):

```sh
cd server && npm run migrate:titles               # without Docker
docker compose exec backend npm run migrate:titles # with Docker
```

## Tests

```sh
cd server && npm test                # Mocha; needs MongoDB and server/.env (the MONGO_URI_TEST database is dropped)
cd server && npm run test:security   # access-control and hardening regression suite
cd server && npm run test:runner     # real runs; needs a Piston at PISTON_URL with the runtimes installed
cd client && npm run lint && npm run typecheck && npm test
```

The server suites start the app in-process and talk to a real MongoDB; the client tests (Jest, jsdom and Testing Library) need no backend.

## Smoke tests

`e2e/` holds read-only Playwright smoke tests for a running deployment: the API health check, the landing page, and signing in to the demo student (dashboard, course) and instructor (gradebook). They never change data, so they are safe against production; the demo tests are skipped when `/login` has no demo buttons (`NEXT_PUBLIC_DEMO=false`). Against a local stack built with `NEXT_PUBLIC_DEMO=true` and seeded with `npm run demo:seed`:

```sh
cd e2e && npm ci && npx playwright install chromium
npx playwright test                       # BASE_URL and API_URL default to http://localhost:3000 and :8080
BASE_URL=https://coursenest.dev API_URL=https://api.coursenest.dev npx playwright test
```

`.github/workflows/smoke.yml` runs them against production after every deploy and on a 30-minute schedule that GitHub runs best-effort; see [Uptime check](DEPLOY.md#uptime-check).

## Continuous integration

CI (`.github/workflows/ci.yml`) runs on every pull request, and again on every push to `main` as the first step of a release (see [How a release works](DEPLOY.md#how-a-release-works)). It has four jobs:

- **server** starts MongoDB as a service container, runs `npm audit --omit=dev --audit-level=high`, then `npm test` and `npm run test:security`.
- **client** runs the same `npm audit` check, `npm run lint` (warnings fail it), `npm run typecheck`, `npm test` and the production build.
- **docker** builds the Docker images.
- **runner** starts a Piston container with the production limits, installs the runtimes and runs `npm run test:runner`.

A new high advisory in a production dependency blocks releases until it is fixed. Every action is pinned to a commit SHA. Dependabot (`.github/dependabot.yml`) proposes npm, Docker base image and action updates weekly.

## Branch protection

`main` is the only long-lived branch and is protected: changes reach it only through a pull request from a short-lived branch whose CI checks (`server`, `client`, `docker`, `runner`) passed, for administrators too, and it cannot be force-pushed or deleted. Merging deploys to production (see [How a release works](DEPLOY.md#how-a-release-works)).
