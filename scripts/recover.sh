#!/bin/bash
set -euo pipefail
[[ $EUID == 0 ]] || { echo "Run with sudo"; exit 1; }
case "${1:-bypass}" in
 bypass)
   systemctl stop familyquest-gateway-rollback.timer familyquest-gateway.service
   /usr/local/sbin/familyquest-gatewayctl bypass
   systemctl disable familyquest-gateway.service familyquest-gateway-rollback.timer
   echo "FamilyQuest filter disabled; routing, DNS and NAT unchanged."
   ;;
 backup)
   umask 077
   target="/var/lib/familyquest/backup-$(date +%s).sqlite"
   runuser -u familyquest -- env FQ_DB=/var/lib/familyquest/familyquest.sqlite /usr/bin/node /opt/FamilyQuest/server.mjs backup "$target"
   echo "$target"
   ;;
 restore)
   [[ $# == 3 && "$3" == "--confirm" && -f "$2" ]] || { echo "Usage: recover.sh restore FILE --confirm"; exit 1; }
   python3 - "$2" <<'PY'
import sqlite3,sys
from pathlib import Path
db=sqlite3.connect(Path(sys.argv[1]).resolve().as_uri()+"?mode=ro",uri=True)
assert db.execute("PRAGMA integrity_check").fetchone()[0]=="ok"
assert {"members","chores"} <= {x[0] for x in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
db.close()
PY
   "$0" bypass
   systemctl stop familyquest.service
   dir=/var/lib/familyquest
   save=$(mktemp -d "$dir/pre-restore.XXXXXX")
   for f in "$dir/familyquest.sqlite" "$dir/familyquest.sqlite-wal" "$dir/familyquest.sqlite-shm"; do
     if [[ -e "$f" ]]; then mv "$f" "$save/"; fi
   done
   install -m 0600 -o familyquest -g familyquest "$2" "$dir/familyquest.sqlite"
   systemctl start familyquest.service
   echo "Restored; original files in $save. Enforcement remains bypassed."
   ;;
 *) echo "Usage: recover.sh {bypass|backup|restore FILE --confirm}"; exit 1;;
esac
