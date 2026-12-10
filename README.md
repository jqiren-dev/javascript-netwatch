# NETWATCH // Night City

A real-time LAN monitor with a procedural, cyberpunk-inspired 3D city interface. NETWATCH turns observed network traffic into hosts, protocol statistics, packet details, and visual alerts.

> Fan-made visual homage inspired by *Cyberpunk: Edgerunners*. The project is not affiliated with CD PROJEKT RED or Studio Trigger.
>
> **Use NETWATCH only on networks and devices you own or are explicitly authorised to monitor.**

## Features

- **Live LAN monitoring** through a Linux `AF_PACKET` raw socket.
- **3D network visualisation**: local devices appear as city buildings; external IPs appear as floating islands; packet activity is represented by animated traffic trails.
- **Device discovery and labelling** using MAC addresses, a small OUI vendor table, DHCP hostnames, mDNS names, and observed services.
- **Traffic statistics** including hosts, peers, protocols, packet counts, and bandwidth.
- **Packet inspector** with a packet list, display filters, a protocol-layer view, and a hexadecimal dump.
- **PCAP support** to replay classic Ethernet PCAP captures, export the in-memory packet buffer, or write captured frames to a file.
- **Heuristic alerts** for new hosts, duplicate IP/MAC changes, possible gateway ARP spoofing, SYN scans, and bandwidth spikes.
- **Offline frontend assets**: Three.js and the fonts used by the interface are bundled in `web/vendor/`.

NETWATCH uses a lightweight, hand-written packet decoder. It recognises Ethernet and VLAN frames; ARP; IPv4 and IPv6; ICMP/ICMPv6; TCP and UDP; DNS/mDNS; DHCP; TLS ClientHello SNI; HTTP request metadata; QUIC; and common service ports. It does not decrypt encrypted traffic or replace a full packet-analysis suite or a dedicated intrusion-detection system. Alerts are heuristics and should be investigated rather than treated as proof of an attack.

## Requirements

- Linux for live capture (the implementation uses Linux-specific interfaces such as `AF_PACKET`, `/proc`, and `/sys`).
- Python **3.11 or newer**. The included Nix environments use Python 3.13.
- A modern browser with **WebGL 2** for the 3D scene.
- Root privileges are needed only to open the raw socket for live capture. The application drops those privileges before starting its HTTP server.

**No third-party Python packages are required.** NETWATCH uses only the Python standard library. The frontend libraries and fonts it needs are already included in the repository, so there is no `requirements.txt` to install.

## Quick start

### NixOS / Nix

Clone the repository and enter its directory:

```bash
git clone https://github.com/<your-username>/netwatch-nixos.git
cd netwatch-nixos
```

Using the included `shell.nix`:

```bash
nix-shell
./run.sh
```

Or use the flake:

```bash
nix develop
./run.sh
```

The default command starts live capture on the interface associated with the default route. `run.sh` uses `sudo` for live capture while preserving the absolute path to the Python interpreter.

### Run without live capture

The demo and PCAP replay modes do not require root:

```bash
# Synthetic Night City network
python3 netwatch.py --demo

# Replay a classic Ethernet PCAP file
python3 netwatch.py --read capture.pcap
```

The flake also provides a demo app:

```bash
nix run .#demo
```

Once started, open <http://127.0.0.1:8337/> in your browser. The browser opens automatically unless `--no-browser` is supplied.

## Command-line options

| Option | Description |
|---|---|
| `-i`, `--iface IFACE` | Network interface to capture. By default, NETWATCH uses the interface associated with the default route. |
| `--port PORT` | HTTP UI port on `127.0.0.1` (default: `8337`). |
| `--read FILE.pcap` | Replay a classic PCAP file instead of capturing live traffic. |
| `--write FILE.pcap` | Save captured frames to a PCAP file as they are received. |
| `--demo` | Generate a synthetic LAN. No root privileges or physical network traffic are needed. |
| `--no-browser` | Do not open the browser automatically. |

Examples:

```bash
# Capture on a specific interface
./run.sh --iface enp3s0

# Start the UI on another local port
./run.sh --port 9000

# Capture live traffic and save it to a PCAP file
./run.sh --write capture.pcap

# Replay a capture without root
python3 netwatch.py --read capture.pcap --port 9000
```

### PCAP compatibility

PCAP replay supports classic PCAP files with Ethernet link type. **PCAPNG and non-Ethernet captures are not supported directly.** Convert a PCAPNG file with Wireshark's `editcap` utility before replaying it:

```bash
editcap -F pcap input.pcapng output.pcap
python3 netwatch.py --read output.pcap
```

## Interface guide

### The city

| Visual element | Meaning |
|---|---|
| Skyscrapers | Local LAN devices, identified primarily by MAC address. Building height reflects traffic volume; appearance hints at device type. |
| ARASAKA TOWER | The default gateway, when it can be identified. |
| Light trails | Observed packets moving between local devices and external destinations. |
| Floating islands | External IP addresses, labelled when a DNS, TLS SNI, or HTTP hostname is observed. |
| Yellow beam / YOU | The machine running NETWATCH, when its interface address is identified. |
| Alert effects | A host associated with a heuristic detection. |
| Dimmed building | A device with no recently observed traffic. |

Protocol colours are shown in the in-app legend. Device names and types are best-effort guesses based on available network metadata; they are not guaranteed identifications.

### Keyboard and mouse

| Key / action | Function |
|---|---|
| `P` | Toggle the packet list. |
| `F` or `/` | Focus the display-filter input. |
| `Space` | Pause or resume packet-list updates. |
| `B` | Toggle Braindance / cinematic camera mode. |
| Mouse drag / wheel | Orbit and zoom the camera. |
| `W`, `A`, `S`, `D` | Move the camera. |
| `E` / `C` | Move up / down. |
| `Shift` | Move faster. |
| Click a building | Focus the device and show its details. |
| `H` | Hide or show the HUD. |
| `M` | Toggle ambient audio. Audio is off by default. |
| `Q` | Cycle rendering quality. |
| `Esc` | Close the current detail or packet overlay. |

### Display-filter examples

The packet list supports Wireshark-style-inspired expressions (not the full Wireshark display-filter language):

```text
ip.addr == 192.168.1.10
tcp.port == 443
dns
!arp && frame.len > 1000
udp.port == 5353 || dhcp
youtube
```

Supported field names include `ip.addr`, `ip.src`, `ip.dst`, `eth.addr`, `tcp.port`, `udp.port`, `tcp.srcport`, `tcp.dstport`, `udp.srcport`, `udp.dstport`, `port`, `frame.len`, `frame.number`, and `proto`. Boolean operators `&&` / `and`, `||` / `or`, and `!` / `not` are supported, along with comparison operators. A plain word performs a free-text search over packet summary fields.

## How it works

1. In live mode, NETWATCH opens an `AF_PACKET` raw socket to receive Ethernet frames.
2. The capture process feeds frames to a Python packet decoder and network-state model.
3. A threaded HTTP server exposes the local UI and JSON/SSE endpoints on `127.0.0.1` only.
4. The browser consumes the event stream and renders the network using the bundled Three.js frontend.

For live capture, NETWATCH opens the raw socket with elevated privileges and then drops to the invoking user's UID/GID before starting the HTTP server. Demo and PCAP replay modes do not need raw-socket privileges.

## Project layout

```text
netwatch-nixos/
├── netwatch.py          # Capture, packet decoding, state, detections, and HTTP server
├── run.sh               # Launcher; uses sudo for live capture
├── shell.nix            # Nix development shell
├── flake.nix            # Nix flake and demo app
├── web/
│   ├── index.html       # Web interface
│   ├── app.js           # UI, packet list, filters, and event stream
│   ├── city.js          # Three.js city visualisation
│   ├── style.css        # Interface styling
│   └── vendor/          # Bundled Three.js modules and fonts
└── README.md
```

## Troubleshooting

- **“NETWATCH needs root”**: use `./run.sh` for live capture. Demo and PCAP replay can be run directly with Python.
- **No interface detected**: specify one explicitly, for example `./run.sh --iface enp3s0`.
- **No 3D scene / “NO WEBGL2”**: enable browser hardware acceleration and check that your browser and graphics driver support WebGL 2.
- **Few devices or packets appear on Wi-Fi**: without monitor mode, a Wi-Fi interface normally sees traffic addressed to the machine plus broadcast/multicast traffic. This is expected behaviour.
- **PCAPNG replay fails**: convert the file to classic Ethernet PCAP with `editcap -F pcap` first.

## Privacy and security notes

- Capture only traffic you are authorised to inspect and follow the laws and policies that apply to your network.
- The web interface binds to `127.0.0.1`; it is intended for local use and is not exposed as a LAN service.
- Packet data may contain sensitive information. The packet buffer is kept in memory, while `--write` and the PCAP export produce capture files. Store and share those files carefully.
- NETWATCH does not decrypt TLS or other encrypted application traffic. Hostnames and protocol details depend on what can be observed on the selected interface.
- Detection rules are heuristic. A displayed alert is an indicator to review, not a definitive security verdict.
