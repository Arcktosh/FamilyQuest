# FamilyQuest

MIT-licensed, local-first family chores, leaderboard and recreational rewards for Raspberry Pi. Gateway preview (0.7.0). Live enforcement is opt-in and requires physical acceptance.

## Start locally

Node.js >=22.13, no external npm dependencies. From the repository root:

    npm run check
    npm test
    umask 077
    read -rs -p "Parent password (10+ characters): " FQ_ADMIN_PASSWORD; echo
    export FQ_ADMIN_PASSWORD
    node server.mjs bootstrap parent Parent
    unset FQ_ADMIN_PASSWORD
    npm start

Open http://127.0.0.1:8080 and sign in as parent. Bootstrap is a local CLI operation and refuses a second initial parent. Additional parents/children are created in Admin. For existing 0.1.0 installations, back up first, then bootstrap a parent and assign credentials to existing members through Admin; approved chores are migrated once. Imported approvals have unknown dates and count only toward all-time rankings.

For household access, use an HTTPS reverse proxy on your trusted LAN with a certificate trusted by family devices. Keep the backend bound to loopback and set FQ_SECURE_COOKIE=1. Never expose this preview to the public internet. For short-lived testing only, HOST=0.0.0.0 npm start enables unencrypted LAN access (passwords and sessions can be intercepted). No router configuration is changed.

## Features

- Parent/child accounts, password hashing and session cookies, account disabling and credential reset.
- One-time and recurring daily/weekly/monthly chores, approvals and rejection.
- XP, levels, streaks (days with positive XP), weekly/monthly/all-time rankings and achievement badges.
- Persistent ledger of earned and spent minutes; manual adjustments.
- Shared and personal device records; simulated timed sessions, daily caps and allowed hours.
- Reward store and parent fulfillment or cancellation with refund.
- Responsive dashboard, web manifest and network-only service worker (HTTPS required for mobile installation; browser support varies).
- Audit history, SQLite backup command and example hardened systemd service.

Recurrences are generated on access for the current period only, not retroactively. Previous unfinished occurrences remain visible. A session reserves all requested minutes up front, stops without refund and is limited to one active device per member. Schedule changes apply to new sessions. Expiration is reconciled on API activity. Parent and child accounts can earn XP. Rewards are stored as minutes, not separate coins. No network access changes occur unless a separate gateway controller is explicitly armed.

## Deployment and backup

Environment: HOST (default 127.0.0.1), PORT (8080), FQ_DB (data/familyquest.sqlite), FQ_TZ (Africa/Johannesburg), FQ_SECURE_COOKIE (1 for HTTPS). See [deployment instructions](docs/DEPLOY.md) and [gateway acceptance requirements](docs/GATEWAY.md).

Backup: node server.mjs backup /path/to/new-backup.sqlite (destination must not exist). Restore offline with service stopped; remove stale WAL/SHM files before restarting. Backups contain household account hashes and private data; restrict permissions and never commit them.

## Remaining before production

Physical gateway validation; TLS configuration; security review, browser/mobile acceptance testing, administrative recovery tooling, reminder notifications, stronger recurring-task scheduling and automated update/restore tooling. Do not treat this preview as a production parental-control system.

MIT licence; existing attribution retained.

## Optional gateway

See [Gateway setup](docs/GATEWAY.md) and [physical acceptance](docs/ACCEPTANCE.md). Install from a reviewed checkout with `sudo bash scripts/install.sh`. The installer starts the web app only. Emergency disable: `sudo /opt/FamilyQuest/scripts/recover.sh bypass`. No WAN, DHCP, DNS or NAT changes are made automatically. Existing ad blocker compatibility checks are provided; no vendor API integration.
