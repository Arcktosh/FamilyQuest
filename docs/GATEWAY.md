# Gateway integration: intentionally disabled

FamilyQuest currently records device session entitlements; it does not control or inspect any network traffic. The app has no root access and no firewall commands.

## Proposed topology

ONT -> Pi WAN Ethernet -> Pi LAN USB Ethernet -> Deco M4 in AP mode. Keep existing DNS/ad blocking. Do not switch the Deco to AP mode until the Pi gateway is independently tested. Confirm ISP DHCP/PPPoE, VLAN, MAC binding, IPv6 prefix delegation and throughput. Keep the existing Deco configuration and cables available for rollback.

## Enforcement acceptance requirements

- Separate unprivileged web application and narrowly privileged controller with authenticated local IPC.
- Explicit device registration, static DHCP leases and validation against MAC randomization/address spoofing. Unregistered devices require an explicit enrollment policy.
- Transactional nftables rules for both IPv4 and IPv6, including established connections; never rely on DNS alone.
- Keep local dashboard, administrator devices and essential communication/educational access available; no browsing history collection.
- Time-limited permissions expire in the enforcement layer even if the app or controller crashes.
- No automatic WAN, DHCP, DNS or firewall changes on installation; require a validated dry run and physical rollback plan.
- Validate Xbox NAT and gaming connectivity, mesh roaming, ad blocker availability, 200 Mbps throughput, reboot behavior, UPS failure and recovery.
- Test with a separate client or isolated network before household-wide activation.

Offline games, downloaded media and mobile data are outside gateway control. Native device parental controls are needed for offline screen time. This document is a design, not a deployment script.
