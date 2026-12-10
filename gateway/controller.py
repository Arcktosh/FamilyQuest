#!/usr/bin/env python3
"""FamilyQuest routed-network gate. Never configures addresses, DNS, DHCP or NAT."""
import argparse
import contextlib
import fcntl
import ipaddress
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import time

TABLE = "familyquest_gate"
CONFIG = Path("/etc/familyquest/gateway.json")
STATE = Path("/var/lib/familyquest-gateway")
ARMED = STATE / "armed.json"
REPORT = STATE / "discovery.json"
LOCK = STATE / "lock"
SNAPSHOT = Path("/var/lib/familyquest/gateway-snapshot.json")
MAC = re.compile(r"^[0-9a-f]{2}(:[0-9a-f]{2}){5}$")
IFACE = re.compile(r"^[a-zA-Z0-9_.:-]{1,15}$")
MAX_LEASE = 12

def cmd(*args, data=None):
    return subprocess.run(args, input=data, text=True, capture_output=True, check=True, timeout=15).stdout

def read_json(path, limit=1024*1024):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
            raise ValueError("Expected regular file")
        data = f.read(limit+1)
    if len(data) > limit:
        raise ValueError("JSON exceeds size limit")
    return json.loads(data)

def write_json(path, value, mode=0o644):
    tmp = path.with_name(path.name+".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, mode)
    with os.fdopen(fd, "w") as f:
        os.fchmod(f.fileno(), mode)
        json.dump(value, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)

@contextlib.contextmanager
def locked():
    STATE.mkdir(mode=0o755, parents=True, exist_ok=True)
    with LOCK.open("a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield

def mac(value):
    if not isinstance(value, str) or not MAC.fullmatch(value.lower()):
        raise ValueError("Invalid MAC address")
    result = value.lower()
    if int(result[:2], 16) & 1 or result == "00:00:00:00:00:00":
        raise ValueError("Expected unicast MAC")
    return result

def address(value):
    a = ipaddress.ip_address(value)
    if a.is_multicast or a.is_unspecified or a.is_loopback or a.is_link_local or "%" in str(a):
        raise ValueError("Not a routed client address")
    return str(a)

def load_config():
    c = read_json(CONFIG)
    for key in ("lan", "wan"):
        if not isinstance(c.get(key), str) or not IFACE.fullmatch(c[key]):
            raise ValueError("Configure actual LAN and WAN interface names")
    if c["lan"] == c["wan"]:
        raise ValueError("WAN and LAN must be different")
    if c.get("unknownPolicy") not in ("allow", "deny"):
        raise ValueError("unknownPolicy must be allow or deny")
    bypass = {}
    addresses = set()
    for row in c.get("bypass", []):
        m = mac(row["mac"])
        ips = {address(a) for a in row["addresses"]}
        if not ips or m in bypass or ips & addresses:
            raise ValueError("Bypass MACs and addresses must be unique and nonempty")
        bypass[m] = ips
        addresses |= ips
    c["bypass"] = bypass
    return c

def discover(lan):
    rows = json.loads(cmd("ip", "-j", "neigh", "show", "dev", lan))
    devices = {}
    for row in rows:
        states = row.get("state", [])
        if isinstance(states, str):
            states = [states]
        if set(states) & {"FAILED", "INCOMPLETE", "NOARP"}:
            continue
        try:
            m, a = mac(row["lladdr"]), address(row["dst"])
        except (ValueError, KeyError):
            continue
        devices.setdefault(m, set()).add(a)
    return devices

def parse_snapshot(value, current):
    if value.get("version") != 1 or type(value.get("generated")) is not int:
        raise ValueError("Unsupported snapshot")
    generated = value["generated"]
    fresh = 0 <= current-generated <= MAX_LEASE*1000
    managed, grants = set(), {}
    for row in value["devices"]:
        m = mac(row["mac"])
        if m in managed:
            raise ValueError("Duplicate device MAC")
        managed.add(m)
        end = row.get("until")
        if row.get("enabled") is True and fresh and type(end) is int and end > current:
            ttl = min(MAX_LEASE, (end-current)//1000, (generated+MAX_LEASE*1000-current)//1000)
            if ttl >= 1:
                grants[m] = ttl
    return managed, grants, fresh

def render_rules(config, neighbors, managed, grants):
    """Use a private inet table; existing router firewall still decides other traffic."""
    bypass = config["bypass"]
    # Reject conflicting observed IP bindings; never grant an ambiguous address.
    ip_owners = {}
    for m, ips in neighbors.items():
        for a in ips:
            ip_owners.setdefault(a, set()).add(m)
    for m, ips in bypass.items():
        for a in ips:
            ip_owners.setdefault(a, set()).add(m)
    lan = config["lan"]
    lines = ["add table inet "+TABLE]
    def nftset(name, dtype, elements, timed=False):
        lines.append("add set inet "+TABLE+" "+name+" { type "+dtype+"; "+("flags timeout; " if timed else "")+"}")
        if elements:
            lines.append("add element inet "+TABLE+" "+name+" { "+", ".join(sorted(elements))+" }")
    nftset("managed_mac", "ether_addr", managed - set(bypass))
    for version, typ in ((4,"ipv4_addr"),(6,"ipv6_addr")):
        permanent_pairs, permanent_ips, timed_pairs, timed_ips, blocked_ips = set(), set(), set(), set(), set()
        def usable(a,m):
            return ipaddress.ip_address(a).version == version and ip_owners.get(a)=={m}
        for m in managed-set(bypass):
            blocked_ips.update(a for a in neighbors.get(m,[]) if ipaddress.ip_address(a).version==version)
            if m in grants:
                for a in neighbors.get(m,[]):
                    if usable(a,m):
                        suffix = " timeout "+str(grants[m])+"s"
                        timed_pairs.add(m+" . "+a+suffix)
                        timed_ips.add(a+suffix)
        for m, ips in bypass.items():
            for a in ips:
                if usable(a,m):
                    permanent_pairs.add(m+" . "+a)
                    permanent_ips.add(a)
        suffix = str(version)
        nftset("admin_pair"+suffix,"ether_addr . "+typ,permanent_pairs)
        nftset("admin_ip"+suffix,typ,permanent_ips)
        nftset("permit_pair"+suffix,"ether_addr . "+typ,timed_pairs,True)
        nftset("permit_ip"+suffix,typ,timed_ips,True)
        nftset("managed_ip"+suffix,typ,blocked_ips)
    lines += ["add chain inet "+TABLE+" forward { type filter hook forward priority -10; policy accept; }",
              "add chain inet "+TABLE+" outbound",
              "add chain inet "+TABLE+" inbound",
              'add rule inet '+TABLE+' forward iifname "'+lan+'" oifname != "'+lan+'" jump outbound',
              'add rule inet '+TABLE+' forward oifname "'+lan+'" iifname != "'+lan+'" jump inbound']
    for version, proto in ((4,"ip"),(6,"ip6")):
        s = str(version)
        lines += [
            "add rule inet "+TABLE+" outbound ether saddr . "+proto+" saddr @admin_pair"+s+" return",
            "add rule inet "+TABLE+" outbound ether saddr . "+proto+" saddr @permit_pair"+s+" return",
            "add rule inet "+TABLE+" inbound "+proto+" daddr @admin_ip"+s+" return",
            "add rule inet "+TABLE+" inbound "+proto+" daddr @permit_ip"+s+" return",
            "add rule inet "+TABLE+" outbound "+proto+" saddr @managed_ip"+s+" counter drop",
            "add rule inet "+TABLE+" inbound "+proto+" daddr @managed_ip"+s+" counter drop"]
    lines.append("add rule inet "+TABLE+" outbound ether saddr @managed_mac counter drop")
    if config["unknownPolicy"]=="deny":
        lines += ["add rule inet "+TABLE+" outbound counter drop","add rule inet "+TABLE+" inbound counter drop"]
    return "\n".join(lines)+"\n"

def table_exists():
    result = json.loads(cmd("nft","-j","list","tables"))
    return any(r.get("table",{}).get("family")=="inet" and r["table"]["name"]==TABLE for r in result["nftables"])

def remove_table():
    if table_exists():
        cmd("nft","delete","table","inet",TABLE)

def apply_rules(rules):
    # One transaction; never flush the system ruleset or touch other tables.
    batch = ("delete table inet "+TABLE+"\n" if table_exists() else "")+rules
    cmd("nft","-c","-f","-",data=batch)
    cmd("nft","-f","-",data=batch)

def preflight(c):
    links = json.loads(cmd("ip","-j","link","show"))
    interfaces = {r["ifname"] for r in links}
    if c["lan"] not in interfaces or c["wan"] not in interfaces:
        raise ValueError("Configured interface missing")
    if Path("/proc/sys/net/ipv4/ip_forward").read_text().strip()!="1":
        raise ValueError("Pi is not an IPv4 router; configure and test gateway first")
    routes = json.loads(cmd("ip","-j","-4","route","show","default"))
    if not routes or any(r.get("dev")!=c["wan"] for r in routes):
        raise ValueError("Default IPv4 route must use configured WAN only")
    v6 = json.loads(cmd("ip","-j","-6","route","show","default"))
    if any(r.get("dev")!=c["wan"] for r in v6):
        raise ValueError("Unexpected IPv6 default route")
    rules = json.loads(cmd("nft","-j","list","ruleset"))
    if any("flowtable" in r for r in rules["nftables"]):
        raise ValueError("Disable flow offload before enforcement")
    if not c["bypass"]:
        raise ValueError("At least one root-configured administrator bypass binding is required")
    neighbors = discover(c["lan"])
    if not any(ips & neighbors.get(m,set()) for m,ips in c["bypass"].items()):
        raise ValueError("No bypass device currently observed on LAN; connect administrator first")

def read_armed():
    if not ARMED.exists():
        return None
    a = read_json(ARMED)
    if a.get("mode") not in ("trial","active"):
        raise ValueError("Invalid activation state")
    return a

def rollback_due():
    a=read_armed()
    if a and a["mode"]=="trial" and time.time()>=a["deadline"]:
        ARMED.unlink(missing_ok=True)
        remove_table()
        return True
    return False

def bypass():
    ARMED.unlink(missing_ok=True)
    remove_table()

def tick(last_managed):
    rollback_due()
    a=read_armed()
    if not a and table_exists():
        remove_table()
    c=load_config()
    neighbors=discover(c["lan"])
    current=int(time.time()*1000)
    try:
        managed, grants, fresh=parse_snapshot(read_json(SNAPSHOT),current)
        last_managed.clear()
        last_managed.update(managed)
    except (OSError,ValueError,KeyError,TypeError,AttributeError):
        managed,grants,fresh=set(last_managed),{},False
    mode=a["mode"] if a else "observe"
    # Strict allowlist can survive a missing snapshot; pilot must not erase known denies.
    # If there is no known inventory after a restart, keep existing pilot rules intact.
    if a:
        if not fresh and c["unknownPolicy"]=="allow":
            raise ValueError("Pilot snapshot stale; existing timed permissions expire")
        if c["unknownPolicy"]=="allow" and not fresh and not last_managed:
            raise ValueError("Pilot inventory missing; previous rules retained")
        apply_rules(render_rules(c,neighbors,managed,grants))
    write_json(REPORT,{"mode":mode,"unknownPolicy":c["unknownPolicy"],"fresh":fresh,
        "generated":current,"devices":[{"mac":m,"addresses":sorted(ips)} for m,ips in sorted(neighbors.items())]})

def main():
    p=argparse.ArgumentParser()
    p.add_argument("action",choices=["run","check","trial","commit","bypass","rollback","status"])
    p.add_argument("--confirm",action="store_true")
    args=p.parse_args()
    if args.action=="run":
        managed=set()
        while True:
            try:
                with locked():
                    tick(managed)
            except Exception as e:
                print("Gateway:",str(e),flush=True)
                try:
                    with locked():
                        write_json(REPORT,{"mode":"error","generated":int(time.time()*1000),"error":str(e)[:300],"devices":[]})
                except Exception:
                    pass
            time.sleep(3)
    else:
        with locked():
            if args.action=="bypass":
                bypass()
            elif args.action=="rollback":
                rollback_due()
                if not ARMED.exists():
                    remove_table()
            elif args.action=="status":
                print(json.dumps({"activation":read_armed(),"tablePresent":table_exists(),"report":read_json(REPORT) if REPORT.exists() else None},indent=2))
            elif args.action=="check":
                c=load_config()
                preflight(c)
                now=int(time.time()*1000)
                managed,grants,fresh=parse_snapshot(read_json(SNAPSHOT),now)
                if not fresh:
                    raise ValueError("App snapshot stale")
                batch=("delete table inet "+TABLE+"\n" if table_exists() else "")+render_rules(c,discover(c["lan"]),managed,grants)
                cmd("nft","-c","-f","-",data=batch)
                print("Preflight and nft syntax check passed. No rules changed.")
            elif args.action=="trial":
                if not args.confirm or ARMED.exists():
                    raise ValueError("Require --confirm and inactive gateway")
                c=load_config()
                preflight(c)
                managed,grants,fresh=parse_snapshot(read_json(SNAPSHOT),int(time.time()*1000))
                if not fresh or not managed:
                    raise ValueError("Require fresh snapshot and at least one registered device")
                cmd("systemctl","is-active","familyquest-gateway.service")
                cmd("systemctl","is-active","familyquest-gateway-rollback.timer")
                write_json(ARMED,{"mode":"trial","deadline":time.time()+300},0o600)
                try:
                    apply_rules(render_rules(c,discover(c["lan"]),managed,grants))
                except Exception:
                    bypass()
                    raise
                print("Five-minute trial started; automatic bypass at expiry unless committed.")
            elif args.action=="commit":
                if not args.confirm:
                    raise ValueError("Require --confirm after physical acceptance tests")
                a=read_armed()
                if not a or a["mode"]!="trial" or time.time()>=a["deadline"] or not table_exists():
                    raise ValueError("No active trial")
                preflight(load_config())
                write_json(ARMED,{"mode":"active"},0o600)
                print("Enforcement armed; use bypass to disable.")
if __name__=="__main__":
    main()
