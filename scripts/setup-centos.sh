#!/usr/bin/env bash
# ElenaHealth bootstrap for CentOS Stream 9 (amd64 / arm64). Run as your normal user (uses sudo).
#   bash scripts/setup-centos.sh
# Idempotent: safe to run again. It never opens an inbound firewall port.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

log() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
rand() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c "${1:-32}"; }

if [ "$(id -u)" -eq 0 ]; then
  echo "Run as your normal user, not root (the script uses sudo where needed)." >&2
  exit 1
fi

log "1/6 Installing Docker Engine + Compose plugin"
if ! command -v docker >/dev/null 2>&1; then
  sudo dnf -y install dnf-plugins-core curl openssl git
  sudo dnf config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo
  sudo dnf -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
else
  echo "Docker already installed: $(docker --version)"
  sudo dnf -y install curl openssl git >/dev/null
fi
sudo systemctl enable --now docker
if ! id -nG "$USER" | grep -qw docker; then
  sudo usermod -aG docker "$USER"
  echo "Added $USER to the docker group (takes effect at next login; this script uses sudo meanwhile)."
fi
DOCKER="docker"
docker info >/dev/null 2>&1 || DOCKER="sudo docker"

log "2/6 Starting the local container registry on 127.0.0.1:5000"
# Bound to loopback only: it is for the CI runner on this host, never exposed to the network.
if ! $DOCKER ps -a --format '{{.Names}}' | grep -qx registry; then
  $DOCKER run -d --restart=always --name registry -p 127.0.0.1:5000:5000 \
    -v registry-data:/var/lib/registry registry:2
else
  $DOCKER start registry >/dev/null 2>&1 || true
fi

log "3/6 Firewall: confirming no inbound HTTP/HTTPS"
if command -v firewall-cmd >/dev/null 2>&1; then
  sudo systemctl enable --now firewalld
  for svc in http https; do
    if sudo firewall-cmd --permanent --query-service="$svc" >/dev/null 2>&1; then
      sudo firewall-cmd --permanent --remove-service="$svc"
    fi
  done
  for port in 80/tcp 443/tcp 5000/tcp; do
    if sudo firewall-cmd --permanent --query-port="$port" >/dev/null 2>&1; then
      sudo firewall-cmd --permanent --remove-port="$port"
    fi
  done
  sudo firewall-cmd --reload
  echo "Allowed services: $(sudo firewall-cmd --list-services)  (cloudflared connects outbound only)"
else
  echo "firewalld not installed; skipping (install it: sudo dnf install -y firewalld)."
fi

log "4/6 Creating .env"
if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
fi
set_var() {   # set_var KEY VALUE  -> only when the key is currently empty
  local key="$1" value="$2"
  if grep -qE "^${key}=\s*$" .env; then
    sed -i "s|^${key}=.*|${key}=${value}|" .env
  fi
}
for k in POSTGRES_PASSWORD RABBITMQ_PASSWORD REDIS_PASSWORD AUTH_DB_PASSWORD FLOW_DB_PASSWORD \
         MED_DB_PASSWORD ASSET_DB_PASSWORD DISCHARGE_DB_PASSWORD FHIR_DB_PASSWORD; do
  set_var "$k" "$(rand 32)"
done
set_var JWT_SECRET "$(rand 64)"
set_var AUDIT_KEY "$(rand 40)"
set_var DEMO_PASSWORD "Demo-$(rand 12)"
set_var APP_DOMAIN "elenahealth.romiandsons.com"   # an APP_DOMAIN you already set is never overwritten
chmod 600 .env
echo ".env ready ($(grep -E '^APP_DOMAIN=' .env)). Secrets were generated; keep this file private."

log "5/6 Checking the Cloudflare tunnel token"
if grep -qE '^CLOUDFLARE_TUNNEL_TOKEN=\s*$' .env; then
  echo "CLOUDFLARE_TUNNEL_TOKEN is empty. Add it to .env before the first deploy (see README, section 'Cloudflare Tunnel')."
else
  echo "Tunnel token present."
fi

log "6/6 Registering the GitHub self-hosted runner (manual, needs a token from GitHub)"
ARCH="x64"; [ "$(uname -m)" = "aarch64" ] && ARCH="arm64"
cat <<EOF

 1. Open  https://github.com/mariusforreal/elenahealth/settings/actions/runners/new
    Choose: Linux, architecture "${ARCH}". GitHub shows a one-time registration token.
 2. Run these on this server (replace <VERSION> with the version GitHub shows,
    and <TOKEN> with the one-time token):

      mkdir -p ~/actions-runner && cd ~/actions-runner
      curl -fsSL -o runner.tar.gz \\
        https://github.com/actions/runner/releases/download/v<VERSION>/actions-runner-linux-${ARCH}-<VERSION>.tar.gz
      tar xzf runner.tar.gz
      ./config.sh --url https://github.com/mariusforreal/elenahealth --token <TOKEN> \\
                  --labels self-hosted,centos --unattended
      sudo ./svc.sh install "$USER"
      sudo ./svc.sh start

 3. The runner user must be in the docker group:   sudo usermod -aG docker "$USER"
    then restart the runner service:               sudo ./svc.sh stop && sudo ./svc.sh start
 4. The workflow deploys into  ${ROOT}   (where this .env lives).
 5. Push to main. The pipeline tests, builds, pushes to localhost:5000 and deploys.

 First manual start (optional, before CI):   docker compose up -d --build
 Seed demo data once it is healthy:          docker compose --profile tools run --rm tools
EOF
