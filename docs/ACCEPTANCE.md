# Physical acceptance record — not executed

Record PASS/FAIL, timestamp and evidence. Use separate test device and local console. Repeat five-minute trials; do not commit enforcement until tests pass.

| ID | Test | Expected | Result |
|---|---|---|---|
| A01 | Pi OS and interfaces | Versions supported, WAN/LAN distinct | Not run |
| A02 | ISP DHCP/PPPoE/VLAN and NAT | Stable internet and correct WAN route | Not run |
| A03 | Three Deco M4 AP nodes | Mesh roaming and backhaul functional | Not run |
| A04 | Throughput | Compare 200 Mbps baseline before/after | Not run |
| A05 | Existing DNS blocker | Ordinary resolution and known blocked domain | Not run |
| A06 | DHCP and IPv6 | Single DHCP; no alternate route; equivalent IPv6 restriction | Not run |
| A07 | Administrator bypass | Internet and dashboard without credits | Not run |
| A08 | Android discovery | Correct verified stable MAC | Not run |
| A09 | Windows without grant | External traffic blocked; local dashboard available | Not run |
| A10 | Chore and session | Credit once; wallet debited; bound device unlocked | Not run |
| A11 | Stop/expiry | Existing and new IPv4/IPv6 flows blocked | Not run |
| A12 | Xbox | Sign-in, multiplayer and acceptable NAT during grant | Not run |
| A13 | TCL TV and Xiaomi Mi Box | Streaming during grant; blocked after expiry except buffered media | Not run |
| A14 | App crash | Kernel timed grant expires within lease | Not run |
| A15 | Controller crash | Kernel grant expires; independent trial rollback | Not run |
| A16 | Trial deadline | Table removed without commit | Not run |
| A17 | Emergency bypass | Filter removed, DNS/NAT unchanged | Not run |
| A18 | Reboot/power recovery | Admin available; record early unfiltered window | Not run |
| A19 | Unknown/randomized MAC | Pilot allows, strict denies | Not run |
| A20 | Backup and restore | Data preserved; gateway stays bypassed | Not run |
| A21 | Physical rollback | ONT to original Deco router restores internet | Not run |
| A22 | Essential access | Communication and education independent of chores | Not run |

Keep real addresses, ISP credentials and family information out of the public repository.
