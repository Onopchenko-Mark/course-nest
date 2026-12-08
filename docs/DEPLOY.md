# Deploying CourseNest

How CourseNest runs in production at https://coursenest.dev (API at https://api.coursenest.dev), and how to set up the same on your own server. For running it on your machine, see [Run locally](../README.md#run-locally).

- [The production stack](#the-production-stack)
- [How a release works](#how-a-release-works)
- [Uptime check](#uptime-check)
- [One-time setup](#one-time-setup)
- [Deploying and rolling back](#deploying-and-rolling-back)
- [Backups](#backups)
- [Storage](#storage)
- [Demo accounts](#demo-accounts)
- [Memory](#memory)
- [Security notes](#security-notes)

## The production stack

CourseNest runs on one 2 GB Lightsail server shared with another app. The server itself (Docker, the `deploy` user, SSH hardening and a shared reverse proxy) is set up by the portfolio-server repository, not by this one: [nginx-proxy](https://github.com/nginx-proxy/nginx-proxy) on ports 80 and 443 routes each request by host name, and [acme-companion](https://github.com/nginx-proxy/acme-companion) obtains and renews Let's Encrypt certificates. The proxy creates the Docker network `proxy`; CourseNest is one app that joins it. Nothing is built on the server: GitHub Actions builds the images and the server pulls them.

portfolio-server is a private companion repository, so its scripts are not public. Run once on a fresh Ubuntu 24.04 server (and once per app), it:

- installs updates, daily unattended security upgrades, and Docker Engine with the compose plugin from Docker's apt repository, with container logs rotated (3 files of 10 MB);
- adds a 2 GB swapfile when the server has none;
- creates the `deploy` user (no password, in the `docker` group) and turns off SSH password and root logins;
- starts nginx-proxy and acme-companion from `/srv/proxy`, which creates the `proxy` network;
- gives each app a folder (`/srv/lms`, with `backups/` inside) and its own restricted deploy key in `deploy`'s `authorized_keys`, labelled with the app's name so it can be revoked alone.

`compose.prod.yaml` runs `ghcr.io/onopchenko-mark/lms-backend` and `lms-frontend` at version `IMAGE_TAG`, plus Piston for the code runner; profile pictures live in the `profiles` volume and the database on MongoDB Atlas. Only the two app containers join the `proxy` network, and no container publishes a port. Every setting comes from `/srv/lms/.env.prod`; `.env.prod.example` explains each one. `NEXT_PUBLIC_*` values are compiled into the frontend bundle, so they are build arguments and a frontend image works only for the API host it was built with.

## How a release works

`.github/workflows/release.yml` runs on every push to `main`, which is a merged pull request (those that change only `*.md` files are skipped), when a `v*` tag is pushed, or when started from Actions > Release > Run workflow:

1. It checks the frontend build variables, then runs the whole CI workflow on the commit; nothing is published unless both pass.
2. It builds both images for `linux/amd64` and pushes them to GHCR tagged with the commit SHA and `latest`. The packages are private: they keep their own visibility, whatever the repository's.
3. Unless "deploy" was unticked, it connects to the server over SSH as `deploy` (the host key is pinned), copies `compose.prod.yaml`, `deploy/deploy.sh` and `deploy/backup.sh` from the same commit to `/srv/lms`, logs the server in to `ghcr.io` with the run's own `GITHUB_TOKEN` (sent on stdin; it expires when the job ends), runs `deploy/deploy.sh <sha>`, and logs the server out again, also when the deploy failed. No registry token stays on the server.
4. It runs the [smoke tests](DEVELOPMENT.md#smoke-tests) against production; a failure marks the release failed but does not roll back.

Only one release runs at a time, in the order they were started, so an older commit is never deployed over a newer one. A running release is never cancelled; when several are waiting, only the newest runs and the others are cancelled. `deploy/deploy.sh`:

- stops with a clear message if `.env.prod` or the `proxy` network is missing;
- makes sure the `deploy` user's crontab holds the nightly backup (03:30, `# lms-backup`) and demo reset (04:00, `# lms-demo-reset`), touching only those two lines (server time, UTC on Lightsail);
- pulls, writes the SHA into `IMAGE_TAG` in `.env.prod`, runs `docker compose up -d --wait`, and fails unless every service is healthy, printing the status and the last log lines;
- installs the Piston languages that are missing (`npm run runner:install` in the backend container; a no-op once they are installed, a few minutes the first time);
- removes CourseNest images no container uses (found by their `org.opencontainers.image.source` label; other apps' images are left alone).

## Uptime check

`.github/workflows/smoke.yml` runs the [smoke tests](DEVELOPMENT.md#smoke-tests) against production after every deploy (a failure marks the release red) and on a 30-minute schedule, except during the nightly backup and demo reset. GitHub runs schedules best-effort, so scheduled runs can be late or hours apart. The scheduled run is the uptime check: GitHub emails a failed run to whoever last changed the schedule, and it pauses scheduled workflows after 60 days without activity in the repository (re-enable it under Actions > Smoke). On failure the run keeps the HTML report and traces as the `smoke-report` artifact.

## One-time setup

1. **Database.** In MongoDB Atlas, create a free M0 cluster in the region closest to the server. Under Database Access add a user with read and write access; under Network Access allow the server's static IP. Copy the `mongodb+srv://` connection string (Connect > Drivers) and add the database name: `...mongodb.net/lms?retryWrites=true&w=majority`. M0 has no Atlas backups, which is why `deploy/backup.sh` exists.
2. **Server and DNS.** Set up the server with the portfolio-server repository. Create A records for `coursenest.dev` and `api.coursenest.dev` pointing at the static IP, DNS only (not proxied through a CDN), so Let's Encrypt and WebSockets reach nginx-proxy directly.
3. **Deploy key.** On your machine, create the key pair GitHub Actions will log in with, and register the app (the `portfolio` SSH alias is the one from the portfolio-server README):
   ```sh
   ssh-keygen -t ed25519 -N '' -C lms-deploy -f lms-deploy
   ssh portfolio "sudo bash portfolio-server/add-app.sh lms '$(cat lms-deploy.pub)'"
   ```
   It creates `/srv/lms` and `/srv/lms/backups`, lets the key log in as `deploy` (without forwarding or a terminal), and prints the four secrets for step 5. It is safe to run again.
4. **Server settings.** From the repository on your machine, copy the template to the server with mode 600 and give it a fresh session secret, then fill in `APP_HOST=coursenest.dev`, `API_HOST=api.coursenest.dev`, `MONGO_URI_PROD` and the optional settings:
   ```sh
   ssh portfolio "sudo -u deploy sh -c 'umask 077 && cat >/srv/lms/.env.prod'" < .env.prod.example
   ssh portfolio "sudo -u deploy sed -i \"s/^SESSION_SECRET=\$/SESSION_SECRET=\$(openssl rand -hex 32)/\" /srv/lms/.env.prod"
   ssh -t portfolio sudo -u deploy nano /srv/lms/.env.prod
   ```
   Leave the values unquoted (`backup.sh` reads `MONGO_URI_PROD` literally).
5. **GitHub.** In the repository settings:
   - Under Secrets and variables > Actions > Variables, add `NEXT_PUBLIC_SERVER_URL` and `NEXT_PUBLIC_SOCKET_URL`, both `https://api.coursenest.dev` (no trailing slash), and `NEXT_PUBLIC_DEMO`, `true` to show the demo buttons on the landing and login pages (see [The demo](FEATURES.md#the-demo)) or `false` to hide them. The release stops within seconds if one of the three is missing or malformed. Optionally add `NEXT_PUBLIC_SITE_URL` (`https://coursenest.dev`), the site's URL in link previews, robots.txt and the sitemap (checked the same way when set); without it the API's URL without `api.` is used.
   - Under Environments, create `production`, limited to the branch `main` and the tags `v*` (so a workflow on any other branch cannot read its secrets), with the secrets `DEPLOY_HOST` (the static IP), `DEPLOY_USER` (`deploy`), `DEPLOY_SSH_KEY` (the whole private key file `lms-deploy`) and `DEPLOY_KNOWN_HOSTS` (the line `add-app.sh` printed). Then delete the private key from your machine; a new pair can always be added with `add-app.sh`.
6. **First release.** Run Actions > Release on `main` with "deploy" ticked, or merge a pull request. Certificates are issued within a minute or two of the containers starting. Then create the demo accounts right away (see [Demo accounts](#demo-accounts)).
7. **Google sign-in (optional).** In the OAuth client, add the redirect URI `https://api.coursenest.dev/api/auth/google/callback`; on the consent screen, set the home page `https://coursenest.dev`, the privacy policy `https://coursenest.dev/privacy` and the authorized domain `coursenest.dev`. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env.prod`, then deploy again. [Google sign-in](DEVELOPMENT.md#google-sign-in) describes how accounts are linked.

## Deploying and rolling back

Merging into `main` deploys it; nothing else is needed. To deploy again without a new commit, run Actions > Release on `main` with "deploy" ticked, or push a tag (`git tag v1.2.0 && git push origin v1.2.0`). A failed deploy leaves the failing version in place. To go back, open an earlier Release run and re-run its `deploy` job (GitHub allows re-runs for 30 days), which deploys that commit's images with its compose file and scripts (the next push to `main` deploys the newest commit again). By hand on the server, as `deploy` (`sudo -iu deploy`): `docker login ghcr.io -u <github-user>` with a personal access token that has only `read:packages`, then `bash /srv/lms/deploy/deploy.sh <sha>` and `docker logout ghcr.io`.

`IMAGE_TAG` in `.env.prod` always names the deployed version, so `docker compose -f compose.prod.yaml --env-file .env.prod <command>` in `/srv/lms` works by hand too (for example `logs backend` or `ps`).

## Backups

Every night at 03:30, `deploy/backup.sh` dumps the Atlas database with `mongodump` from a pinned `mongo` image (nothing is installed on the server) into `/srv/lms/backups/lms-<UTC time>.archive.gz` and keeps the newest 7. `journalctl -t lms-backup` shows its output, and `bash /srv/lms/deploy/backup.sh` runs it by hand. To restore one, as `deploy` in `/srv/lms` (`--drop` replaces each collection in the backup):

```sh
docker run --rm -i --env-file <(grep '^MONGO_URI_PROD=' .env.prod) \
  mongo:8.0.38@sha256:479e85ced54ffb8a40dade1dcde2da2a9ae858515b9415e9cc54bfb8f0575d01 \
  sh -c 'exec mongorestore --uri="$MONGO_URI_PROD" --gzip --archive --drop' < backups/lms-<time>.archive.gz
```

The backups cover the database (with uploaded files, which are in GridFS) but not profile pictures, and they sit on the server's disk: copy them off now and then, or turn on Lightsail's automatic snapshots.

## Storage

Atlas M0 stops all writes at 512 MB. `STORAGE_SOFT_LIMIT_MB` (400 by default in `compose.prod.yaml`) keeps room for sessions and grading: once the database's data and index size (checked at most once a minute) reaches it, uploads, new courses, new modules, new exercises and document edits that grow a document are refused with 507 "Storage is almost full. Try again later.", while sign-in, reads, deletes and grading without files keep working. `docker compose logs backend` then shows "Database storage over STORAGE_SOFT_LIMIT_MB". Empty turns the guard off.

## Demo accounts

The demo accounts (see [The demo](FEATURES.md#the-demo)) are reset every night at 04:00 by `npm run demo:reset` in the backend container (`journalctl -t lms-demo-reset` shows its output). Create them straight after the first deploy rather than waiting for that run, because sign-up does not verify email addresses and anyone who registers a demo address first makes every seed fail. To create or reset them now, as `deploy` in `/srv/lms`: `docker compose -f compose.prod.yaml --env-file .env.prod exec backend npm run demo:reset`.

## Memory

The server has 2 GB of memory (plus 2 GB swap) shared with another app, so every container is capped: backend 384 MB, frontend 256 MB and Piston 700 MB. Piston runs at most 2 jobs at once (more wait in its queue), each with 256 MB, a time limit and 64 KB of output per stream, and each user may start 10 runs a minute and 200 a day; the backend sends at most 4 runs to Piston at once (one per user, two per address), and more are refused at once with "Code runner is busy". `docker stats --no-stream` shows the actual use. To turn the code runner off, set `PISTON_URL=` (empty) in `.env.prod` and run `docker compose -f compose.prod.yaml --env-file .env.prod up -d --scale piston=0` in `/srv/lms`: "Run" then answers "Code runner is not configured" and Piston's memory is free. Later deploys keep it off until `PISTON_URL=http://lms-piston:2000` is restored.

## Security notes

Exercise runs execute code from any account that passes the rules for coding exercises in [FEATURES.md](FEATURES.md#features), so the runner is the most exposed part of the stack. Piston sandboxes each run with isolate (namespaces, cgroups, time, memory and output limits, no network), but the pinned image is unmaintained (Node 15 on Debian 10, and Piston's code has not changed since early 2025) and the container runs privileged, so the host kernel is the real boundary: a kernel exploit from inside a run would reach the host. What limits the exposure:

- only established accounts run code, with per-user limits and a few runs at a time (see [Memory](#memory)), and runs have no network (keep `PISTON_DISABLE_NETWORKING` at its default);
- Piston publishes no port and is not on the `proxy` network, so it cannot be reached from the internet, only through the backend;
- the backend sends only the program text and returns students only a verdict.

Recommended on the host: automatic kernel and OS security updates (the kernel matters most), `kernel.io_uring_disabled=2` if nothing else on the server needs io_uring, and nothing sensitive on the same machine that the app does not need. To remove the risk entirely, turn the runner off (see [Memory](#memory)); the longer-term fix is a Piston image rebuilt on a supported base with a current isolate and its seccomp filter.
