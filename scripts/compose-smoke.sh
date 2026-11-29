#!/usr/bin/env bash
set -euo pipefail
# CI generates its own secret. Local invocation can use the existing .env.
if [[ ! -f .env && -z "${JWT_SECRET:-}" ]]; then
  if [[ "${CI:-}" != "true" ]]; then
    echo "Set JWT_SECRET in the root .env first." >&2
    exit 1
  fi
  printf 'JWT_SECRET=%s\n' "$(openssl rand -hex 32)" > .env
fi

docker compose config --quiet
docker compose up --build --wait --wait-timeout 180
curl --fail --silent --show-error http://127.0.0.1:8080/health
ids=$(
  for _ in {1..6}; do
    curl --fail --silent --dump-header - --output /dev/null http://127.0.0.1:8080/api
  done | tr -d '\r' | awk 'tolower($1) == "x-rentx-instance:" {print $2}' | sort -u
)
if [[ "$ids" != $'api1\napi2' ]]; then
  printf 'Expected both API instance IDs, got %s\n' "$ids" >&2
  exit 1
fi
docker compose ps --status running --services | grep -qx worker
printf '\nBoth instances were reached through Nginx.\n'
