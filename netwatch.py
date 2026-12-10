#!/usr/bin/env python3
"""NETWATCH // Night City LAN monitor. Python 3.11+ standard library only."""
import argparse, array, collections, fcntl, ipaddress, json, math, mimetypes, os, random, socket, struct, sys, threading, time, webbrowser
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse, parse_qs

VERSION = "1.0.0"
WEB = Path(__file__).resolve().parent / "web"
ETH_P_ALL = 0x0003

PORTS = {20: "FTP-DATA", 21: "FTP", 22: "SSH", 23: "TELNET", 25: "SMTP", 53: "DNS", 67: "DHCP", 68: "DHCP", 69: "TFTP", 80: "HTTP",
         110: "POP3", 123: "NTP", 137: "NETBIOS", 138: "NETBIOS", 139: "NETBIOS", 143: "IMAP", 161: "SNMP", 389: "LDAP", 443: "HTTPS",
         445: "SMB", 465: "SMTPS", 514: "SYSLOG", 548: "AFP", 554: "RTSP", 587: "SUBMISSION", 631: "IPP", 853: "DoT", 993: "IMAPS",
         995: "POP3S", 1883: "MQTT", 1900: "SSDP", 3000: "DEV-HTTP", 3306: "MYSQL", 3389: "RDP", 3478: "STUN", 5222: "XMPP",
         5353: "mDNS", 5355: "LLMNR", 5432: "POSTGRES", 5900: "VNC", 6379: "REDIS", 8008: "CAST", 8009: "CAST", 8080: "HTTP-ALT",
         8443: "HTTPS-ALT", 8883: "MQTTS", 9100: "JETDIRECT", 27017: "MONGODB", 32400: "PLEX", 51820: "WIREGUARD"}

# Small best-effort OUI table: prefix -> (vendor, device-type hint)
OUI = {}
for _v, _t, _p in [
    ("Apple", "phone", "3C:22:FB A4:83:E7 F0:18:98 00:1C:B3 AC:BC:32 8C:85:90 BC:D0:74"),
    ("Samsung", "phone", "5C:0A:5B 00:12:47 84:25:DB 8C:77:12"), ("Google", "tv", "F4:F5:D8 3C:5A:B4 54:60:09 DA:A1:19"),
    ("Xiaomi", "phone", "64:09:80 28:6C:07"), ("Amazon", "iot", "44:65:0D F0:27:2D 74:C2:46"),
    ("Raspberry Pi", "iot", "B8:27:EB DC:A6:32 E4:5F:01 D8:3A:DD"), ("Espressif", "iot", "24:0A:C4 30:AE:A4 A4:CF:12 84:CC:A8 24:6F:28"),
    ("Tuya", "iot", "D8:1F:12"), ("Signify (Hue)", "iot", "00:17:88"), ("Hikvision", "iot", "44:19:B6"),
    ("Sonos", "iot", "5C:AA:FD 94:9F:3E"), ("HP", "printer", "3C:D9:2B 00:21:5A"), ("Seiko Epson", "printer", "00:26:AB 64:EB:8C"),
    ("Brother", "printer", "00:1B:A9 30:05:5C"), ("LG Electronics", "tv", "A8:23:FE 00:E0:91"), ("Roku", "tv", "B0:A7:37 D8:31:34 CC:6D:A0"),
    ("Sony", "tv", "00:04:1F FC:0F:E6"), ("Nintendo", "tv", "98:B6:E9"), ("Synology", "server", "00:11:32"),
    ("Supermicro", "server", "00:25:90 AC:1F:6B"), ("VMware", "server", "00:50:56 00:0C:29"), ("QEMU/KVM", "server", "52:54:00"),
    ("VirtualBox", "server", "08:00:27"), ("Microsoft Hyper-V", "server", "00:15:5D"), ("Intel", "pc", "00:1B:21 3C:A9:F4"),
    ("Dell", "pc", "00:14:22 F8:BC:12 B8:CA:3A 18:DB:F2"), ("Lenovo", "pc", "54:EE:75 98:FA:9B"), ("ASUSTek", "pc", "04:D9:F5 2C:FD:A1"),
    ("Realtek", "pc", "00:E0:4C"), ("TP-Link", "router", "50:C7:BF EC:08:6B F4:F2:6D 98:DA:C4"),
    ("Netgear", "router", "00:14:6C A0:40:A0 20:E5:2A"), ("Ubiquiti", "router", "24:5A:4C 78:8A:20 FC:EC:DA 80:2A:A8"),
    ("AVM", "router", "3C:A6:2F C8:0E:14 7C:FF:4D")]:
    for _x in _p.split():
        OUI[_x] = (_v, _t)

TYPE_WORDS = [("phone", ("iphone", "android", "pixel", "galaxy", "phone", "ipad", "tablet", "watch")),
              ("tv", ("tv", "roku", "chromecast", "bravia", "firetv", "shield", "ps5", "xbox", "switch", "cast")),
              ("printer", ("printer", "laserjet", "officejet", "epson", "brother", "canon", "mfp")),
              ("server", ("nas", "server", "srv", "proxmox", "vault", "docker", "k8s")),
              ("iot", ("esp", "plug", "cam", "bulb", "sensor", "hue", "iot", "tasmota", "shelly", "echo", "nest", "pihole", "raspi")),
              ("pc", ("desktop", "laptop", "pc", "macbook", "imac", "thinkpad", "workstation", "deck", "rig", "nixos"))]
SERVICE_TYPE = {631: "printer", 9100: "printer", 8009: "tv", 8008: "tv", 32400: "server", 445: "server", 22: "server",
                1883: "iot", 3306: "server", 5432: "server"}
TCP_FLAGS = "FIN SYN RST PSH ACK URG ECE CWR".split()
DNS_TYPES = {1: "A", 2: "NS", 5: "CNAME", 6: "SOA", 12: "PTR", 15: "MX", 16: "TXT", 28: "AAAA", 33: "SRV", 65: "HTTPS", 255: "ANY"}
ICMP_TYPES = {0: "Echo (ping) reply", 3: "Destination unreachable", 5: "Redirect", 8: "Echo (ping) request", 11: "Time exceeded"}
ICMP6_TYPES = {1: "Destination unreachable", 128: "Echo request", 129: "Echo reply", 133: "Router Solicitation",
               134: "Router Advertisement", 135: "Neighbor Solicitation", 136: "Neighbor Advertisement", 143: "MLDv2 report"}
DHCP_MSG = {1: "Discover", 2: "Offer", 3: "Request", 4: "Decline", 5: "ACK", 6: "NAK", 7: "Release", 8: "Inform"}


def mac_str(b): return ":".join(f"{x:02x}" for x in b)
def ip4_str(b): return socket.inet_ntop(socket.AF_INET, b)
def ip6_str(b): return socket.inet_ntop(socket.AF_INET6, b)


def vendor_of(mac):
    v = OUI.get(mac[:8].upper())
    if v: return v
    if int(mac[:2], 16) & 1: return ("Broadcast/Multicast", None)
    if int(mac[:2], 16) & 2: return ("Randomized MAC", "phone")
    return ("Unknown", None)


def is_local_ip(ip):
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return True
    return a.is_private or a.is_link_local or a.is_multicast or a.is_unspecified or a.is_loopback or ip == "255.255.255.255"


def dns_name(buf, off, depth=0):
    labels, jumped, end = [], False, off
    while off < len(buf) and depth < 20:
        n = buf[off]
        if n == 0:
            off += 1
            break
        if n & 0xC0 == 0xC0:
            if off + 1 >= len(buf): break
            if not jumped: end = off + 2
            off, jumped, depth = ((n & 0x3F) << 8) | buf[off + 1], True, depth + 1
            continue
        labels.append(buf[off + 1:off + 1 + n].decode("utf-8", "replace"))
        off += 1 + n
    return ".".join(labels), (end if jumped else off)


def parse_dns(p):
    tid, fl, qd, an, ns, ar = struct.unpack("!HHHHHH", p[:12])
    off, qs, ans = 12, [], []
    for _ in range(min(qd, 16)):
        name, off = dns_name(p, off)
        qt, = struct.unpack("!H", p[off:off + 2]); off += 4
        qs.append((name, DNS_TYPES.get(qt, str(qt))))
    for _ in range(min(an + ns + ar, 48)):
        if off + 10 > len(p): break
        name, off = dns_name(p, off)
        t, c, ttl, rl = struct.unpack("!HHIH", p[off:off + 10]); off += 10
        rd = p[off:off + rl]
        if t == 1 and rl == 4: val = ip4_str(rd)
        elif t == 28 and rl == 16: val = ip6_str(rd)
        elif t in (5, 12, 2): val = dns_name(p, off)[0]
        elif t == 33 and rl > 6: val = dns_name(p, off + 6)[0]
        else: val = f"{rl} bytes"
        ans.append((name, DNS_TYPES.get(t, str(t)), val))
        off += rl
    return tid, fl, qs, ans


def parse_sni(p):
    try:
        if len(p) < 43 or p[0] != 0x16 or p[5] != 1: return None
        off = 43
        off += 1 + p[off]
        off += 2 + struct.unpack("!H", p[off:off + 2])[0]
        off += 1 + p[off]
        end = off + 2 + struct.unpack("!H", p[off:off + 2])[0]; off += 2
        while off + 4 <= min(end, len(p)):
            et, el = struct.unpack("!HH", p[off:off + 4]); off += 4
            if et == 0:
                nl, = struct.unpack("!H", p[off + 3:off + 5])
                return p[off + 5:off + 5 + nl].decode("ascii", "replace")
            off += el
    except (IndexError, struct.error):
        pass
    return None


def decode(frame, detail=False):
    """Hand-decode an Ethernet frame. Returns a dict; with detail=True also a Wireshark-like layer tree."""
    L = [] if detail else None
    r = {"len": len(frame), "proto": "ETH", "info": "", "src": "", "dst": "", "sp": None, "dp": None, "tr": "", "cat": "other"}
    if len(frame) < 14: return r
    dmac, smac, et = mac_str(frame[:6]), mac_str(frame[6:12]), struct.unpack("!H", frame[12:14])[0]
    r.update(smac=smac, dmac=dmac, src=smac, dst=dmac)
    off = 14
    if L is not None: L.append(("Ethernet II", [f"Destination: {dmac} ({vendor_of(dmac)[0]})", f"Source: {smac} ({vendor_of(smac)[0]})", f"Type: 0x{et:04x}"]))
    while et in (0x8100, 0x88A8) and len(frame) >= off + 4:
        tci, et = struct.unpack("!HH", frame[off:off + 4]); off += 4
        r["vlan"] = tci & 0xFFF
        if L is not None: L.append(("802.1Q Virtual LAN", [f"Priority: {tci >> 13}", f"ID: {tci & 0xFFF}", f"Type: 0x{et:04x}"]))
    p = frame[off:]
    try:
        if et == 0x0806 and len(p) >= 28:
            op = struct.unpack("!H", p[6:8])[0]
            sha, spa, tha, tpa = mac_str(p[8:14]), ip4_str(p[14:18]), mac_str(p[18:24]), ip4_str(p[24:28])
            r.update(proto="ARP", cat="arp", arp=(op, sha, spa, tha, tpa), sip=spa, dip=tpa)
            r["info"] = f"Who has {tpa}? Tell {spa}" if op == 1 else f"{spa} is at {sha}"
            if spa == tpa: r["info"] = f"Gratuitous ARP for {spa}" + (" (Reply)" if op == 2 else "")
            if L is not None: L.append(("Address Resolution Protocol", [f"Opcode: {'request' if op == 1 else 'reply'} ({op})", f"Sender MAC: {sha}", f"Sender IP: {spa}", f"Target MAC: {tha}", f"Target IP: {tpa}"]))
            return r
        if et == 0x0800 and len(p) >= 20:
            ihl = (p[0] & 0x0F) * 4
            tot, ident, frag, ttl, proto = struct.unpack("!HHHBB", p[2:10])
            sip, dip = ip4_str(p[12:16]), ip4_str(p[16:20])
            r.update(proto="IPv4", sip=sip, dip=dip, src=sip, dst=dip)
            if L is not None: L.append(("Internet Protocol Version 4", [f"Header Length: {ihl} bytes", f"Total Length: {tot}", f"Identification: 0x{ident:04x}", f"Flags/Fragment: 0x{frag:04x}", f"TTL: {ttl}", f"Protocol: {proto}", f"Source: {sip}", f"Destination: {dip}"]))
            p = p[ihl:tot] if tot >= ihl else p[ihl:]
        elif et == 0x86DD and len(p) >= 40:
            plen, proto, hop = struct.unpack("!HBB", p[4:8])
            sip, dip = ip6_str(p[8:24]), ip6_str(p[24:40])
            r.update(proto="IPv6", sip=sip, dip=dip, src=sip, dst=dip)
            if L is not None: L.append(("Internet Protocol Version 6", [f"Payload Length: {plen}", f"Next Header: {proto}", f"Hop Limit: {hop}", f"Source: {sip}", f"Destination: {dip}"]))
            p = p[40:]
            while proto in (0, 43, 60) and len(p) >= 8:
                proto, p = p[0], p[(p[1] + 1) * 8:]
        else:
            r["info"] = f"Ethertype 0x{et:04x}"
            return r
        if proto == 1 and len(p) >= 4:
            t, c = p[0], p[1]
            r.update(proto="ICMP", cat="icmp", info=ICMP_TYPES.get(t, f"Type {t}") + f" code={c}")
            if t in (0, 8) and len(p) >= 8:
                i, s = struct.unpack("!HH", p[4:8]); r["info"] = f"{ICMP_TYPES[t]} id=0x{i:04x}, seq={s}"
            if L is not None: L.append(("Internet Control Message Protocol", [f"Type: {t} ({ICMP_TYPES.get(t, '?')})", f"Code: {c}"]))
        elif proto == 58 and len(p) >= 4:
            t = p[0]
            r.update(proto="ICMPv6", cat="icmp", info=ICMP6_TYPES.get(t, f"Type {t}"))
            if t in (135, 136) and len(p) >= 24: r["info"] += f" for {ip6_str(p[8:24])}"
            if L is not None: L.append(("Internet Control Message Protocol v6", [f"Type: {t} ({ICMP6_TYPES.get(t, '?')})", f"Code: {p[1]}"]))
        elif proto == 6 and len(p) >= 20:
            sp, dp, seq, ack, offf, fl, win = struct.unpack("!HHIIBBH", p[:16])
            doff = (offf >> 4) * 4
            pay = p[doff:]
            flags = [n for i, n in enumerate(TCP_FLAGS) if fl & (1 << i)]
            r.update(proto="TCP", tr="tcp", sp=sp, dp=dp, flags=fl, cat="tcp")
            r["info"] = f"{sp} → {dp} [{', '.join(flags)}] Seq={seq} Ack={ack} Win={win} Len={len(pay)}"
            if L is not None: L.append(("Transmission Control Protocol", [f"Source Port: {sp}", f"Destination Port: {dp}", f"Sequence Number: {seq}", f"Acknowledgment Number: {ack}", f"Header Length: {doff}", f"Flags: 0x{fl:03x} ({', '.join(flags)})", f"Window: {win}", f"Payload: {len(pay)} bytes"]))
            app_layer(r, pay, sp, dp, L, "tcp")
        elif proto == 17 and len(p) >= 8:
            sp, dp, ul = struct.unpack("!HHH", p[:6])
            pay = p[8:]
            r.update(proto="UDP", tr="udp", sp=sp, dp=dp, cat="udp", info=f"{sp} → {dp} Len={len(pay)}")
            if L is not None: L.append(("User Datagram Protocol", [f"Source Port: {sp}", f"Destination Port: {dp}", f"Length: {ul}"]))
            app_layer(r, pay, sp, dp, L, "udp")
        else:
            r["info"] = f"IP protocol {proto}"
    except (IndexError, struct.error, ValueError) as e:
        r["info"] += " [Malformed]"
        if L is not None: L.append(("Malformed Packet", [str(e)]))
    if L is not None: r["layers"] = L
    return r


def app_layer(r, pay, sp, dp, L, tr):
    ports = (sp, dp)
    if tr == "udp" and (53 in ports or 5353 in ports or 5355 in ports) and len(pay) >= 12:
        tid, fl, qs, ans = parse_dns(pay)
        mdns = 5353 in ports
        r.update(proto="mDNS" if mdns else ("LLMNR" if 5355 in ports else "DNS"), cat="mdns" if mdns else "dns", dns=(qs, ans, bool(fl & 0x8000)))
        kind = "response" if fl & 0x8000 else "query"
        q = " ".join(f"{t} {n}" for n, t in qs[:2])
        a = " ".join(f"{t} {v}" for n, t, v in ans[:3])
        r["info"] = f"Standard {kind} 0x{tid:04x} {q} {a}".strip()
        if L is not None: L.append(("Domain Name System", [f"Transaction ID: 0x{tid:04x}", f"Flags: 0x{fl:04x} ({kind})"] + [f"Query: {n} type {t}" for n, t in qs] + [f"Answer: {n} {t} {v}" for n, t, v in ans]))
    elif tr == "udp" and (67 in ports or 68 in ports) and len(pay) >= 240 and pay[236:240] == b"\x63\x82\x53\x63":
        xid = struct.unpack("!I", pay[4:8])[0]
        ci, yi = ip4_str(pay[12:16]), ip4_str(pay[16:20])
        ch = mac_str(pay[28:34])
        opts, off = {}, 240
        while off < len(pay) and pay[off] != 255:
            if pay[off] == 0: off += 1; continue
            if off + 1 >= len(pay): break
            code, ln = pay[off], pay[off + 1]
            opts[code] = pay[off + 2:off + 2 + ln]; off += 2 + ln
        mt = DHCP_MSG.get(opts.get(53, b"\0")[0], "?")
        host = opts.get(12, b"").decode("utf-8", "replace") or None
        req = ip4_str(opts[50]) if len(opts.get(50, b"")) == 4 else None
        r.update(proto="DHCP", cat="dhcp", dhcp=(ch, host, req or (yi if yi != "0.0.0.0" else ci)))
        r["info"] = f"DHCP {mt} - Transaction ID 0x{xid:08x}" + (f" ({host})" if host else "")
        if L is not None: L.append(("Dynamic Host Configuration Protocol", [f"Message type: {mt}", f"Transaction ID: 0x{xid:08x}", f"Client MAC: {ch}", f"Client IP: {ci}", f"Your IP: {yi}"] + ([f"Host Name: {host}"] if host else []) + ([f"Requested IP: {req}"] if req else [])))
    elif tr == "tcp" and pay[:1] == b"\x16" and (sni := parse_sni(pay)):
        r.update(proto="TLS", cat="tls", sni=sni, info=f"Client Hello (SNI={sni})")
        if L is not None: L.append(("Transport Layer Security", ["Handshake: Client Hello", f"Server Name Indication: {sni}"]))
    elif tr == "tcp" and pay[:1] in (b"\x14", b"\x15", b"\x16", b"\x17") and pay[1:2] == b"\x03":
        r.update(proto="TLS", cat="tls", info={0x17: "Application Data", 0x16: "Handshake", 0x15: "Alert", 0x14: "Change Cipher Spec"}[pay[0]])
        if L is not None: L.append(("Transport Layer Security", [f"Record: {r['info']}", f"Length: {len(pay)}"]))
    elif tr == "tcp" and pay.split(b" ", 1)[0] in (b"GET", b"POST", b"HEAD", b"PUT", b"DELETE", b"OPTIONS", b"PATCH", b"CONNECT"):
        lines = pay.split(b"\r\n")
        line = lines[0][:200].decode("latin-1")
        host = next((ln[5:].strip().decode("latin-1") for ln in lines[1:20] if ln[:5].lower() == b"host:"), None)
        r.update(proto="HTTP", cat="http", info=line, http_host=host)
        if L is not None: L.append(("Hypertext Transfer Protocol", [line] + [ln.decode("latin-1", "replace") for ln in lines[1:12] if ln]))
    elif tr == "tcp" and pay[:5] == b"HTTP/":
        r.update(proto="HTTP", cat="http", info=pay.split(b"\r\n", 1)[0][:200].decode("latin-1"))
    elif tr == "udp" and 443 in ports:
        r.update(proto="QUIC", cat="stream", info=f"QUIC {'Long' if pay[:1] and pay[0] & 0x80 else 'Short'} Header, Len={len(pay)}")
    else:
        svc = PORTS.get(min(ports)) or PORTS.get(max(ports))
        if svc:
            r["proto"] = svc
            r["cat"] = {"SSH": "ssh", "HTTP": "http", "HTTPS": "tls", "SMB": "smb", "NETBIOS": "smb", "MQTT": "iot", "SSDP": "mdns",
                        "IPP": "iot", "JETDIRECT": "iot", "NTP": "dns", "PLEX": "stream", "RTSP": "stream"}.get(svc, r["cat"])
            if svc == "SSH" and pay[:4] == b"SSH-": r["info"] = pay.split(b"\r\n")[0][:80].decode("latin-1")
    if (r["cat"] in ("tcp", "udp")) and len(pay) > 1000: r["cat"] = "stream"


class Host:
    __slots__ = ("id", "mac", "ip", "ip6", "vendor", "vhint", "label", "names", "type", "services", "protos", "bin", "bout", "pkts",
                 "peers", "first", "last", "gw", "me", "alerts", "ver", "sec_bytes", "ewma", "bps", "pps", "sec_pkts", "syns")

    def __init__(s, mac, now):
        s.id = s.mac = mac
        s.ip = s.ip6 = s.label = None
        s.vendor, s.vhint = vendor_of(mac)
        s.names, s.services, s.protos, s.peers = set(), {}, collections.Counter(), collections.Counter()
        s.type, s.bin, s.bout, s.pkts, s.first, s.last = "unknown", 0, 0, 0, now, now
        s.gw = s.me = False
        s.alerts, s.ver, s.sec_bytes, s.ewma, s.bps, s.pps, s.sec_pkts = 0, 0, 0, 0.0, 0, 0, 0
        s.syns = collections.deque(maxlen=400)

    def guess(s):
        if s.gw: s.type = "router"; return
        txt = " ".join(s.names).lower() + " " + (s.label or "").lower()
        for t, words in TYPE_WORDS:
            if any(w in txt for w in words): s.type = t; return
        for port in s.services:
            if port in SERVICE_TYPE: s.type = SERVICE_TYPE[port]; return
        s.type = s.vhint if s.vhint and s.vhint != "router" else "unknown"

    def json(s, st):
        dom = s.protos.most_common(1)
        peers = [[st.peer_label(k), v] for k, v in s.peers.most_common(6)]
        return {"id": s.id, "mac": s.mac, "ip": s.ip, "ip6": s.ip6, "vendor": s.vendor, "label": s.label or s.ip or s.mac,
                "names": sorted(s.names)[:8], "type": s.type, "services": sorted(([p, n] for p, n in s.services.items()))[:12],
                "protos": dict(s.protos.most_common(8)), "dom": dom[0][0] if dom else "other", "bin": s.bin, "bout": s.bout,
                "pkts": s.pkts, "bps": s.bps, "pps": s.pps, "peers": peers, "first": s.first, "last": s.last, "gw": s.gw, "me": s.me,
                "alerts": s.alerts}


class State:
    def __init__(s, mode, iface="", gw_ip=None, gw_mac=None, my_mac=None, my_ip=None):
        s.lock = threading.Lock()
        s.mode, s.iface, s.gw_ip, s.gw_mac, s.my_mac, s.my_ip = mode, iface, gw_ip, gw_mac, my_mac, my_ip
        s.hosts, s.ext, s.ip_owner, s.dns = {}, {}, {}, {}
        s.ring = collections.deque(maxlen=20000)
        s.events = collections.deque(maxlen=300)
        s.n = s.ver = s.evn = 0
        s.total_bytes = s.total_pkts = s.sec_bytes = s.sec_pkts = 0
        s.hist = collections.deque([0] * 120, maxlen=120)
        s.protos = collections.Counter()
        s.start = time.time()
        s.bps = s.pps = 0
        s.cool = {}
        s.writer = None

    def bump(s, o):
        s.ver += 1
        o.ver = s.ver

    def event(s, kind, msg, host=None, severity="info"):
        s.evn += 1
        s.events.append({"id": s.evn, "t": time.time(), "kind": kind, "msg": msg, "host": host, "sev": severity})

    def alert(s, h, kind, msg):
        key = (h.id, kind)
        now = time.time()
        if now - s.cool.get(key, 0) < 12: return
        s.cool[key] = now
        h.alerts += 1
        s.bump(h)
        s.event(kind, msg, h.id, "alert")

    def peer_label(s, k):
        if k in s.hosts: return s.hosts[k].label or s.hosts[k].ip or k
        e = s.ext.get(k)
        return (e["label"] if e else k)

    def host(s, mac, now):
        h = s.hosts.get(mac)
        if h is None:
            h = s.hosts[mac] = Host(mac, now)
            h.gw = mac == s.gw_mac
            h.me = mac == s.my_mac
            if h.gw: h.ip, h.label = s.gw_ip, "GATEWAY"
            if h.me: h.ip = s.my_ip
            h.guess()
            s.event("new_host", f"NEW SIGNATURE DETECTED: {mac} ({h.vendor})", mac)
        return h

    def ext_node(s, ip, now, nbytes, hid):
        e = s.ext.get(ip)
        if e is None:
            if len(s.ext) >= 400:
                old = min(s.ext.values(), key=lambda x: x["last"]); del s.ext[old["ip"]]
            e = s.ext[ip] = {"ip": ip, "label": s.dns.get(ip, ip), "bytes": 0, "last": now, "hosts": set(), "ver": 0}
        e["bytes"] += nbytes; e["last"] = now; e["hosts"].add(hid)
        if e["label"] == ip and ip in s.dns: e["label"] = s.dns[ip]
        s.bump_d(e)
        return e

    def bump_d(s, e):
        s.ver += 1
        e["ver"] = s.ver

    def ingest(s, ts, frame):
        r = decode(frame)
        with s.lock:
            s.n += 1
            n, ln, now = s.n, len(frame), time.time()
            s.total_bytes += ln; s.total_pkts += 1; s.sec_bytes += ln; s.sec_pkts += 1
            s.protos[r["cat"]] += ln
            sm, dm = r.get("smac"), r.get("dmac")
            sh = dh = None
            if sm and sm != "00:00:00:00:00:00" and not int(sm[:2], 16) & 1:
                sh = s.host(sm, now)
            if dm and not int(dm[:2], 16) & 1 and dm != sm:
                dh = s.host(dm, now)
            sip, dip = r.get("sip"), r.get("dip")
            x, up = None, False
            if sip and dip:
                if not is_local_ip(dip): x, up = dip, True
                elif not is_local_ip(sip): x = sip
            for h, mine, other, isrc in ((sh, sip, dip, True), (dh, dip, sip, False)):
                if not h: continue
                h.pkts += 1; h.last = now; h.sec_bytes += ln; h.sec_pkts += 1
                h.protos[r["cat"]] += ln
                if isrc: h.bout += ln
                else: h.bin += ln
                if mine and is_local_ip(mine) and not h.gw and not mine.startswith(("224.", "239.", "255.", "ff")):
                    if ":" in mine: h.ip6 = h.ip6 or mine
                    elif mine != "0.0.0.0" and h.ip != mine:
                        h.ip = mine
                        s.ip_owner.setdefault(mine, h.id)
                other_h = dh if isrc else sh
                if x and not h.gw: h.peers[x] += ln
                elif other_h and other_h is not h: h.peers[other_h.id] += ln
                s.bump(h)
            if x:
                s.ext_node(x, now, ln, (sh if up else dh).id if (sh if up else dh) else None)
            s.analyse(r, sh, dh, now)
            summ = {"n": n, "t": ts, "s": r["src"], "d": r["dst"], "p": r["proto"], "l": ln, "i": r["info"], "sp": r["sp"], "dp": r["dp"],
                    "tr": r["tr"], "c": r["cat"], "sh": sh.id if sh else None, "dh": dh.id if dh else None, "x": x, "up": up}
            s.ring.append((n, ts, frame, summ))
            if s.writer: s.writer.write(ts, frame)

    def analyse(s, r, sh, dh, now):
        if "arp" in r:
            op, sha, spa, tha, tpa = r["arp"]
            if spa != "0.0.0.0":
                owner = s.ip_owner.get(spa)
                h = s.hosts.get(sha)
                if owner is None: s.ip_owner[spa] = sha
                elif owner != sha and h:
                    if spa == s.gw_ip: s.alert(h, "arp_spoof", f"CYBERPSYCHO ALERT: ARP SPOOFING — {sha} claims gateway {spa} (real {owner})")
                    else: s.alert(h, "dup_ip", f"CYBERPSYCHO ALERT: DUPLICATE IP / MAC CHANGE — {spa} now at {sha} (was {owner})")
                if h and not h.gw and h.ip is None: h.ip = spa
        if "dhcp" in r:
            ch, name, ip = r["dhcp"]
            h = s.hosts.get(ch)
            if h and name:
                h.names.add(name); h.label = name; h.guess(); s.bump(h)
                s.event("dhcp", f"DHCP hostname {name} → {ch}", ch)
            if h and ip and ip != "0.0.0.0" and not h.gw: h.ip = ip
        if "dns" in r:
            qs, ans, resp = r["dns"]
            for name, t, val in ans:
                if t in ("A", "AAAA"):
                    if r["proto"] == "mDNS" and sh and val in (sh.ip, sh.ip6) and name.endswith(".local"):
                        nm = name[:-6]
                        sh.names.add(nm)
                        if not sh.label or sh.label == sh.ip: sh.label = nm
                        sh.guess(); s.bump(sh)
                    elif not is_local_ip(val):
                        s.dns[val] = qs[0][0] if qs else name
                        if val in s.ext: s.ext[val]["label"] = s.dns[val]
        if r.get("sni") and not is_local_ip(r.get("dip", "")): s.dns[r["dip"]] = r["sni"]; e = s.ext.get(r["dip"]); e and e.update(label=r["sni"])
        if r.get("http_host") and not is_local_ip(r.get("dip", "")): s.dns.setdefault(r["dip"], r["http_host"])
        if r["tr"] == "tcp" and sh:
            fl = r["flags"]
            if fl & 0x12 == 0x12 and r["sp"] not in sh.services and len(sh.services) < 64:
                sh.services[r["sp"]] = PORTS.get(r["sp"], "tcp/%d" % r["sp"]); sh.guess()
            elif fl & 0x12 == 0x02:
                sh.syns.append((now, r["dip"], r["dp"]))
                recent = {(d, p) for t, d, p in sh.syns if now - t < 4}
                if len(recent) > 30:
                    tgt = collections.Counter(d for d, p in recent).most_common(1)[0][0]
                    s.alert(sh, "syn_scan", f"CYBERPSYCHO ALERT: SYN SCAN from {sh.label or sh.ip} → {tgt} ({len(recent)} ports / 4s)")
        elif r["tr"] == "udp" and sh and r["sp"] in PORTS and r["sp"] < r["dp"] and r["sp"] not in (68, 5353, 1900, 123, 137, 138):
            if r["sp"] not in sh.services and len(sh.services) < 64: sh.services[r["sp"]] = PORTS[r["sp"]]; sh.guess()

    def tick(s):
        with s.lock:
            s.bps, s.pps = s.sec_bytes, s.sec_pkts
            s.hist.append(s.sec_bytes)
            s.sec_bytes = s.sec_pkts = 0
            for h in s.hosts.values():
                b = h.sec_bytes
                if b > 500_000 and b > 6 * h.ewma + 1 and time.time() - h.first > 10:
                    s.alert(h, "bw_spike", f"CYBERPSYCHO ALERT: BANDWIDTH SPIKE on {h.label or h.ip} — {b / 1e6:.1f} MB/s")
                h.ewma = 0.9 * h.ewma + 0.1 * b if h.ewma else b
                if h.bps != b or h.pps != h.sec_pkts: s.bump(h)
                h.bps, h.pps, h.sec_bytes, h.sec_pkts = b, h.sec_pkts, 0, 0

    def stats(s):
        return {"mode": s.mode, "iface": s.iface, "uptime": time.time() - s.start, "bytes": s.total_bytes, "pkts": s.total_pkts,
                "bps": s.bps, "pps": s.pps, "hist": list(s.hist)[-60:], "protos": dict(s.protos.most_common(12)), "hosts": len(s.hosts),
                "gw": s.gw_mac, "me": s.my_mac, "ext": len(s.ext), "version": VERSION}

    def ext_json(s, e): return {"ip": e["ip"], "label": e["label"], "bytes": e["bytes"], "last": e["last"], "hosts": len(e["hosts"])}

    def top_ext(s, k=48): return sorted(s.ext.values(), key=lambda e: e["bytes"] * (1 if time.time() - e["last"] < 60 else 0.01), reverse=True)[:k]

    def snapshot(s):
        with s.lock:
            return {"stats": s.stats(), "hosts": [h.json(s) for h in s.hosts.values()], "ext": [s.ext_json(e) for e in s.top_ext()],
                    "packets": [x[3] for x in list(s.ring)[-400:]], "events": list(s.events)[-30:], "ver": s.ver,
                    "evn": s.evn, "n": s.n}

    def delta(s, ver, n, evn):
        with s.lock:
            hs = [h.json(s) for h in s.hosts.values() if h.ver > ver]
            top = s.top_ext()
            ex = [s.ext_json(e) for e in top if e["ver"] > ver]
            pk = []
            for rec in reversed(s.ring):
                if rec[0] <= n or len(pk) >= 60: break
                pk.append(rec[3])
            pk.reverse()
            ev = [e for e in s.events if e["id"] > evn]
            return {"stats": s.stats(), "hosts": hs, "ext": ex, "extkeep": [e["ip"] for e in top], "packets": pk, "events": ev,
                    "dropped": max(0, s.n - n - len(pk))}, s.ver, s.n, s.evn

    def packet(s, n):
        with s.lock:
            if not s.ring or n < s.ring[0][0] or n > s.ring[-1][0]: return None
            _, ts, frame, summ = s.ring[n - s.ring[0][0]]
        d = decode(frame, True)
        layers = [("Frame %d" % n, [f"Arrival Time: {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(ts))}.{int((ts % 1) * 1e6):06d}", f"Frame Length: {len(frame)} bytes"])] + d.get("layers", [])
        return {"summary": summ, "layers": layers, "hex": frame.hex()}

    def pcap_bytes(s):
        with s.lock:
            recs = [(ts, fr) for _, ts, fr, _ in s.ring]
        out = [struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1)]
        for ts, fr in recs:
            out.append(struct.pack("<IIII", int(ts), int((ts % 1) * 1e6), len(fr), len(fr)) + fr)
        return b"".join(out)


class PcapWriter:
    def __init__(s, path):
        s.f = open(path, "wb")
        s.f.write(struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, 1))

    def write(s, ts, fr):
        s.f.write(struct.pack("<IIII", int(ts), int((ts % 1) * 1e6), len(fr), len(fr)) + fr)
        s.f.flush()


def read_pcap(path, state, realtime=True):
    with open(path, "rb") as f:
        hdr = f.read(24)
        magic = hdr[:4]
        endian = {b"\xd4\xc3\xb2\xa1": "<", b"\xa1\xb2\xc3\xd4": ">", b"\x4d\x3c\xb2\xa1": "<", b"\xa1\xb2\x3c\x4d": ">"}.get(magic)
        if not endian: raise SystemExit("Unsupported capture format (pcapng is not supported: convert with `editcap -F pcap in.pcapng out.pcap`).")
        nano = magic in (b"\x4d\x3c\xb2\xa1", b"\xa1\xb2\x3c\x4d")
        link = struct.unpack(endian + "I", hdr[20:24])[0]
        if link != 1: raise SystemExit(f"Only Ethernet (linktype 1) captures are supported, got {link}.")
        prev, count = None, 0
        while len(ph := f.read(16)) == 16:
            sec, frac, incl, orig = struct.unpack(endian + "IIII", ph)
            data = f.read(incl)
            ts = sec + frac / (1e9 if nano else 1e6)
            if realtime and prev is not None: time.sleep(min(max(ts - prev, 0), 0.5))
            prev = ts
            state.ingest(time.time(), data)
            count += 1
    print(f"[netwatch] replay finished: {count} packets")


# ---------------------------------------------------------------- live capture helpers
def default_route():
    try:
        for line in open("/proc/net/route").read().splitlines()[1:]:
            f = line.split()
            if f[1] == "00000000" and int(f[3], 16) & 2:
                return f[0], socket.inet_ntoa(struct.pack("<I", int(f[2], 16)))
    except OSError:
        pass
    return None, None


def arp_lookup(ip):
    try:
        for line in open("/proc/net/arp").read().splitlines()[1:]:
            f = line.split()
            if f[0] == ip and f[3] != "00:00:00:00:00:00": return f[3].lower()
    except OSError:
        pass
    return None


def iface_info(iface):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    ip = None
    try:
        ip = socket.inet_ntoa(fcntl.ioctl(s.fileno(), 0x8915, struct.pack("256s", iface.encode()[:15]))[20:24])
    except OSError:
        pass
    try:
        mac = Path(f"/sys/class/net/{iface}/address").read_text().strip().lower()
    except OSError:
        mac = None
    return ip, mac


def drop_privileges():
    if os.geteuid() != 0: return
    uid, gid = int(os.environ.get("SUDO_UID", 65534)), int(os.environ.get("SUDO_GID", 65534))
    os.setgroups([])
    os.setgid(gid)
    os.setuid(uid)
    os.umask(0o077)
    if uid != 0 and os.environ.get("SUDO_USER"):
        os.environ["HOME"] = os.path.expanduser("~" + os.environ["SUDO_USER"])
    print(f"[netwatch] privileges dropped to uid={os.getuid()} gid={os.getgid()}")


def capture_loop(sock, state):
    while True:
        try:
            data, addr = sock.recvfrom(65535)
        except OSError:
            continue
        state.ingest(time.time(), data)


# ---------------------------------------------------------------- synthetic Night City LAN
def csum(b):
    if len(b) % 2: b += b"\0"
    t = sum(array.array("H", b))
    t = (t >> 16) + (t & 0xFFFF); t += t >> 16
    return socket.htons(~t & 0xFFFF)


def M(m): return bytes.fromhex(m.replace(":", ""))
def eth(d, s, et, p): return M(d) + M(s) + struct.pack("!H", et) + p


def ipv4(s, d, proto, p, ttl=64):
    h = struct.pack("!BBHHHBBH4s4s", 0x45, 0, 20 + len(p), random.getrandbits(16), 0x4000, ttl, proto, 0, socket.inet_aton(s), socket.inet_aton(d))
    return h[:10] + struct.pack("H", csum(h)) + h[12:] + p


def l4(s, d, proto, seg):
    ph = socket.inet_aton(s) + socket.inet_aton(d) + struct.pack("!BBH", 0, proto, len(seg))
    c = struct.pack("H", csum(ph + seg))
    return seg[:16] + c + seg[18:] if proto == 6 else seg[:6] + c + seg[8:]


def tcp(s, d, sp, dp, fl, pay=b"", seq=None, ack=0):
    seg = struct.pack("!HHIIBBHHH", sp, dp, seq if seq is not None else random.getrandbits(32), ack, 0x50, fl, 64240, 0, 0) + pay
    return ipv4(s, d, 6, l4(s, d, 6, seg))


def udp(s, d, sp, dp, pay):
    return ipv4(s, d, 17, l4(s, d, 17, struct.pack("!HHHH", sp, dp, 8 + len(pay), 0) + pay))


def dns_enc(name): return b"".join(bytes([len(x)]) + x.encode() for x in name.split(".") if x) + b"\0"


def dns_msg(tid, name, resp=False, ips=(), qtype=1, mdns=False):
    fl = (0x8400 if mdns else 0x8180) if resp else 0x0100
    p = struct.pack("!HHHHHH", tid, fl, 0 if mdns and resp else 1, len(ips), 0, 0)
    if not (mdns and resp): p += dns_enc(name) + struct.pack("!HH", qtype, 1)
    for ip in ips:
        p += (dns_enc(name) if mdns and resp else b"\xc0\x0c") + struct.pack("!HHIH", 1, 1, 120, 4) + socket.inet_aton(ip)
    return p


def client_hello(sni):
    s = sni.encode()
    ext = struct.pack("!HHHBH", 0, len(s) + 5, len(s) + 3, 0, len(s)) + s
    body = b"\x03\x03" + os.urandom(32) + b"\x00" + b"\x00\x04\x13\x01\x13\x02" + b"\x01\x00" + struct.pack("!H", len(ext)) + ext
    hs = b"\x01" + struct.pack("!I", len(body))[1:] + body
    return b"\x16\x03\x01" + struct.pack("!H", len(hs)) + hs


def dhcp_req(mac, host, ip):
    p = struct.pack("!BBBBIHH4s4s4s4s", 1, 1, 6, 0, random.getrandbits(32), 0, 0x8000, b"\0" * 4, b"\0" * 4, b"\0" * 4, b"\0" * 4)
    p += M(mac) + b"\0" * 10 + b"\0" * 192 + b"\x63\x82\x53\x63"
    hn = host.encode()
    p += b"\x35\x01\x03" + b"\x32\x04" + socket.inet_aton(ip) + b"\x0c" + bytes([len(hn)]) + hn + b"\xff"
    return p


def arp(op, smac, sip, tmac, tip):
    return struct.pack("!HHBBH", 1, 0x0800, 6, 4, op) + M(smac) + socket.inet_aton(sip) + M(tmac) + socket.inet_aton(tip)


SITES = [("www.youtube.com", "142.250.180.14"), ("github.com", "140.82.121.4"), ("cache.nixos.org", "151.101.2.217"),
         ("discord.com", "162.159.135.232"), ("open.spotify.com", "35.186.224.25"), ("www.reddit.com", "151.101.65.140"),
         ("news.ycombinator.com", "209.216.230.207"), ("api.openweathermap.org", "37.139.20.5"), ("www.wikipedia.org", "185.15.59.224"),
         ("mail.proton.me", "185.70.42.37"), ("steamcdn.akamaized.net", "23.52.171.14"), ("icloud.com", "17.253.144.10"),
         ("chat.signal.org", "76.223.92.165"), ("www.nightcity.news", "203.0.113.77")]
STREAM = [("video.edgerunners-cdn.net", "198.51.100.20"), ("rr3.googlevideo.com", "173.194.55.8")]


class Demo:
    GW = ("192.168.1.1", "20:e5:2a:0c:77:01", "netgear-gw", "router", "")
    ROSTER = [("192.168.1.42", "3c:a9:f4:42:00:01", "david-deck", "pc", "web ssh ping"),
              ("192.168.1.10", "00:11:32:aa:10:10", "nas-vault", "server", "srv"),
              ("192.168.1.11", "ac:1f:6b:11:11:11", "ripperdoc-srv", "server", "srv"),
              ("192.168.1.20", "a8:23:fe:20:20:20", "living-room-tv", "tv", "stream"),
              ("192.168.1.21", "f4:f5:d8:21:21:21", "chromecast-den", "tv", "stream"),
              ("192.168.1.30", "3c:d9:2b:30:30:30", "hp-laserjet", "printer", "mdns"),
              ("192.168.1.31", "64:eb:8c:31:31:31", "epson-et2850", "printer", "mdns"),
              ("192.168.1.50", "bc:d0:74:50:50:50", "rebecca-iphone", "phone", "web"),
              ("192.168.1.51", "3c:5a:b4:51:51:51", "kiwi-pixel", "phone", "web"),
              ("192.168.1.52", "5c:0a:5b:52:52:52", "maine-galaxy", "phone", "web stream"),
              ("192.168.1.53", "a4:83:e7:53:53:53", "pilar-ipad", "phone", "web stream"),
              ("192.168.1.60", "54:ee:75:60:60:60", "lucy-thinkpad", "pc", "web ssh"),
              ("192.168.1.61", "b8:ca:3a:61:61:61", "tanaka-desktop", "pc", "web smb print"),
              ("192.168.1.62", "04:d9:f5:62:62:62", "falco-rig", "pc", "web"),
              ("192.168.1.70", "24:0a:c4:70:70:70", "esp32-sensor", "iot", "mqtt"),
              ("192.168.1.71", "d8:1f:12:71:71:71", "smart-plug-01", "iot", "http"),
              ("192.168.1.72", "44:19:b6:72:72:72", "cam-door", "iot", "stream"),
              ("192.168.1.73", "dc:a6:32:73:73:73", "raspi-pihole", "iot", "mqtt"),
              ("192.168.1.74", "00:17:88:74:74:74", "hue-bridge", "iot", "mdns"),
              ("192.168.1.99", "9e:4d:13:99:66:6c", "", "unknown", "web")]

    def __init__(s, state, extra=0):
        s.st = state
        s.gw = s.GW
        s.roster = list(s.ROSTER)
        for i in range(extra):
            ip = f"192.168.{2 + i // 250}.{1 + i % 250}"
            s.roster.append((ip, "02:00:%02x:%02x:%02x:%02x" % (i >> 8, i & 255, random.randrange(256), random.randrange(256)),
                             f"node-{i:03d}", "iot", random.choice(["web", "mqtt", "stream", "mdns"])))
        s.active = []
        s.t0 = time.time()
        s.sched = []

    def emit(s, frame):
        s.st.ingest(time.time(), frame)

    def gmac(s): return s.gw[1]

    def web(s, h, site=None):
        ip, mac = h[0], h[1]
        name, ext = site or random.choice(SITES)
        tid = random.getrandbits(16)
        s.emit(eth(s.gmac(), mac, 0x0800, udp(ip, s.gw[0], random.randint(30000, 60000), 53, dns_msg(tid, name))))
        s.emit(eth(mac, s.gmac(), 0x0800, udp(s.gw[0], ip, 53, 53, dns_msg(tid, name, True, [ext]))))
        sp = random.randint(40000, 65000)
        s.emit(eth(s.gmac(), mac, 0x0800, tcp(ip, ext, sp, 443, 0x02)))
        s.emit(eth(mac, s.gmac(), 0x0800, tcp(ext, ip, 443, sp, 0x12)))
        s.emit(eth(s.gmac(), mac, 0x0800, tcp(ip, ext, sp, 443, 0x18, client_hello(name))))
        for _ in range(random.randint(3, 25)):
            s.emit(eth(mac, s.gmac(), 0x0800, tcp(ext, ip, 443, sp, 0x18, b"\x17\x03\x03\x05\x70" + os.urandom(random.randint(200, 1380)))))
        s.emit(eth(s.gmac(), mac, 0x0800, tcp(ip, ext, sp, 443, 0x11)))

    def step(s, dt):
        el = time.time() - s.t0
        want = min(len(s.roster), 1 + int(el / 1.2)) if el < 60 else len(s.roster)
        while len(s.active) < want:
            h = s.roster[len(s.active)]
            s.active.append(h)
            if h[2]: s.emit(eth("ff:ff:ff:ff:ff:ff", h[1], 0x0800, udp("0.0.0.0", "255.255.255.255", 68, 67, dhcp_req(h[1], h[2], h[0]))))
            s.emit(eth("ff:ff:ff:ff:ff:ff", h[1], 0x0806, arp(1, h[1], h[0], "00:00:00:00:00:00", s.gw[0])))
            s.emit(eth(h[1], s.gmac(), 0x0806, arp(2, s.gmac(), s.gw[0], h[1], h[0])))
            if "stream" in h[4]: s.web(h, STREAM[hash(h[0]) % 2])
        rnd = random.random
        hosts = s.active
        for h in hosts:
            prof = h[4]
            if "web" in prof and rnd() < 0.35 * dt: s.web(h)
            if "stream" in prof and rnd() < 18 * dt:
                name, ext = STREAM[hash(h[0]) % 2]
                for _ in range(2):
                    s.emit(eth(h[1], s.gmac(), 0x0800, udp(ext, h[0], 443, 50000 + hash(h[1]) % 9999, b"\x40" + os.urandom(1200))))
                if rnd() < 0.05: s.emit(eth(s.gmac(), h[1], 0x0800, udp(h[0], ext, 50000 + hash(h[1]) % 9999, 443, b"\x40" + os.urandom(60))))
            if "mqtt" in prof and rnd() < 0.8 * dt:
                s.emit(eth(s.gmac(), h[1], 0x0800, tcp(h[0], "52.28.14.201", 51883, 1883, 0x18, b"\x30\x1a\x00\x0asensors/t1{\"t\":21.4}")))
            if "http" in prof and rnd() < 0.3 * dt:
                s.emit(eth(s.gmac(), h[1], 0x0800, tcp(h[0], "47.254.10.3", 49152, 80, 0x18, b"GET /api/v1/status HTTP/1.1\r\nHost: iot.kangtao-cloud.cn\r\nUser-Agent: plug/2.1\r\n\r\n")))
            if "mdns" in prof and rnd() < 0.15 * dt or (h[2] and rnd() < 0.02 * dt):
                s.emit(eth("01:00:5e:00:00:fb", h[1], 0x0800, udp(h[0], "224.0.0.251", 5353, 5353, dns_msg(0, h[2] + ".local", True, [h[0]], mdns=True))))
            if "ping" in prof and rnd() < 0.5 * dt:
                seq = int(el) & 0xFFFF
                pl = struct.pack("!BBHHH", 8, 0, 0, 0x1337, seq) + b"netwatch" * 7
                pl = pl[:2] + struct.pack("H", csum(pl)) + pl[4:]
                s.emit(eth(s.gmac(), h[1], 0x0800, ipv4(h[0], "1.1.1.1", 1, pl)))
                s.emit(eth(h[1], s.gmac(), 0x0800, ipv4("1.1.1.1", h[0], 1, b"\x00" + pl[1:], 57)))
            if "ssh" in prof and rnd() < 3 * dt:
                srv = s.roster[2]
                s.emit(eth(srv[1], h[1], 0x0800, tcp(h[0], srv[0], 52022, 22, 0x18, os.urandom(random.choice((36, 52, 100))))))
                s.emit(eth(h[1], srv[1], 0x0800, tcp(srv[0], h[0], 22, 52022, 0x18, os.urandom(random.choice((36, 52, 300))))))
            if "smb" in prof and rnd() < 1.5 * dt:
                nas = s.roster[1]
                for _ in range(4): s.emit(eth(h[1], nas[1], 0x0800, tcp(nas[0], h[0], 445, 50445, 0x18, os.urandom(1400))))
            if "print" in prof and rnd() < 0.05 * dt:
                pr = s.roster[5]
                s.emit(eth(pr[1], h[1], 0x0800, tcp(h[0], pr[0], 50631, 631, 0x02)))
                s.emit(eth(h[1], pr[1], 0x0800, tcp(pr[0], h[0], 631, 50631, 0x12)))
                for _ in range(8): s.emit(eth(pr[1], h[1], 0x0800, tcp(h[0], pr[0], 50631, 631, 0x18, os.urandom(1200))))
        if hosts and rnd() < 1.5 * dt:
            h = random.choice(hosts)
            s.emit(eth("ff:ff:ff:ff:ff:ff", h[1], 0x0806, arp(1, h[1], h[0], "00:00:00:00:00:00", random.choice(hosts)[0])))
        if len(hosts) > 5 and rnd() < 0.2 * dt:
            h = random.choice(hosts)
            s.emit(eth("33:33:ff:00:00:01", h[1], 0x86DD, ipv6_ns(h[1])))
        # scripted incidents
        if len(hosts) >= 20:
            rogue, nas = s.roster[19], s.roster[1]
            phase = el % 75
            if 22 <= phase < 25 and rnd() < 0.9:
                for _ in range(int(60 * dt) + 1):
                    port = random.randint(1, 1024)
                    s.emit(eth(nas[1], rogue[1], 0x0800, tcp(rogue[0], nas[0], 61000, port, 0x02)))
                    s.emit(eth(rogue[1], nas[1], 0x0800, tcp(nas[0], rogue[0], port, 61000, 0x14)))
            if 45 <= phase < 45 + dt * 1.5:
                for _ in range(3): s.emit(eth("ff:ff:ff:ff:ff:ff", rogue[1], 0x0806, arp(2, rogue[1], s.gw[0], "ff:ff:ff:ff:ff:ff", s.gw[0])))
            if 60 <= phase < 63:
                tan = s.roster[12]
                for _ in range(int(500 * dt)): s.emit(eth(tan[1], nas[1], 0x0800, tcp(nas[0], tan[0], 445, 50446, 0x18, os.urandom(1400))))

    def run(s):
        s.emit(eth("ff:ff:ff:ff:ff:ff", s.gw[1], 0x0806, arp(2, s.gw[1], s.gw[0], "ff:ff:ff:ff:ff:ff", s.gw[0])))
        last = time.time()
        while True:
            time.sleep(0.04)
            now = time.time()
            s.step(min(now - last, 0.2))
            last = now


def ipv6_ns(mac):
    b = M(mac)
    src = bytes.fromhex("fe80000000000000") + bytes([b[0] ^ 2]) + b[1:3] + b"\xff\xfe" + b[3:]
    dst = bytes.fromhex("ff0200000000000000000001ff000001")
    body = struct.pack("!BBHI", 135, 0, 0, 0) + bytes.fromhex("fe800000000000000000000000000001") + b"\x01\x01" + b
    return struct.pack("!IHBB", 0x60000000, len(body), 58, 255) + src + dst + body


# ---------------------------------------------------------------- HTTP server
class Handler(BaseHTTPRequestHandler):
    state: State = None
    server_version = "netwatch/" + VERSION

    def log_message(self, *a): pass

    def headers_common(self, ctype, length=None):
        self.send_header("Content-Type", ctype)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'")
        if length is not None: self.send_header("Content-Length", str(length))

    def send(self, code, body, ctype="application/json", extra=()):
        self.send_response(code)
        self.headers_common(ctype, len(body))
        self.send_header("Cache-Control", "no-store")
        for k, v in extra: self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def jsend(self, obj): self.send(200, json.dumps(obj, separators=(",", ":")).encode())

    def do_GET(self):
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]")
        if host not in ("127.0.0.1", "localhost", "::1"):
            return self.send(403, b"forbidden host", "text/plain")
        u = urlparse(self.path)
        path, q = u.path, parse_qs(u.query)
        st = self.state
        try:
            if path == "/api/snapshot": return self.jsend(st.snapshot())
            if path == "/api/packets":
                since = int(q.get("since", ["0"])[0]); lim = min(int(q.get("limit", ["500"])[0]), 5000)
                with st.lock: rows = [r[3] for r in st.ring if r[0] > since][-lim:]
                return self.jsend(rows)
            if path.startswith("/api/packet/"):
                p = st.packet(int(path.rsplit("/", 1)[1]))
                return self.jsend(p) if p else self.send(404, b'{"error":"packet expired"}')
            if path == "/api/pcap":
                return self.send(200, st.pcap_bytes(), "application/vnd.tcpdump.pcap",
                                 [("Content-Disposition", f'attachment; filename="netwatch-{time.strftime("%Y%m%d-%H%M%S")}.pcap"')])
            if path == "/api/stream": return self.sse()
            return self.static(path)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except ValueError:
            self.send(400, b'{"error":"bad request"}')

    def static(self, path):
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        f = (WEB / rel).resolve()
        if not f.is_relative_to(WEB) or not f.is_file(): return self.send(404, b"not found", "text/plain")
        ctype = {".js": "text/javascript", ".css": "text/css", ".html": "text/html; charset=utf-8", ".woff2": "font/woff2",
                 ".svg": "image/svg+xml", ".json": "application/json"}.get(f.suffix, mimetypes.guess_type(f.name)[0] or "application/octet-stream")
        self.send(200, f.read_bytes(), ctype)

    def sse(self):
        self.send_response(200)
        self.headers_common("text/event-stream")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("X-Accel-Buffering", "no")
        self.send_header("Connection", "keep-alive")
        self.end_headers()
        st = self.state
        with st.lock: ver, n, evn = st.ver, st.n, st.evn
        self.wfile.write(b"retry: 2000\n\n")
        while True:
            msg, ver, n, evn = st.delta(ver, n, evn)
            self.wfile.write(b"data: " + json.dumps(msg, separators=(",", ":")).encode() + b"\n\n")
            self.wfile.flush()
            time.sleep(0.08)


def main():
    ap = argparse.ArgumentParser(description="NETWATCH // Night City network monitor (stdlib only). Fan project: monitor only networks you own or are authorised to monitor.")
    ap.add_argument("-i", "--iface", help="interface to capture on (default: default-route interface)")
    ap.add_argument("--port", type=int, default=8337, help="UI port on 127.0.0.1 (default 8337)")
    ap.add_argument("--read", metavar="FILE.pcap", help="replay a pcap file instead of live capture")
    ap.add_argument("--write", metavar="FILE.pcap", help="also write every captured frame to a pcap file")
    ap.add_argument("--demo", action="store_true", help="synthetic Night City LAN, no root needed")
    ap.add_argument("--demo-hosts", type=int, default=0, help=argparse.SUPPRESS)
    ap.add_argument("--no-browser", action="store_true", help="do not open a browser")
    a = ap.parse_args()
    if sys.version_info < (3, 11): sys.exit("netwatch needs Python 3.11+")

    sock = None
    if a.demo:
        g = Demo.GW
        st = State("demo", "nc-lan0", g[0], g[1], Demo.ROSTER[0][1], Demo.ROSTER[0][0])
    elif a.read:
        st = State("replay", Path(a.read).name)
    else:
        if os.geteuid() != 0:
            print("\n  NETWATCH needs root to open a raw AF_PACKET socket for live capture.\n\n"
                  "    ./run.sh                                   # uses sudo with the absolute python path\n"
                  "    sudo \"$(command -v python3)\" netwatch.py   # same thing by hand\n\n"
                  "  Privileges are dropped to your user right after the socket is opened.\n"
                  "  No root? Try:  python3 netwatch.py --demo   or   python3 netwatch.py --read capture.pcap\n")
            sys.exit(1)
        dev, gw_ip = default_route()
        iface = a.iface or dev
        if not iface: sys.exit("No default route found: pass the interface with -i IFACE")
        try:
            sock = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.ntohs(ETH_P_ALL))
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 8 << 20)
            sock.bind((iface, 0))
        except OSError as e:
            sys.exit(f"Cannot capture on {iface}: {e}")
        my_ip, my_mac = iface_info(iface)
        gw_mac = arp_lookup(gw_ip) if gw_ip and (a.iface is None or a.iface == dev) else None
        st = State("live", iface, gw_ip if gw_mac else None, gw_mac, my_mac, my_ip)
        print(f"[netwatch] capturing on {iface}  ip={my_ip} mac={my_mac}  gateway={gw_ip} ({gw_mac})")
    drop_privileges()
    if a.write: st.writer = PcapWriter(a.write)

    Handler.state = st
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    except OSError as e:
        sys.exit(f"Cannot bind 127.0.0.1:{a.port}: {e}")
    srv.daemon_threads = True

    def ticker():
        while True:
            time.sleep(1); st.tick()
    threading.Thread(target=ticker, daemon=True).start()
    if a.demo: threading.Thread(target=Demo(st, max(0, a.demo_hosts - 20)).run, daemon=True).start()
    elif a.read: threading.Thread(target=read_pcap, args=(a.read, st), daemon=True).start()
    else: threading.Thread(target=capture_loop, args=(sock, st), daemon=True).start()
    url = f"http://127.0.0.1:{a.port}/"
    print(f"[netwatch] {st.mode} mode — UI at {url}  (Ctrl+C to quit)")
    if not a.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n[netwatch] flatlined. bye, choom.")


if __name__ == "__main__":
    main()
