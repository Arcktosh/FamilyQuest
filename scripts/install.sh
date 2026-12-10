#!/bin/bash
set -euo pipefail
umask 077
[[ $EUID == 0 ]] || { echo "Run with sudo"; exit 1; }
src="$(cd "$(dirname "$0")/.." && pwd)"
dest=/opt/FamilyQuest
/usr/bin/node -e 'const [a,b]=process.versions.node.split(".").map(Number); if(a<22||(a===22&&b<13))process.exit(1);require("node:sqlite")'
for x in python3 ip nft systemctl; do command -v "$x" >/dev/null || { echo "Missing $x; install required packages without enabling replacement firewall services"; exit 1; }; done
if [[ -e /var/lib/familyquest-gateway/armed.json ]]; then echo "Bypass enforcement before upgrading"; exit 1; fi
if ! id familyquest >/dev/null 2>&1; then useradd --system --user-group --no-create-home --shell /usr/sbin/nologin familyquest; fi
install -d -m 0700 -o familyquest -g familyquest /var/lib/familyquest
install -d -m 0755 -o root -g root /var/lib/familyquest-gateway /etc/familyquest
if [[ -f /var/lib/familyquest/familyquest.sqlite ]]; then
  backup="/var/lib/familyquest/pre-install-$(date +%s).sqlite"
  runuser -u familyquest -- env FQ_DB=/var/lib/familyquest/familyquest.sqlite /usr/bin/node "$src/server.mjs" backup "$backup"
fi
if [[ -e "$dest/data/familyquest.sqlite" && ! -e /var/lib/familyquest/familyquest.sqlite ]]; then
  echo "Legacy database found. Migrate a consistent backup first (docs/DEPLOY.md)."; exit 1
fi
stage=$(mktemp -d /opt/.familyquest-install.XXXXXX)
trap 'rm -rf "$stage"' EXIT
for f in server.mjs package.json README.md LICENSE; do install -m 0644 "$src/$f" "$stage/$f"; done
for d in lib public gateway deploy scripts docs; do cp -R --no-preserve=ownership "$src/$d" "$stage/$d"; done
if find "$stage" -type l | grep -q .; then echo "Symlink in source; abort"; exit 1; fi
chown -R root:root "$stage"
find "$stage" -type d -exec chmod 0755 {} +
find "$stage" -type f -exec chmod 0644 {} +
chmod 0755 "$stage/scripts/"*.sh "$stage/scripts/gatewayctl"
systemctl stop familyquest-gateway-rollback.timer familyquest-gateway.service familyquest.service 2>/dev/null || true
if [[ -e "$dest" ]]; then mv "$dest" "$dest.previous.$(date +%s)"; fi
mv "$stage" "$dest"
if [[ ! -e /etc/familyquest/gateway.json ]]; then install -m 0600 "$dest/gateway/config.example.json" /etc/familyquest/gateway.json; fi
if [[ ! -e /etc/familyquest.env ]]; then
  install -m 0600 "$dest/deploy/gateway.env.example" /etc/familyquest.env
else
  for key in FQ_GATEWAY_SNAPSHOT FQ_GATEWAY_REPORT; do
    if ! grep -q "^$key=" /etc/familyquest.env; then grep "^$key=" "$dest/deploy/gateway.env.example" >> /etc/familyquest.env; fi
  done
fi
for unit in "$dest/deploy/"*.service "$dest/deploy/"*.timer; do install -m 0644 "$unit" /etc/systemd/system/; done
install -m 0755 "$dest/scripts/gatewayctl" /usr/local/sbin/familyquest-gatewayctl
systemctl daemon-reload
systemctl disable familyquest-gateway.service familyquest-gateway-rollback.timer
systemctl enable --now familyquest.service
echo "Installed application only. Configure HTTPS and bootstrap parent if needed."
