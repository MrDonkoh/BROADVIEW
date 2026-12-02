#!/usr/bin/env bash
# GRIMS — one-time server setup for Ubuntu 22.04 / 24.04 (Contabo VPS)
# Usage (on the server, from the grims folder):
#   bash scripts/server-setup.sh your-domain.example
# Installs Node.js 22, ClamAV, Caddy (automatic https), PM2; builds GRIMS and starts it.
set -euo pipefail

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then echo "Usage: bash scripts/server-setup.sh <domain>   (e.g. grims.example.com or 1-2-3-4.sslip.io)"; exit 1; fi
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
FILES_DIR="$HOME/grims-files"          # documents vault + daily backups live here
echo "==> GRIMS folder: $APP_DIR   files: $FILES_DIR   address: https://$DOMAIN"

echo "==> System updates and basic tools"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get upgrade -y
sudo apt-get install -y curl ca-certificates gnupg ufw build-essential unattended-upgrades

echo "==> Firewall: allow SSH, http, https only"
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable

echo "==> Automatic security updates"
sudo dpkg-reconfigure -f noninteractive unattended-upgrades || true

echo "==> Node.js 22"
if ! command -v node >/dev/null || ! node -v | grep -q '^v22'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
node -v

echo "==> ClamAV (virus scanning for uploads)"
sudo apt-get install -y clamav clamav-daemon
sudo systemctl stop clamav-freshclam || true
sudo freshclam || true
sudo systemctl enable --now clamav-freshclam clamav-daemon || true

echo "==> Caddy (web server with automatic https)"
if ! command -v caddy >/dev/null; then
  sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
  sudo apt-get update -y && sudo apt-get install -y caddy
fi
sudo tee /etc/caddy/Caddyfile >/dev/null <<CADDY
$DOMAIN {
  encode gzip
  request_body {
    max_size 80MB
  }
  reverse_proxy 127.0.0.1:3000
}
CADDY
sudo systemctl reload caddy || sudo systemctl restart caddy

echo "==> GRIMS settings"
mkdir -p "$FILES_DIR"
cd "$APP_DIR"
touch .env.local
set_env() { grep -q "^$1=" .env.local && sed -i "s#^$1=.*#$1=$2#" .env.local || echo "$1=$2" >> .env.local; }
set_env GRIMS_PUBLIC_BASE_URL "https://$DOMAIN"
set_env GRIMS_DRIVE_DIR "$FILES_DIR"
set_env GRIMS_CLAMAV_ENABLED true
set_env GRIMS_CLAMAV_SOCKET /var/run/clamav/clamd.ctl
grep -q '^GRIMS_SESSION_SECRET=' .env.local || echo "GRIMS_SESSION_SECRET=$(openssl rand -base64 48 | tr -d '\n')" >> .env.local
chmod 600 .env.local

echo "==> Install and build GRIMS (takes a few minutes)"
npm ci || npm install
npm run build

echo "==> Keep GRIMS running (PM2: restarts on crash and after reboot)"
sudo npm install -g pm2
pm2 delete grims >/dev/null 2>&1 || true
NODE_ENV=production pm2 start npm --name grims -- start -- -p 3000 -H 127.0.0.1
pm2 save
sudo env PATH="$PATH" pm2 startup systemd -u "$USER" --hp "$HOME" | tail -n 1 | bash || true

echo ""
echo "==> Done. Open https://$DOMAIN in a browser."
echo "    Logs: pm2 logs grims    Restart after updates: npm run build && pm2 restart grims"
