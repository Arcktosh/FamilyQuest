# Optional gateway enforcement — preview

The controller filters forwarded traffic with a dedicated inet familyquest_gate table. It does not configure WAN, DHCP, DNS, NAT or forwarding. Existing baseline gateway firewall remains necessary.

1. Run scripts/network-check.sh and scripts/adblock-check.sh before migration. Confirm ISP DHCP/PPPoE, VLAN, IPv6 and MAC binding. Obtain USB gigabit Ethernet adapter. Do not disclose credentials.
2. Establish a working routed Pi independently, with ONT -> Pi WAN -> Pi LAN -> primary Deco M4 AP mode. Use a single DHCP service; preserve existing DNS/ad blocker. Confirm WAN and LAN addresses, baseline firewall and default routes. Disable flow offload. Keep local console and original Deco router settings/cables for physical fallback.
3. Install from a reviewed checkout using sudo bash scripts/install.sh. It installs root-owned code, backs up service data and starts only the app. Configure HTTPS and bootstrap as in DEPLOY.md. Existing checkout may be moved to a timestamped previous directory.
4. Edit /etc/familyquest/gateway.json as root. Replace SET_LAN and SET_WAN with actual names. unknownPolicy=allow for pilot; deny for strict. Add at least one administrator bypass using verified stable MAC and IP addresses. Example bypass row: {"mac":"02:00:00:00:00:02","addresses":["192.168.10.2","fd00::2"]}. Substitute actual values. Preserve essential communications and education via independent policy or bypass.
5. sudo systemctl enable --now familyquest-gateway.service familyquest-gateway-rollback.timer
6. sudo familyquest-gatewayctl status
7. In Admin, verify observed device MAC directly on the device, register and bind it. Discovery is passive neighbor-cache observation. Disabled devices remain registered; bindings cannot be removed from UI.
8. sudo familyquest-gatewayctl check
9. sudo familyquest-gatewayctl trial --confirm
10. Five-minute trial rolls back automatically unless explicitly committed. Repeat trials for ACCEPTANCE.md. Only after acceptance, start another trial and run sudo familyquest-gatewayctl commit --confirm.

Emergency: sudo /opt/FamilyQuest/scripts/recover.sh bypass. Stops controller and removes only FamilyQuest table. If Pi routing fails, reconnect ONT to Deco and restore original router settings.

Limits: pilot permits unknown devices; strict blocks unknown forwarded traffic. MAC/IP spoofing, alternate gateways, mobile data, LAN-local apps, DNS proxies and offline media are not controlled. Stable per-network MACs and independent isolation are needed for stronger controls. IPv6 must be physically verified. Kernel permission leases expire within approximately 12 seconds of last fresh app snapshot, subject to actual kernel tests. Boot can have an unfiltered window before service starts. No browsing-history collection. No automatic DNS/ISP configuration. DNS checks are compatibility diagnostics, not a Pi-hole/AdGuard API integration. No parent bypass based on untrusted app data.
