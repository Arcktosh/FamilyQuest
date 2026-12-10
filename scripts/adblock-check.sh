#!/bin/bash
set -euo pipefail
server="${1:-127.0.0.1}"
blocked="${2:-}"
command -v dig >/dev/null || { echo "Install dnsutils first"; exit 1; }
python3 - "$server" <<'PY'
import ipaddress,sys
ipaddress.ip_address(sys.argv[1])
PY
dig +time=3 +tries=1 @"$server" example.org A
if [[ -n "$blocked" ]]; then
  [[ "$blocked" =~ ^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$ ]] || exit 1
  dig +time=3 +tries=1 @"$server" "$blocked" A
  dig +time=3 +tries=1 @"$server" "$blocked" AAAA
fi
echo "Compare with existing DNS blocking policy; no settings modified."
