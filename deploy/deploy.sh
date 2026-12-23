#!/usr/bin/env bash
# Runs on the server: deploy.sh <tag> [registry-user]   (registry token on stdin)
# Starts releases/<tag>/compose.yaml, waits for health checks, and goes back to
# the previous release if they fail.
set -euo pipefail

root=/opt/tryphysika
tag=${1:?usage: deploy.sh <tag> [registry-user]}
[[ $tag =~ ^[A-Za-z0-9._-]+$ ]] || { echo "Bad tag" >&2; exit 2; }
cd "$root"
exec 9>.lock
flock 9

compose() {
  local release=$1; shift
  TAG=$release docker compose --env-file "$root/.env" \
    -f "$root/releases/$release/compose.yaml" "$@"
}

if [[ -n ${2:-} ]]; then
  # The token is short-lived; keep it out of ~/.docker.
  DOCKER_CONFIG=$(mktemp -d)
  export DOCKER_CONFIG
  trap 'rm -rf "$DOCKER_CONFIG"' EXIT
  docker login ghcr.io -u "$2" --password-stdin >/dev/null
fi

compose "$tag" pull --quiet --policy missing
previous=$(cat current 2>/dev/null || true)

if ! compose "$tag" up -d --remove-orphans --wait --wait-timeout 90; then
  echo "Release $tag is unhealthy:" >&2
  compose "$tag" logs --tail 50 >&2 || true
  if [[ -n $previous && $previous != "$tag" ]]; then
    echo "Rolling back to $previous" >&2
    compose "$previous" up -d --remove-orphans --wait --wait-timeout 90
  fi
  exit 1
fi

if [[ $previous != "$tag" ]]; then
  echo "$tag" > current
  [[ -z $previous ]] || echo "$previous" > previous
fi

# Keep only the current and previous releases.
keep="$(cat current) $(cat previous 2>/dev/null || true)"
docker images --format '{{.Repository}}:{{.Tag}}' |
  { grep -E '/tryphysika-(app|caddy):' || true; } |
  while read -r image; do
    [[ " $keep " == *" ${image##*:} "* ]] || docker rmi "$image" >/dev/null || true
  done
for dir in releases/*/; do
  name=$(basename "$dir")
  [[ " $keep " == *" $name "* ]] || rm -rf "releases/$name"
done
echo "Deployed $tag"
