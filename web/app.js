// NETWATCH UI glue: data stream, HUD, Wireshark-style overlay. Packet-derived strings only ever go through textContent.
import { City, CAT_COLORS } from './city.js';

const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const fmtB = b => b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : b > 1e3 ? (b / 1e3).toFixed(1) + ' kB' : b + ' B';
const fmtT = t => new Date(t * 1000).toLocaleTimeString([], { hour12: false });
const hosts = new Map(); const ring = []; let stats = null, city = null, paused = false, filterFn = () => true, selected = null, detailId = null, t0 = null;

function hasWebGL2() { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } }

async function boot() {
  if (!hasWebGL2()) { $('nowebgl').classList.remove('hidden'); $('scene').classList.add('hidden'); }
  else {
    await Promise.all(['700 40px Orbitron', '400 20px "Share Tech Mono"', '900 40px "Noto Sans JP"'].map(f => document.fonts.load(f, '荒坂A').catch(() => 0)));
    city = new City($('scene'), id => showDetail(id));
    city.onMode = m => $('btnBraindance').classList.toggle('on', m === 'braindance');
    city.onQuality = q => { if (city.autoQ !== false) $('btnQuality').textContent = 'QUALITY AUTO ' + ['LOW', 'MID', 'HIGH'][q]; };
  }
  legend();
  const snap = await (await fetch('api/snapshot')).json();
  apply({ stats: snap.stats, hosts: snap.hosts, ext: snap.ext, extkeep: snap.ext.map(e => e.ip), events: [] }, true);
  for (const p of snap.packets) ring.push(p);
  connect();
  setInterval(renderHud, 500); setInterval(() => !paused && !$('packets').classList.contains('hidden') && renderPackets(), 250);
}

function connect() {
  const es = new EventSource('api/stream');
  es.onmessage = m => apply(JSON.parse(m.data));
  es.onerror = () => { $('status').textContent = 'SIGNAL LOST — reconnecting…'; };
}

function apply(d, initial = false) {
  stats = d.stats; if (city) city.stats = stats;
  for (const h of d.hosts) { hosts.set(h.id, h); city && city.upsert(h); }
  if (city && d.ext) city.setIslands(d.ext, new Set(d.extkeep));
  if (d.packets) {
    for (const p of d.packets) { ring.push(p); }
    if (ring.length > 6000) ring.splice(0, ring.length - 5000);
    if (city) { const k = Math.max(1, Math.ceil(d.packets.length / 14)); d.packets.forEach((p, i) => i % k === 0 && city.spawn(p)); }
  }
  for (const e of d.events || []) onEvent(e);
  if (detailId && hosts.has(detailId) && d.hosts.some(h => h.id === detailId)) showDetail(detailId, false);
}

function onEvent(e) {
  if (e.kind === 'new_host') { toast('NEW SIGNATURE DETECTED', e.msg.replace('NEW SIGNATURE DETECTED: ', '')); city && (city.glitch = Math.max(city.glitch, .5)); blip(880); }
  else if (e.sev === 'alert') {
    $('alertMsg').textContent = e.msg.replace('CYBERPSYCHO ALERT: ', ''); $('alert').classList.remove('hidden');
    clearTimeout(onEvent.tm); onEvent.tm = setTimeout(() => $('alert').classList.add('hidden'), 5000);
    city && city.alertHost(e.host); blip(220, .4);
  }
}

function toast(title, msg) {
  const t = el('div', title, 'toast'); t.append(el('small', msg)); $('toasts').append(t);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
  setTimeout(() => t.remove(), 4200);
}

function legend() {
  for (const [k, c] of Object.entries(CAT_COLORS)) { const s = el('span', k.toUpperCase()); s.style.setProperty('--c', c); $('legendItems').append(s); }
}

function renderHud() {
  if (!stats) return;
  const up = Math.floor(stats.uptime), live = new Set();
  const now = Date.now() / 1000;
  for (const h of hosts.values()) if (now - h.last < 45) live.add(h.id);
  city && city.fade(live);
  $('status').textContent = `MODE ${stats.mode.toUpperCase()}  IF ${stats.iface}\nHOSTS ${stats.hosts}  NET ${stats.ext}  UP ${Math.floor(up / 60)}m${up % 60}s\n${stats.pps} pkt/s  ${fmtB(stats.bps)}/s  TOTAL ${fmtB(stats.bytes)}` + (city && city.fps ? `  ${city.fps.toFixed(0)} FPS` : '');
  const top = [...hosts.values()].sort((a, b) => (b.bps - a.bps) || (b.bin + b.bout - a.bin - a.bout)).slice(0, 7), max = Math.max(1, ...top.map(h => h.bps));
  $('talkers').replaceChildren(...top.map(h => {
    const li = el('li'); li.append(el('span', (h.me ? '▶ ' : '') + h.label), el('span', fmtB(h.bps) + '/s'));
    const bar = el('i'); bar.style.width = (100 * h.bps / max) + '%'; li.append(bar);
    li.dataset.testid = 'talker-item'; li.onclick = () => { city && city.focus(h.id); showDetail(h.id); }; return li;
  }));
  const pr = Object.entries(stats.protos), tot = pr.reduce((a, [, v]) => a + v, 0) || 1;
  $('protos').replaceChildren(...pr.slice(0, 8).map(([k, v]) => {
    const d = el('div'); const b = el('b'); b.style.width = (100 * v / tot) + '%'; b.style.background = CAT_COLORS[k] || '#888'; b.style.boxShadow = `0 0 8px ${CAT_COLORS[k]}`;
    const w = el('span'); w.append(b); d.append(el('span', k.toUpperCase()), w, el('span', (100 * v / tot).toFixed(1) + '%')); return d;
  }));
  $('bwnow').textContent = fmtB(stats.bps) + '/s';
  const cv = $('spark'), x = cv.getContext('2d'), hs = stats.hist, m = Math.max(1, ...hs);
  x.clearRect(0, 0, cv.width, cv.height);
  const g = x.createLinearGradient(0, 0, 0, cv.height); g.addColorStop(0, 'rgba(255,42,109,.55)'); g.addColorStop(1, 'rgba(255,42,109,0)');
  x.beginPath(); hs.forEach((v, i) => x.lineTo(i / (hs.length - 1) * cv.width, cv.height - 4 - v / m * (cv.height - 10)));
  x.strokeStyle = '#05d9e8'; x.lineWidth = 2; x.shadowColor = '#05d9e8'; x.shadowBlur = 8; x.stroke();
  x.lineTo(cv.width, cv.height); x.lineTo(0, cv.height); x.fillStyle = g; x.shadowBlur = 0; x.fill();
}

function showDetail(id, open = true) {
  const h = hosts.get(id); if (!h) return; detailId = id;
  if (open) $('detail').classList.remove('hidden');
  $('dTitle').textContent = h.gw ? 'ARASAKA TOWER // ' + h.label : h.label;
  $('dType').textContent = (h.gw ? 'GATEWAY' : h.type.toUpperCase()) + (h.me ? ' // YOU' : '') + (h.alerts ? ` // ${h.alerts} ALERTS` : '');
  const rows = [['IP', h.ip || '—'], ['IPv6', h.ip6 || '—'], ['MAC', h.mac], ['VENDOR', h.vendor], ['NAMES', h.names.join(', ') || '—'],
    ['SERVICES', h.services.map(([p, n]) => `${p}/${n}`).join(' ') || '—'], ['PROTOCOLS', Object.entries(h.protos).map(([k, v]) => `${k}:${fmtB(v)}`).join(' ')],
    ['BYTES IN', fmtB(h.bin)], ['BYTES OUT', fmtB(h.bout)], ['RATE', `${h.pps} pkt/s  ${fmtB(h.bps)}/s`], ['PACKETS', String(h.pkts)],
    ['TOP PEERS', h.peers.map(([l, b]) => `${l} (${fmtB(b)})`).join('\n') || '—'], ['FIRST SEEN', fmtT(h.first)], ['LAST SEEN', fmtT(h.last)]];
  $('dList').replaceChildren(...rows.flatMap(([k, v]) => { const dd = el('dd', v); dd.style.whiteSpace = 'pre-line'; return [el('dt', k), dd]; }));
}

// ---------------------------------------------------------------- display filter
const PROTO_WORDS = new Set(['tcp', 'udp', 'arp', 'icmp', 'icmpv6', 'dns', 'mdns', 'tls', 'http', 'dhcp', 'quic', 'ssh', 'smb', 'ipv4', 'ipv6', 'mqtt', 'ntp', 'ssdp', 'ipp', 'llmnr']);
function compile(src) {
  const toks = [...src.matchAll(/\s*(\(|\)|&&|\|\||!=|==|>=|<=|>|<|!|"[^"]*"|[^\s()!=<>&|"]+)/g)].map(m => m[1]);
  let i = 0;
  const peek = () => toks[i], next = () => toks[i++];
  const orE = () => { let a = andE(); while (peek() === '||' || peek() === 'or') { next(); const b = andE(), l = a; a = p => l(p) || b(p); } return a; };
  const andE = () => { let a = notE(); while (peek() === '&&' || peek() === 'and') { next(); const b = notE(), l = a; a = p => l(p) && b(p); } return a; };
  const notE = () => { if (peek() === '!' || peek() === 'not') { next(); const a = notE(); return p => !a(p); } return atom(); };
  const atom = () => {
    const t = next(); if (t == null) throw Error('unexpected end');
    if (t === '(') { const e = orE(); if (next() !== ')') throw Error('missing )'); return e; }
    if (['==', '!=', '>', '<', '>=', '<='].includes(peek())) {
      const op = next(), v = (next() || '').replace(/^"|"$/g, ''); if (!v) throw Error('missing value');
      const get = field(t); const cmp = (x) => { const n = Number(v), xn = Number(x);
        switch (op) { case '==': return String(x) === v; case '!=': return String(x) !== v; case '>': return xn > n; case '<': return xn < n; case '>=': return xn >= n; default: return xn <= n; } };
      return op === '!=' ? p => get(p).every(cmp) : p => get(p).some(cmp);
    }
    if (t === 'contains') throw Error('bad contains');
    const w = t.replace(/^"|"$/g, '').toLowerCase();
    if (PROTO_WORDS.has(w)) return p => p.p.toLowerCase() === w || p.tr === w || p.c === w || (w === 'ipv4' && /^\d+\.\d+/.test(p.s)) || (w === 'ipv6' && p.s.includes(':') && p.s.length > 17);
    return p => (p.s + ' ' + p.d + ' ' + p.p + ' ' + p.i).toLowerCase().includes(w);
  };
  const field = f => ({
    'ip.addr': p => [p.s, p.d], 'ip.src': p => [p.s], 'ip.dst': p => [p.d], 'eth.addr': p => [p.s, p.d],
    'tcp.port': p => p.tr === 'tcp' ? [p.sp, p.dp] : [], 'udp.port': p => p.tr === 'udp' ? [p.sp, p.dp] : [], 'port': p => [p.sp, p.dp],
    'tcp.srcport': p => p.tr === 'tcp' ? [p.sp] : [], 'tcp.dstport': p => p.tr === 'tcp' ? [p.dp] : [], 'udp.srcport': p => p.tr === 'udp' ? [p.sp] : [], 'udp.dstport': p => p.tr === 'udp' ? [p.dp] : [],
    'frame.len': p => [p.l], 'frame.number': p => [p.n], 'proto': p => [p.p.toLowerCase()],
  }[f] || (() => { throw Error('unknown field ' + f); })());
  if (!toks.length) return () => true;
  const fn = orE(); if (i < toks.length) throw Error('trailing ' + toks[i]); return fn;
}
$('filter').addEventListener('input', e => {
  try { filterFn = compile(e.target.value.trim()); e.target.className = e.target.value.trim() ? 'good' : ''; } catch { e.target.className = 'bad'; }
  renderPackets();
});

function renderPackets() {
  const rows = []; let matched = 0;
  for (let k = ring.length - 1; k >= 0 && rows.length < 300; k--) { const p = ring[k]; if (filterFn(p)) { rows.push(p); matched++; } }
  rows.reverse();
  if (t0 == null && ring.length) t0 = ring[0].t;
  const box = $('prows'), stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
  box.replaceChildren(...rows.map(p => {
    const r = el('div', null, 'prow' + (selected === p.n ? ' sel' : '')); r.style.setProperty('--c', CAT_COLORS[p.c] || '#888');
    for (const v of [p.n, (p.t - t0).toFixed(3), p.s, p.d, p.p, p.l, p.i]) r.append(el('span', String(v)));
    r.onclick = () => openPacket(p); return r;
  }));
  if (stick) box.scrollTop = box.scrollHeight;
  $('pcount').textContent = `${rows.length} shown / ${ring.length} buffered${paused ? ' // PAUSED' : ''}`;
}

async function openPacket(p) {
  selected = p.n; renderPackets();
  const ids = [p.sh, p.dh].filter(Boolean); city && city.highlight(ids);
  const r = await fetch('api/packet/' + p.n); if (!r.ok) { $('ptree').textContent = 'Packet expired from ring buffer.'; return; }
  const d = await r.json();
  $('ptree').replaceChildren(...d.layers.map(([name, fields], i) => { const det = el('details'); det.open = i > 0; det.append(el('summary', name), ...fields.map(f => el('div', f))); return det; }));
  const hex = d.hex, lines = [];
  for (let o = 0; o < hex.length / 2; o += 16) {
    const bytes = []; for (let j = o; j < Math.min(o + 16, hex.length / 2); j++) bytes.push(parseInt(hex.substr(j * 2, 2), 16));
    lines.push(o.toString(16).padStart(4, '0') + '  ' + bytes.map(b => b.toString(16).padStart(2, '0')).join(' ').padEnd(48) + '  ' + bytes.map(b => b >= 32 && b < 127 ? String.fromCharCode(b) : '.').join(''));
  }
  $('phex').textContent = lines.join('\n');
}

// ---------------------------------------------------------------- audio (off by default)
let ac = null, master = null;
function toggleAudio() {
  if (!ac) {
    ac = new AudioContext(); master = ac.createGain(); master.gain.value = .0; master.connect(ac.destination);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180; lp.connect(master);
    for (const f of [55, 55.4, 82.4]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const g = ac.createGain(); g.gain.value = .08; o.connect(g).connect(lp); o.start(); }
    const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), ch = buf.getChannelData(0); for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    const n = ac.createBufferSource(); n.buffer = buf; n.loop = true; const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = .4;
    const ng = ac.createGain(); ng.gain.value = .12; n.connect(bp).connect(ng).connect(master); n.start();
  }
  const on = master.gain.value < .01; master.gain.setTargetAtTime(on ? .5 : 0, ac.currentTime, .3); if (on) ac.resume();
  $('btnAudio').textContent = on ? 'AUDIO ON [M]' : 'AUDIO OFF [M]'; $('btnAudio').classList.toggle('on', on);
}
function blip(f, len = .12) {
  if (!ac || master.gain.value < .01) return;
  const o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.value = .05; g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + len);
  o.connect(g).connect(master); o.start(); o.stop(ac.currentTime + len);
}

// ---------------------------------------------------------------- controls
const togglePackets = () => { $('packets').classList.toggle('hidden'); $('btnPackets').classList.toggle('on', !$('packets').classList.contains('hidden')); renderPackets(); };
const togglePause = () => { paused = !paused; $('btnPause').textContent = paused ? 'RESUME' : 'PAUSE'; $('btnPause').classList.toggle('on', paused); renderPackets(); };
const toggleBD = () => city && city.setMode(city.mode === 'braindance' ? 'manual' : 'braindance');
const cycleQ = () => { if (!city) return; const s = city.autoQ === false ? city.quality : -1, n = s + 1;
  if (n > 2) { city.autoQ = true; $('btnQuality').textContent = 'QUALITY AUTO'; } else { city.autoQ = false; city.setQuality(n); $('btnQuality').textContent = 'QUALITY ' + ['LOW', 'MID', 'HIGH'][n]; } };
$('btnPackets').onclick = togglePackets; $('pClose').onclick = togglePackets; $('btnPause').onclick = togglePause;
$('btnBraindance').onclick = toggleBD; $('btnAudio').onclick = toggleAudio; $('btnQuality').onclick = cycleQ;
$('detailClose').onclick = () => { $('detail').classList.add('hidden'); detailId = null; city && city.highlight([]); };
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') { if (e.key === 'Escape') e.target.blur(); return; }
  const k = e.key.toLowerCase();
  if (k === 'p') togglePackets(); else if (k === 'b') toggleBD(); else if (k === 'm') toggleAudio(); else if (k === 'q') cycleQ();
  else if (k === 'h') document.body.classList.toggle('nohud'); else if (k === ' ' && !$('packets').classList.contains('hidden')) { e.preventDefault(); togglePause(); }
  else if (k === 'f' || k === '/') { if ($('packets').classList.contains('hidden')) togglePackets(); e.preventDefault(); $('filter').focus(); }
  else if (k === 'escape') { $('detail').classList.add('hidden'); $('packets').classList.add('hidden'); $('btnPackets').classList.remove('on'); detailId = null; city && city.highlight([]); }
});
boot().catch(e => { console.warn(e); $('status').textContent = 'BOOT FAILURE: ' + e.message; });
