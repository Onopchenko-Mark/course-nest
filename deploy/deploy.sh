#!/usr/bin/env bash
# Runs on the server as the deploy user: deploys the CourseNest images tagged IMAGE_TAG (a commit
# SHA from the Release workflow, or "latest"). The workflow copies this script, backup.sh and
# compose.prod.yaml to /srv/lms, logs the server in to GHCR for the private images and runs it
# over SSH. By hand (log in to ghcr.io first, see docs/DEPLOY.md), for example for a rollback:
#
#   bash /srv/lms/deploy/deploy.sh <commit-sha>
#
# Checks that the shared proxy is there, installs the nightly jobs, pulls, records the tag in
# .env.prod (so a later manual `docker compose ... up -d` runs the same version), recreates what
# changed, fails unless every service ends up healthy, then installs the code runner's languages.
set -euo pipefail

tag=${1:?usage: deploy.sh IMAGE_TAG}
[[ $tag =~ ^[A-Za-z0-9_.-]+$ ]] || { echo "Invalid image tag: $tag" >&2; exit 1; }
cd "$(dirname "$0")/.."

[[ -f .env.prod ]] || { echo "$PWD/.env.prod is missing; see 'One-time setup' in docs/DEPLOY.md" >&2; exit 1; }
# The reverse proxy belongs to the server, not to CourseNest: it creates this network
if ! docker network inspect proxy >/dev/null 2>&1; then
  echo "The Docker network 'proxy' does not exist, so the shared reverse proxy is not set up." >&2
  echo "Set up the server with the portfolio-server repository first (see its README)." >&2
  exit 1
fi
compose() { docker compose -f compose.prod.yaml --env-file .env.prod "$@"; }

# Nightly jobs in the deploy user's crontab (server time, UTC on Lightsail): the backup at 03:30
# and the demo reset at 04:00. Only lines with these markers are CourseNest's; other apps' lines
# are left as they are. An unreadable crontab must not be mistaken for an empty one and overwritten
if ! current=$(crontab -l 2>/dev/null); then
  grep -q '^no crontab for' <<<"$(crontab -l 2>&1)" || { echo "Could not read the crontab" >&2; exit 1; }
  current=
fi
others=$(grep -vF -e '# lms-backup' -e '# lms-demo-reset' <<<"$current" || true)
wanted="${others:+$others$'\n'}30 3 * * * bash $PWD/deploy/backup.sh 2>&1 | logger -t lms-backup # lms-backup
0 4 * * * cd $PWD && docker compose -f compose.prod.yaml --env-file .env.prod exec -T backend npm run --silent demo:reset 2>&1 | logger -t lms-demo-reset # lms-demo-reset"
[[ $current == "$wanted" ]] || crontab - <<<"$wanted"

# An empty or missing PISTON_URL turns the code runner off, and then Piston does not run at all
runner=true scale=()
grep -q '^PISTON_URL=.' .env.prod || { runner=false; scale=(--scale piston=0); }
status() { compose ps -a --format 'table {{.Service}}\t{{.Image}}\t{{.Status}}'; }
# The tag is recorded only once its images are here: a failed pull leaves .env.prod naming the
# version that is still running
IMAGE_TAG=$tag compose pull --quiet
if grep -q '^IMAGE_TAG=' .env.prod; then
  sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$tag/" .env.prod
else
  echo "IMAGE_TAG=$tag" >>.env.prod
fi
if ! compose up -d --remove-orphans --wait --wait-timeout 300 "${scale[@]}"; then
  status
  compose logs --no-color --tail 50
  exit 1
fi
status

# Piston has no healthcheck: wait for its API, then install the languages it lacks (a no-op
# when all are there; the first install downloads them and takes a few minutes)
if $runner; then
  piston=http://lms-piston:2000
  for _ in {1..30}; do
    compose exec -T backend wget -q --spider "$piston/api/v2/runtimes" 2>/dev/null && break
    sleep 2
  done
  compose exec -T -e PISTON_URL=$piston backend npm run --silent runner:install
fi

# Images that no container uses: older CourseNest versions (they stay on GHCR for rollbacks).
# Images built before the repository was renamed from LMS carry the old source label.
for repo in course-nest LMS; do
  docker image prune -af --filter "label=org.opencontainers.image.source=https://github.com/Onopchenko-Mark/$repo" >/dev/null
done
echo "Deployed $tag"
