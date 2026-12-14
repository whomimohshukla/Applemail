#!/usr/bin/env bash
#
# One-time bootstrap for a fresh Ubuntu 24.04 EC2 instance (free tier).
#
#   sudo DOMAIN=applyemail.example.com \
#        LETSENCRYPT_EMAIL=you@example.com \
#        bash deploy/setup-ec2.sh
#
# Installs Node 22, Redis, nginx, PM2, a 2 GB swap file, UFW rules and a
# Let's Encrypt certificate. It is idempotent enough to re-run after fixing a
# problem. Nothing here puts secrets on disk except the certificate key.
set -Eeuo pipefail

DOMAIN="${DOMAIN:-}"
LETSENCRYPT_EMAIL="${LETSENCRYPT_EMAIL:-}"
APP_DIR="${APP_DIR:-/var/www/applyemail}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ "$(id -u)" -ne 0 ]; then
  echo "Run this script with sudo." >&2
  exit 1
fi

# Allow DOMAIN=https://host/ or host.
DOMAIN="${DOMAIN#http://}"
DOMAIN="${DOMAIN#https://}"
DOMAIN="${DOMAIN%%/*}"
if [ -z "$DOMAIN" ]; then
  echo "DOMAIN is required, for example: DOMAIN=applyemail.example.com" >&2
  exit 1
fi
if [ -z "$LETSENCRYPT_EMAIL" ]; then
  echo "LETSENCRYPT_EMAIL is required (used for expiry notices)." >&2
  exit 1
fi

APP_USER="${SUDO_USER:-ubuntu}"
if ! id "$APP_USER" >/dev/null 2>&1; then
  APP_USER="ubuntu"
fi

step() { printf '\n== %s ==\n' "$*"; }

step "Installing base packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg git rsync nginx redis-server \
  certbot python3-certbot-nginx ufw unattended-upgrades

step "Installing Node.js 22"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
npm install -g pm2

step "Adding 2 GB swap (the free-tier instance has 1 GB RAM)"
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile
  mkswap /swapfile
fi
if ! swapon --show | grep -q '/swapfile'; then
  swapon /swapfile
fi
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
if ! grep -q '^vm.swappiness' /etc/sysctl.conf; then
  echo 'vm.swappiness=10' >> /etc/sysctl.conf
fi
sysctl -w vm.swappiness=10 >/dev/null || true

step "Hardening Redis (loopback only, durable, bounded memory)"
sed -i -E 's/^bind .*/bind 127.0.0.1 -::1/' /etc/redis/redis.conf
grep -qi '^protected-mode ' /etc/redis/redis.conf \
  && sed -i -E 's/^protected-mode .*/protected-mode yes/' /etc/redis/redis.conf \
  || echo 'protected-mode yes' >> /etc/redis/redis.conf
grep -qi '^appendonly ' /etc/redis/redis.conf \
  && sed -i -E 's/^appendonly .*/appendonly yes/' /etc/redis/redis.conf \
  || echo 'appendonly yes' >> /etc/redis/redis.conf
grep -qi '^maxmemory ' /etc/redis/redis.conf \
  && sed -i -E 's/^maxmemory .*/maxmemory 192mb/' /etc/redis/redis.conf \
  || echo 'maxmemory 192mb' >> /etc/redis/redis.conf
grep -qi '^maxmemory-policy ' /etc/redis/redis.conf \
  && sed -i -E 's/^maxmemory-policy .*/maxmemory-policy noeviction/' /etc/redis/redis.conf \
  || echo 'maxmemory-policy noeviction' >> /etc/redis/redis.conf
systemctl enable --now redis-server
systemctl restart redis-server

step "Creating application directories"
mkdir -p "$APP_DIR/releases" "$APP_DIR/shared/uploads" "$APP_DIR/shared/logs" "$APP_DIR/shared/backups"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
chmod 755 "$APP_DIR" "$APP_DIR/releases" "$APP_DIR/shared" "$APP_DIR/shared/logs"
chmod 700 "$APP_DIR/shared/uploads" "$APP_DIR/shared/backups"

step "Configuring the firewall"
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

step "Issuing the TLS certificate"
mkdir -p /var/www/certbot
chown -R www-data:www-data /var/www/certbot

sed "s/__DOMAIN__/$DOMAIN/g" "$REPO_DIR/deploy/nginx/bootstrap.conf" \
  > /etc/nginx/sites-available/applyemail
ln -sfn /etc/nginx/sites-available/applyemail /etc/nginx/sites-enabled/applyemail
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

if [ ! -d "/etc/letsencrypt/live/$DOMAIN" ]; then
  certbot certonly --webroot -w /var/www/certbot \
    -d "$DOMAIN" \
    --non-interactive --agree-tos -m "$LETSENCRYPT_EMAIL" \
    --keep-until-expiring \
    --deploy-hook 'systemctl reload nginx'
fi

step "Installing the production nginx site"
sed "s/__DOMAIN__/$DOMAIN/g" "$REPO_DIR/deploy/nginx/applyemail.conf" \
  > /etc/nginx/sites-available/applyemail
ln -sfn /etc/nginx/sites-available/applyemail /etc/nginx/sites-enabled/applyemail
nginx -t
systemctl reload nginx
systemctl enable nginx

step "Configuring PM2 on boot"
if ! systemctl list-unit-files | grep -q '^pm2-'; then
  pm2 startup systemd -u "$APP_USER" --hp "/home/$APP_USER" >/tmp/applyemail-pm2-startup.sh || true
  if [ -s /tmp/applyemail-pm2-startup.sh ]; then
    bash /tmp/applyemail-pm2-startup.sh || true
  fi
fi
sudo -u "$APP_USER" pm2 save >/dev/null 2>&1 || true
sudo -u "$APP_USER" pm2 install pm2-logrotate >/dev/null 2>&1 || true
sudo -u "$APP_USER" pm2 set pm2-logrotate:max_size 10M >/dev/null 2>&1 || true
sudo -u "$APP_USER" pm2 set pm2-logrotate:retain 7 >/dev/null 2>&1 || true

step "Done"
cat <<EOF
Bootstrap complete.

Next steps:
  1. Add the GitHub production secrets (see DEPLOYMENT.md).
  2. Push to the main branch to run the deploy workflow.
  3. Verify: https://$DOMAIN/api/v1/health

Certificate renewal is handled by the certbot systemd timer. Renewal keeps
serving /.well-known/acme-challenge/ on port 80 before redirecting to HTTPS.
EOF
