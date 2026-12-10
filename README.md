# FamilyQuest

Self-hosted family chores, XP leaderboard and internet rewards for Raspberry Pi.

## Quick start

Requires Node.js 22.13 or newer. Clone this repository, enter its directory and run `npm start`. Open http://localhost:8080. No npm dependencies required. SQLite data persists under `data/`.

For a trusted LAN demonstration only, run `HOST=0.0.0.0 npm start` and open the Pi LAN IP on port 8080. All prototype users can access every action, including approvals; do not expose it publicly or use it to enforce real rewards yet.

## Features

- Family member profiles
- Assigned chores with XP and internet-minute rewards
- Submit, approve and return workflow
- Leaderboard based on approved chores
- Persistent SQLite database

No changes to DNS, DHCP, routing, Deco or ad blockers. Earned minutes are not yet spendable or enforced.

## Roadmap

1. Authenticated parent and child roles, secure sessions and audit ledger.
2. Recurring chores, achievements, streaks and weekly leaderboards.
3. Credit spending, shared devices and simulated sessions.
4. Isolated gateway controller, device registration, IPv4/IPv6 policies, rollback and emergency bypass.
5. Raspberry Pi installation, backups, PWA and tests.

Preserve essential communication and educational access independently of recreational rewards.

## License

MIT.
