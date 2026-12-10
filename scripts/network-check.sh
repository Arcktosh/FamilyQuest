#!/bin/bash
set -u
echo "=== Read-only diagnostic ==="
uname -m
node -v 2>/dev/null || true
ip -br link
ip -br addr
ip -4 route
ip -6 route
sysctl net.ipv4.ip_forward net.ipv6.conf.all.forwarding
ss -lntup | grep -E ':(53|67|547)([[:space:]]|$)' || true
for service in pihole-FTL AdGuardHome dnsmasq unbound; do printf '%s: ' "$service"; systemctl is-active "$service" || true; done
if command -v docker >/dev/null; then docker ps --format '{{.Names}} {{.Ports}}' || true; fi
nft list tables 2>/dev/null || true
curl --max-time 3 -fsS http://127.0.0.1:8080/health || true
echo
echo "Redact public IPs and MAC addresses before sharing."
