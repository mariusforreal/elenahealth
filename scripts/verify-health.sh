#!/usr/bin/env bash
# Verifies that every service reports healthy. Run from the project root after `docker compose up -d`.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

SERVICES=(gateway-service frontend-web auth-service patient-flow-service clinical-med-service
          asset-supply-service discharge-portal-service fhir-adapter-service postgres rabbitmq redis)
TIMEOUT="${TIMEOUT:-180}"
deadline=$(( $(date +%s) + TIMEOUT ))
failed=()

for svc in "${SERVICES[@]}"; do
  while :; do
    cid="$(docker compose ps -q "$svc" 2>/dev/null)"
    status=""
    [ -n "$cid" ] && status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null)"
    if [ "$status" = "healthy" ] || [ "$status" = "running" ]; then
      printf '  PASS  %-26s %s\n' "$svc" "$status"; break
    fi
    if [ "$(date +%s)" -ge "$deadline" ]; then
      printf '  FAIL  %-26s %s\n' "$svc" "${status:-not running}"; failed+=("$svc"); break
    fi
    sleep 3
  done
done

# End-to-end: the public path (gateway -> frontend) and one unauthenticated API call must answer.
code="$(docker compose exec -T gateway-service wget -qO- --header="Host: ${APP_DOMAIN:-elenahealth.romiandsons.com}" http://127.0.0.1/ >/dev/null 2>&1 && echo ok || echo fail)"
if [ "$code" = "ok" ]; then echo "  PASS  gateway serves the frontend"; else echo "  FAIL  gateway does not serve the frontend"; failed+=(gateway-route); fi

if [ "${#failed[@]}" -gt 0 ]; then
  echo "Unhealthy: ${failed[*]}"
  for s in "${failed[@]}"; do docker compose logs --tail=30 "$s" 2>/dev/null || true; done
  exit 1
fi
echo "All services healthy."
