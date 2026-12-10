# Raspberry Pi deployment preview

Requires Raspberry Pi OS 64-bit and Node.js >=22.13. Check node -v and command -v node first. The example service assumes /usr/bin/node; adjust if installed elsewhere. Preserve your existing ad blocker, DNS, DHCP, routing and Deco configuration.

1. Clone the desired review branch into /opt/FamilyQuest. Run npm run check and npm test.
2. Create a dedicated system user: sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin familyquest (skip if it exists).
3. Create private database directory: sudo install -d -m 0700 -o familyquest -g familyquest /var/lib/familyquest
4. If migrating, stop the old process and copy a consistent SQLite backup into the new location, owned by familyquest. Do not copy only a live WAL database.
5. Run bootstrap locally from the project directory using sudo -u familyquest env FQ_DB=/var/lib/familyquest/familyquest.sqlite bash -c 'umask 077; read -rs -p "Parent password: " FQ_ADMIN_PASSWORD; echo; export FQ_ADMIN_PASSWORD; node server.mjs bootstrap parent Parent'. Do not put passwords in shell history.
6. Review deploy/familyquest.service. Install with sudo install -m 0644 deploy/familyquest.service /etc/systemd/system/familyquest.service, then sudo systemctl daemon-reload and sudo systemctl enable --now familyquest.
7. Configure an HTTPS reverse proxy with a trusted certificate for the household LAN; forward to 127.0.0.1:8080. Avoid conflicting with the ad blocker's web ports. No WAN port forwarding.
8. Check sudo systemctl status familyquest and curl http://127.0.0.1:8080/health. Verify sign-in via HTTPS.

The service has no network administration capabilities. For temporary loopback HTTP testing only, override FQ_SECURE_COOKIE=0 in /etc/familyquest.env and restart. Restore HTTPS settings before LAN usage.

## Backup

Run the backup command as the service account, using a destination in its private state directory, then copy the resulting file to protected storage. SQLite VACUUM INTO provides a consistent snapshot. Stop service before restoring, preserve current files, remove obsolete WAL/SHM sidecars and restart. Test restoration on a separate instance before relying on a backup.
