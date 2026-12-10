// Night City renderer: procedural geometry only (fan-made homage, no copyrighted assets).
import * as THREE from './vendor/three/three.module.js';
import { OrbitControls } from './vendor/three/addons/controls/OrbitControls.js';
import { EffectComposer } from './vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from './vendor/three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from './vendor/three/addons/postprocessing/OutputPass.js';
import { Reflector } from './vendor/three/addons/objects/Reflector.js';

export const CAT_COLORS = { tls: '#05d9e8', http: '#00ffc8', dns: '#f9f002', mdns: '#ffb000', dhcp: '#b7ff00', ssh: '#39ff88',
  stream: '#ff2a6d', smb: '#b537f2', iot: '#ff7a00', arp: '#e8e8ff', icmp: '#ff5e5e', tcp: '#4d7cff', udp: '#9d6bff', other: '#7a7aa0' };
const CELL = 26, TOWER_H = 150, NET_Y = 215;
const col = c => new THREE.Color(CAT_COLORS[c] || CAT_COLORS.other);
const hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967295; };

const BVERT = `varying vec3 vW; varying vec3 vN;
#include <fog_pars_vertex>
void main(){ mat4 m = modelMatrix;
#ifdef USE_INSTANCING
 m = modelMatrix * instanceMatrix;
#endif
 vec4 w = m * vec4(position,1.); vW = w.xyz; vN = normalize(mat3(m) * normal);
 vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`;
const BFRAG = `uniform vec3 uColor; uniform float uTime, uAct, uSeed, uBuild, uFade, uAlert, uTop, uSel, uWin;
varying vec3 vW; varying vec3 vN;
#include <fog_pars_fragment>
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
void main(){
 float top = uTop * uBuild;
 if (vW.y > top + 0.05) discard;
 vec3 V = normalize(cameraPosition - vW);
 float fres = pow(1. - abs(dot(V, vN)), 3.);
 vec3 c = vec3(0.010, 0.008, 0.028);
 float side = 1. - abs(vN.y);
 vec2 uv = abs(vN.x) > .5 ? vW.zy : vW.xy;
 vec2 cell = uv * vec2(1.3, 0.9); vec2 id = floor(cell); vec2 f = fract(cell);
 float win = step(.16, f.x) * step(f.x, .84) * step(.28, f.y) * step(f.y, .72);
 float r = h(id + uSeed);
 float lit = step(r, .08 + .55 * uAct) * uWin;
 float fl = .55 + .45 * sin(uTime * (2. + r * 25.) + r * 60.);
 vec3 wc = mix(vec3(1., .72, .38), uColor, step(.55, h(id * 1.7 + uSeed)));
 c += side * win * lit * fl * wc * (.25 + 1.1 * uAct);
 c += uColor * fres * (.75 + uSel * 2.);
 float band = step(.965, fract(vW.y * .045 + uSeed)); c += uColor * band * side * 1.4;
 float scan = smoothstep(1.5, 0., abs(vW.y - top)) * step(uBuild, .999);
 c += vec3(.2, 1., 1.) * scan * 4. + vec3(.0,.6,.7) * step(uBuild,.999) * step(.5, fract(vW.y * 2.)) * .25;
 float strobe = step(.5, fract(uTime * 7.));
 c = mix(c, vec3(1.6, .02, .06), uAlert * (.35 + .65 * strobe) * (.4 + fres));
 c *= uFade;
 gl_FragColor = vec4(c, 1.);
#include <fog_fragment>
}`;

function bmat(color, seed, extra = {}) {
  return new THREE.ShaderMaterial({ vertexShader: BVERT, fragmentShader: BFRAG, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uAct: { value: .2 },
      uSeed: { value: seed * 100 }, uBuild: { value: 1 }, uFade: { value: 1 }, uAlert: { value: 0 }, uTop: { value: 1e4 }, uSel: { value: 0 }, uWin: { value: 1 }, ...extra }]) });
}

function merge(parts) {
  const pos = [], nor = [];
  for (const [g, x, y, z] of parts) {
    const n = g.index ? g.toNonIndexed() : g;
    n.translate(x, y, z);
    pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
const B = (w, h, d, x = 0, y = 0, z = 0) => [new THREE.BoxGeometry(w, h, d), x, y + h / 2, z];
const SIL = {
  pc: () => merge([B(9, .62, 9), B(7, .26, 7, 0, .62), B(4.5, .12, 4.5, 0, .88)]),
  phone: () => merge([B(4.6, 1, 4.6), B(.35, .18, .35, 1, 1)]),
  tv: () => merge([B(11, .5, 6), B(6, .25, 5, -2, .5)]),
  iot: () => { const g = new THREE.CylinderGeometry(3.4, 3.8, 1, 6); return merge([[g, 0, .5, 0], B(1.2, .12, 1.2, 0, 1)]); },
  printer: () => merge([B(11, .7, 8), B(5, .3, 3, 2, .7)]),
  server: () => merge([B(10, .85, 5), B(5, 1, 10), B(10.5, .04, 10.5, 0, .5)]),
  router: () => merge([B(6, 1, 6), B(.3, .25, .3, 2, 1), B(.3, .2, .3, -2, 1)]),
  unknown: () => merge([B(6.5, 1, 6.5)]),
};
const SILG = {};
const silGeom = t => SILG[t] ||= (() => { const g = SIL[t] ? SIL[t]() : SIL.unknown(); return { g, e: new THREE.EdgesGeometry(g, 30) }; })();

export function labelTexture(lines, color = '#05d9e8', w = 512, h = 160, big = 46) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const x = cv.getContext('2d');
  x.fillStyle = 'rgba(5,4,20,.55)'; x.strokeStyle = color; x.lineWidth = 4;
  x.beginPath(); x.moveTo(4, 4); x.lineTo(w - 30, 4); x.lineTo(w - 4, 30); x.lineTo(w - 4, h - 4); x.lineTo(30, h - 4); x.lineTo(4, h - 30); x.closePath(); x.fill(); x.stroke();
  x.fillStyle = color; x.shadowColor = color; x.shadowBlur = 14; x.textBaseline = 'middle';
  x.font = `700 ${big}px Orbitron, sans-serif`; x.fillText(fit(x, lines[0] || '', w - 40), 22, h * .38);
  x.font = `${Math.round(big * .6)}px "Share Tech Mono", monospace`; x.fillStyle = '#d1f7ff'; x.fillText(fit(x, lines[1] || '', w - 40), 22, h * .74);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function fit(x, s, w) { while (s.length > 3 && x.measureText(s).width > w) s = s.slice(0, -2); return s; }
function sprite(tex, sx, sy, add = false) {
  const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false });
  const s = new THREE.Sprite(m); s.scale.set(sx, sy, 1); return s;
}

export class City {
  constructor(canvas, onPick) {
    this.canvas = canvas; this.onPick = onPick;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, 1.25)); r.setSize(innerWidth, innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color('#06030f'); s.fog = new THREE.FogExp2('#0b0620', .0042);
    this.cam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, .5, 2500); this.cam.position.set(180, 90, 180);
    this.controls = new OrbitControls(this.cam, canvas); this.controls.target.set(0, 40, 0); this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * .495; this.controls.maxDistance = 700;
    this.buildings = new Map(); this.slots = []; this.islands = new Map(); this.time = 0; this.glitch = 0;
    this.mode = 'braindance'; this.quality = 1; this.fpsAcc = [0, 0]; this.lowFps = 0; this.highFps = 0;
    this.sky(); this.ground(); this.skyline(); this.tower(); this.rain(); this.pulses(); this.ripples(); this.post(); this.theNet();
    s.add(new THREE.HemisphereLight('#3a1a6a', '#05010a', .6));
    for (let i = 0; i < 60; i++) { const a = Math.random() * 6.28, rr = 60 + Math.random() * 200; this.slots.push(null); }
    this.slotPos = this.makeSlots();
    this.ray = new THREE.Raycaster();
    canvas.addEventListener('pointerdown', e => { this.down = [e.clientX, e.clientY]; if (this.mode === 'braindance') this.setMode('manual'); });
    canvas.addEventListener('pointerup', e => { if (this.down && Math.hypot(e.clientX - this.down[0], e.clientY - this.down[1]) < 5) this.pick(e); });
    canvas.addEventListener('wheel', () => this.mode === 'braindance' && this.setMode('manual'), { passive: true });
    addEventListener('resize', () => this.resize());
    this.keys = new Set();
    addEventListener('keydown', e => { if (e.target.tagName !== 'INPUT') this.keys.add(e.key.toLowerCase()); });
    addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    this.clock = new THREE.Clock();
    r.setAnimationLoop(() => this.frame());
  }
  setMode(m) { this.mode = m; this.onMode && this.onMode(m); }
  makeSlots() {
    const out = [];
    for (let i = -9; i <= 9; i++) for (let j = -9; j <= 9; j++) {
      if (Math.abs(i) <= 1 && Math.abs(j) <= 1) continue;
      out.push([i * CELL, j * CELL, Math.hypot(i, j) + hash(i + ',' + j) * .8]);
    }
    return out.sort((a, b) => a[2] - b[2]);
  }
  sky() {
    const g = new THREE.SphereGeometry(1800, 32, 16);
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `varying vec3 vP; uniform float uTime; float h(vec2 p){return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5);}
      void main(){ vec3 d = normalize(vP); float y = d.y;
        vec3 c = mix(vec3(.32,.05,.28), vec3(.03,.01,.09), smoothstep(-.02,.35,y));
        c = mix(c, vec3(.005,.004,.02), smoothstep(.3,.9,y));
        float cl = h(floor(d.xz*18.+uTime*.02)) * smoothstep(.05,.4,y) * .05; c += vec3(.4,.1,.5)*cl;
        c += vec3(.9,.2,.5) * pow(max(0.,1.-abs(y-.02)*9.),3.) * .35;
        gl_FragColor = vec4(c,1.); }` });
    this.skyMat = m; this.scene.add(new THREE.Mesh(g, m));
  }
  ground() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const x = cv.getContext('2d');
    x.fillStyle = 'rgba(10,8,18,0.86)'; x.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * .5})`; const r = 5 + Math.random() * 40; x.beginPath(); x.ellipse(Math.random() * 1024, Math.random() * 1024, r * 2, r, Math.random() * 3, 0, 7); x.fill(); }
    const px = 1024 / 20, road = px * .34;
    for (let k = 0; k <= 20; k++) {
      const p = k * px + px / 2;
      x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(p - road / 2, 0, road, 1024); x.fillRect(0, p - road / 2, 1024, road);
      x.fillStyle = 'rgba(249,240,2,.55)'; for (let d = 0; d < 1024; d += 12) { x.fillRect(p - .6, d, 1.2, 6); x.fillRect(d, p - .6, 6, 1.2); }
      x.fillStyle = 'rgba(5,217,232,.35)'; x.fillRect(p - road / 2, 0, 1, 1024); x.fillRect(p + road / 2, 0, 1, 1024); x.fillRect(0, p - road / 2, 1024, 1); x.fillRect(0, p + road / 2, 1024, 1);
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const size = CELL * 20;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    top.rotation.x = -Math.PI / 2; top.position.set(0, .05, 0); top.renderOrder = 1; this.scene.add(top);
    this.groundTop = top;
    const far = new THREE.Mesh(new THREE.RingGeometry(size * .7, 1600, 64), new THREE.MeshBasicMaterial({ color: '#07040e' }));
    far.rotation.x = -Math.PI / 2; far.position.y = -.05; this.scene.add(far);
    this.makeReflector(.4);
  }
  makeReflector(res) {
    if (this.mirror) { this.scene.remove(this.mirror); this.mirror.dispose(); this.mirror = null; }
    if (!res) return;
    this.mirror = new Reflector(new THREE.PlaneGeometry(CELL * 20, CELL * 20), { textureWidth: innerWidth * res, textureHeight: innerHeight * res, color: '#9a8cb0', clipBias: .003 });
    this.mirror.rotation.x = -Math.PI / 2; this.scene.add(this.mirror);
  }
  skyline() {
    const n = 420, g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, .5, 0);
    const m = bmat('#ff2a6d', .7, { uAct: { value: .35 } });
    const im = new THREE.InstancedMesh(g, m, n); const o = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = 290 + Math.random() * 420;
      o.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); o.rotation.y = Math.random() * 3;
      o.scale.set(14 + Math.random() * 26, 30 + Math.pow(Math.random(), 2) * 260, 14 + Math.random() * 26); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
    }
    this.skyMat2 = m; this.scene.add(im);
    const m2 = bmat('#05d9e8', .3, { uAct: { value: .25 } }); const im2 = new THREE.InstancedMesh(g, m2, 160);
    for (let i = 0; i < 160; i++) {
      const a = Math.random() * Math.PI * 2, r = 700 + Math.random() * 300;
      o.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); o.scale.set(30, 80 + Math.random() * 380, 30); o.updateMatrix(); im2.setMatrixAt(i, o.matrix);
    }
    this.skyMat3 = m2; this.scene.add(im2);
  }
  tower() {
    const T = this.towerG = new THREE.Group(); this.scene.add(T);
    const shape = w => { const s = new THREE.Shape(), c = w * .28; s.moveTo(-w + c, -w); s.lineTo(w - c, -w); s.lineTo(w, -w + c); s.lineTo(w, w - c); s.lineTo(w - c, w); s.lineTo(-w + c, w); s.lineTo(-w, w - c); s.lineTo(-w, -w + c); return s; };
    this.towerMat = bmat('#ff1e2d', .11, { uAct: { value: .4 } });
    const edge = new THREE.LineBasicMaterial({ color: new THREE.Color('#ff1e2d').multiplyScalar(2.2), toneMapped: false });
    let y = 0;
    for (const [w, h] of [[16, 70], [13, 45], [10, 25], [6, 10]]) {
      const g = new THREE.ExtrudeGeometry(shape(w), { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y, 0);
      T.add(new THREE.Mesh(g, this.towerMat)); T.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), edge)); y += h;
    }
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.4, 22, 4), new THREE.MeshBasicMaterial({ color: '#1a0204' })); spire.position.y = y + 11; T.add(spire);
    const stripM = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff1e2d').multiplyScalar(3), toneMapped: false });
    for (let i = 0; i < 4; i++) { const st = new THREE.Mesh(new THREE.BoxGeometry(.5, 70, .5), stripM); const a = i * Math.PI / 2 + Math.PI / 4; st.position.set(Math.cos(a) * 16.2, 35, Math.sin(a) * 16.2); T.add(st); }
    const em = document.createElement('canvas'); em.width = em.height = 512; const x = em.getContext('2d');
    x.strokeStyle = x.fillStyle = '#ff2030'; x.shadowColor = '#ff2030'; x.shadowBlur = 30; x.lineWidth = 26;
    x.beginPath(); x.arc(256, 256, 200, 0, 7); x.stroke(); x.lineWidth = 12; x.beginPath(); x.arc(256, 256, 150, 0, 7); x.stroke();
    x.beginPath(); x.moveTo(256, 96); x.lineTo(380, 330); x.lineTo(132, 330); x.closePath(); x.stroke();
    x.fillRect(236, 150, 40, 210);
    const emT = new THREE.CanvasTexture(em); emT.colorSpace = THREE.SRGBColorSpace;
    const emM = new THREE.MeshBasicMaterial({ map: emT, transparent: true, color: new THREE.Color(2.4, 2.4, 2.4), toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
    const sg = document.createElement('canvas'); sg.width = 256; sg.height = 1024; const y2 = sg.getContext('2d');
    y2.fillStyle = '#ff2030'; y2.shadowColor = '#ff2030'; y2.shadowBlur = 24; y2.textAlign = 'center';
    y2.font = '900 190px "Noto Sans JP", sans-serif'; y2.fillText('荒', 128, 230); y2.fillText('坂', 128, 450);
    y2.font = '900 50px Orbitron, sans-serif'; 'ARASAKA'.split('').forEach((ch, i) => y2.fillText(ch, 128, 560 + i * 64));
    const sgT = new THREE.CanvasTexture(sg); sgT.colorSpace = THREE.SRGBColorSpace;
    const sgM = new THREE.MeshBasicMaterial({ map: sgT, transparent: true, color: new THREE.Color(2.2, 2.2, 2.2), toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2, n = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      const e = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), emM); e.position.copy(n.clone().multiplyScalar(13.3)).setY(128); e.rotation.y = a; T.add(e);
      const s = new THREE.Mesh(new THREE.PlaneGeometry(9, 36), sgM); s.position.copy(n.clone().multiplyScalar(16.4)).setY(40); s.rotation.y = a; T.add(s);
    }
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 8), new THREE.MeshBasicMaterial({ color: '#ff1020', toneMapped: false }));
    this.beacon.position.y = y + 23; T.add(this.beacon);
    this.redLight = new THREE.PointLight("#ff1e2d", 300, 200, 1.8); this.redLight.position.y = y + 10; T.add(this.redLight);
    const beamG = new THREE.CylinderGeometry(.5, 9, 260, 24, 1, true); beamG.translate(0, 130, 0);
    const beamM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uC: { value: new THREE.Color('#ffd6f0') } }, vertexShader: 'varying float vY; void main(){ vY = position.y/260.; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float vY; uniform vec3 uC; void main(){ gl_FragColor = vec4(uC * pow(1.-vY, 3.) * .07, 1.); }' });
    this.beams = [];
    for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(beamG, beamM); b.position.y = y - 4; T.add(b); this.beams.push(b); }
  }
  rain() {
    const n = this.rainN = 9000, g = new THREE.BoxGeometry(.05, 2.6, .05);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() } },
      vertexShader: `uniform float uTime; uniform vec3 uCam; varying float vA;
        void main(){ vec3 o = instanceMatrix[3].xyz; float sp = 70. + fract(o.x*.37)*30.;
          o.y = mod(o.y - uTime*sp, 160.); o.x = uCam.x + mod(o.x - uCam.x + 110., 220.) - 110.; o.z = uCam.z + mod(o.z - uCam.z + 110., 220.) - 110.;
          vec3 p = position + o + vec3(uTime*0.,0.,0.); p.x += position.y*.12; vA = .5;
          gl_Position = projectionMatrix * viewMatrix * vec4(p,1.); }`,
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(.55,.75,1.,.22); }' });
    const im = this.rainMesh = new THREE.InstancedMesh(g, m, n); const o = new THREE.Object3D();
    for (let i = 0; i < n; i++) { o.position.set(Math.random() * 220, Math.random() * 160, Math.random() * 220); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }
    im.frustumCulled = false; this.rainMat = m; this.scene.add(im);
  }
  pulses() {
    const N = this.PN = 1400;
    const g = new THREE.BoxGeometry(1, 1, 1);
    this.pm = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ toneMapped: false, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), N);
    this.pm.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.pm.frustumCulled = false;
    this.pm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    this.plist = []; this.free = [...Array(N).keys()]; this.scene.add(this.pm);
    const o = new THREE.Object3D(); o.scale.set(0, 0, 0); o.updateMatrix(); for (let i = 0; i < N; i++) this.pm.setMatrixAt(i, o.matrix);
    this._o = o;
  }
  ripples() {
    this.rip = []; const g = new THREE.RingGeometry(.9, 1, 48); g.rotateX(-Math.PI / 2);
    for (let i = 0; i < 16; i++) { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); m.visible = false; this.scene.add(m); this.rip.push({ m, t: 1 }); }
  }
  theNet() {
    const s = sprite(labelTexture(['THE NET', 'beyond the blackwall'], '#ff2a6d', 512, 160, 60), 60, 19, true);
    s.position.set(0, NET_Y + 70, 0); this.scene.add(s);
    const g = new THREE.TorusGeometry(120, .35, 6, 128); g.rotateX(Math.PI / 2);
    this.netRing = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color('#05d9e8').multiplyScalar(1.6), toneMapped: false, transparent: true, opacity: .5 }));
    this.netRing.position.y = NET_Y; this.scene.add(this.netRing);
  }
  post() {
    const r = this.renderer;
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), .85, .45, .32); this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.fx = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGlitch: { value: 0 }, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uGlitch; uniform vec2 uRes; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.99,78.23))) * 43758.55); }
        void main(){ vec2 uv = vUv; float g = uGlitch;
          float band = step(1. - g * .35, h(vec2(floor(uv.y * 38.), floor(uTime * 24.))));
          uv.x += band * (h(vec2(uTime, floor(uv.y * 38.))) - .5) * .09 * g;
          vec2 d = uv - .5; float ab = .0025 + dot(d, d) * .012 + g * .012;
          vec3 c = vec3(texture2D(tDiffuse, uv + d * ab * 2.).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - d * ab * 2.).b);
          c *= .9 + .1 * sin(gl_FragCoord.y * 1.9);
          c += (h(uv * uRes + fract(uTime * 7.) * 91.) - .5) * .07;
          c *= smoothstep(1.05, .3, length(d * vec2(1.1, 1.3)));
          c = mix(c, c.bgr * vec3(1.3, .5, .9), band * g * .6);
          gl_FragColor = vec4(c, 1.); }` });
    this.composer.addPass(this.fx);
  }
  resize() {
    this.cam.aspect = innerWidth / innerHeight; this.cam.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight); this.composer.setSize(innerWidth, innerHeight);
    this.fx.uniforms.uRes.value.set(innerWidth, innerHeight);
    if (this.mirror) this.makeReflector([0, .3, .5][this.quality]);
  }
  setQuality(q) {
    this.quality = q;
    this.renderer.setPixelRatio([.6, Math.min(devicePixelRatio, 1), Math.min(devicePixelRatio, 1.6)][q]);
    this.resize(); this.makeReflector([0, .3, .5][q]);
    this.rainMesh.count = [2500, 6000, 9000][q];
    this.onQuality && this.onQuality(q);
  }
  // ---------------------------------------------------------------- hosts
  upsert(h) {
    let b = this.buildings.get(h.id);
    if (h.gw) { this.gwId = h.id; this.towerHost = h; return; }
    if (!b) {
      const slot = this.slotPos[this.buildings.size % this.slotPos.length];
      const seed = hash(h.id);
      b = { h, group: new THREE.Group(), born: this.time, build: 0, height: 10, target: 10, act: 0, alert: 0, type: null, ver: 0 };
      b.group.position.set(slot[0] + (seed - .5) * 4, 0, slot[1] + (hash(h.id + 'z') - .5) * 4);
      b.mat = bmat(CAT_COLORS[h.dom] || CAT_COLORS.other, seed); b.mat.uniforms.uBuild.value = 0;
      b.edgeMat = new THREE.LineBasicMaterial({ color: col(h.dom).multiplyScalar(1.8), toneMapped: false, transparent: true });
      this.scene.add(b.group); this.buildings.set(h.id, b);
      if (this.time > 3) this.glitch = Math.max(this.glitch, .6);
    }
    b.h = h;
    if (b.type !== h.type) {
      b.type = h.type; b.group.clear();
      const { g, e } = silGeom(h.type);
      b.mesh = new THREE.Mesh(g, b.mat); b.mesh.userData.id = h.id; b.edges = new THREE.LineSegments(e, b.edgeMat);
      b.body = new THREE.Group(); b.body.add(b.mesh, b.edges); b.group.add(b.body);
      if (h.type === 'tv' || hash(h.id + 'bb') > .7) this.billboard(b);
      b.labelKey = null;
    }
    const c = col(h.dom); b.mat.uniforms.uColor.value.lerp(c, .3); b.edgeMat.color.copy(b.mat.uniforms.uColor.value).multiplyScalar(1.8);
    const tot = h.bin + h.bout;
    b.target = h.me ? Math.max(14, 8 + 11 * Math.log10(1 + tot / 1500)) : Math.min(95, 8 + 11 * Math.log10(1 + tot / 1500));
    b.act = Math.min(1, Math.log10(1 + h.pps) / 2.2);
    const key = h.label + '|' + (h.ip || '') + h.me;
    if (b.labelKey !== key) {
      b.labelKey = key;
      if (b.label) { b.group.remove(b.label); b.label.material.map.dispose(); }
      b.label = sprite(labelTexture([h.label, h.ip || h.mac], h.me ? '#f9f002' : '#05d9e8'), 16, 5); b.group.add(b.label);
      if (h.me && !b.you) {
        b.you = sprite(labelTexture(['YOU', 'this machine'], '#f9f002', 256, 128, 64), 14, 7, true); b.group.add(b.you);
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(.4, .4, 400, 8, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color('#f9f002').multiplyScalar(1.5), transparent: true, opacity: .35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        beam.position.y = 200; b.group.add(beam);
      }
    }
  }
  billboard(b) {
    const m = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uC: { value: col(hash(b.h.id) > .5 ? 'stream' : 'tls') }, uS: { value: hash(b.h.id) * 10 } }, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 vUv; uniform float uTime, uS; uniform vec3 uC; void main(){ float t = uTime + uS;
        float s = step(.5, fract(vUv.y * 22. - t * .6)) * .35 + .65 * step(.5, fract(vUv.x * 3. + sin(t * .7) * 2.));
        float frame = step(vUv.x, .03) + step(.97, vUv.x) + step(vUv.y, .05) + step(.95, vUv.y);
        gl_FragColor = vec4(uC * (s * 1.3 + frame * 2.) * (.8 + .2 * sin(t * 13.)), 1.); }` });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); p.userData.bb = true; b.bb = p; b.bbMat = m; b.group.add(p);
  }
  fade(liveIds) { for (const [id, b] of this.buildings) b.silent = !liveIds.has(id); }
  alertHost(id, dur = 6) { const b = this.buildings.get(id); if (b) b.alert = dur; else if (id === this.gwId) this.towerAlert = dur; this.glitch = 1; }
  posOf(id, top = false) {
    if (!id || id === this.gwId) return new THREE.Vector3(0, top ? TOWER_H : 1, 0);
    const b = this.buildings.get(id); if (!b) return null;
    return b.group.position.clone().setY(top ? b.height + 1 : 1);
  }
  street(a, b) {
    const sx = v => Math.round(v / CELL - .5) * CELL + CELL / 2, lane = (Math.random() - .5) * 3, y = .7 + Math.random() * .4;
    const ax = sx(a.x) + lane, bz = sx(b.z) + lane;
    return [new THREE.Vector3(a.x, y, a.z), new THREE.Vector3(ax, y, a.z), new THREE.Vector3(ax, y, bz), new THREE.Vector3(b.x, y, bz), new THREE.Vector3(b.x, y, b.z)];
  }
  arc(a, b, lift) {
    const pts = [], m = a.clone().lerp(b, .5); m.y = Math.max(a.y, b.y) + lift;
    for (let i = 0; i <= 14; i++) { const t = i / 14, u = 1 - t; pts.push(new THREE.Vector3(u * u * a.x + 2 * u * t * m.x + t * t * b.x, u * u * a.y + 2 * u * t * m.y + t * t * b.y, u * u * a.z + 2 * u * t * m.z + t * t * b.z)); }
    return pts;
  }
  spawn(p) {
    if (!this.free.length) return;
    const c = col(p.c).multiplyScalar(2.2);
    let path;
    const src = this.posOf(p.sh), dst = this.posOf(p.dh);
    if (p.x) {
      const isl = this.island(p.x), local = p.up ? p.sh : p.dh, lp = this.posOf(local);
      if (!lp || !isl) return;
      const base = new THREE.Vector3(CELL * .5 + Math.random() * 2, 1, CELL * .5), tt = new THREE.Vector3(0, TOWER_H + 22, 0);
      path = [...this.street(lp, base), new THREE.Vector3(Math.random() * 4 - 2, 2, 17), new THREE.Vector3(0, TOWER_H - 10, 12), ...this.arc(tt, isl.g.position, 30).slice(0)];
      if (!p.up) path.reverse();
      isl.hit = 1;
    } else if (src && dst) {
      path = Math.random() < .35 ? this.arc(this.posOf(p.sh, true), this.posOf(p.dh, true), 25 + Math.random() * 30) : this.street(src, dst);
    } else if (src && !p.dh) { this.ripple(src, c); return; }
    else return;
    let len = 0; const seg = [0];
    for (let i = 1; i < path.length; i++) { len += path[i].distanceTo(path[i - 1]); seg.push(len); }
    const b = this.buildings.get(p.sh); if (b) b.flash = 1;
    const size = Math.min(1.6, .35 + Math.log10(p.l) * .3);
    this.plist.push({ i: this.free.pop(), path, seg, len, d: 0, v: (p.x ? 120 : 70) * (0.8 + Math.random() * .5), c, size, n: p.n });
  }
  ripple(pos, c) { const r = this.rip.find(r => r.t >= 1); if (!r) return; r.t = 0; r.m.position.copy(pos).setY(.3); r.m.material.color.copy(c); r.m.visible = true; }
  island(ip) { return this.islands.get(ip); }
  setIslands(list, keep) {
    for (const e of list) {
      let s = this.islands.get(e.ip);
      if (!s) {
        const a = hash(e.ip) * Math.PI * 2, r = 80 + hash(e.ip + 'r') * 150;
        const g = new THREE.Group(); g.position.set(Math.cos(a) * r, NET_Y + (hash(e.ip + 'y') - .5) * 60, Math.sin(a) * r);
        const hex = new THREE.Mesh(new THREE.CylinderGeometry(7, 5, 1.4, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color('#05d9e8').multiplyScalar(1.4), wireframe: true, toneMapped: false, transparent: true, opacity: .8 }));
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(2.4), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2a6d').multiplyScalar(2), toneMapped: false }));
        core.position.y = 4; g.add(hex, core);
        s = { g, core, hit: 0, label: null, text: null, phase: hash(e.ip) * 9 }; this.scene.add(g); this.islands.set(e.ip, s);
      }
      if (s.text !== e.label) {
        s.text = e.label; if (s.label) { s.g.remove(s.label); s.label.material.map.dispose(); }
        s.label = sprite(labelTexture([e.label, e.ip], '#ff2a6d'), 20, 6.2, true); s.label.position.y = 11; s.g.add(s.label);
      }
    }
    if (keep) for (const [ip, s] of this.islands) if (!keep.has(ip)) { this.scene.remove(s.g); s.label && s.label.material.map.dispose(); this.islands.delete(ip); }
  }
  highlight(ids) { for (const [id, b] of this.buildings) b.mat.uniforms.uSel.value = ids.includes(id) ? 1 : 0; this.hlTower = ids.includes(this.gwId); }
  focus(id) {
    const p = id === this.gwId ? new THREE.Vector3(0, 60, 0) : this.buildings.get(id)?.group.position; if (!p) return;
    const h = id === this.gwId ? 80 : this.buildings.get(id).height;
    this.swoop = { target: p.clone().setY(h * .6), pos: p.clone().add(new THREE.Vector3(28 + h * .3, h + 14, 28 + h * .3)) };
    this.setMode('manual');
  }
  pick(e) {
    const v = new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1);
    this.ray.setFromCamera(v, this.cam);
    const targets = [...this.buildings.values()].map(b => b.mesh).concat(this.towerG.children.filter(c => c.isMesh));
    const hit = this.ray.intersectObjects(targets, false)[0];
    if (!hit) return;
    const id = hit.object.userData.id || this.gwId; if (!id) return;
    this.focus(id); this.onPick && this.onPick(id);
  }
  // ---------------------------------------------------------------- frame
  frame() {
    const dt = Math.min(this.clock.getDelta(), .1); this.time += dt; const t = this.time;
    this.fpsAcc[0] += dt; this.fpsAcc[1]++;
    if (this.fpsAcc[0] > 3) {
      const fps = this.fpsAcc[1] / this.fpsAcc[0]; this.fps = fps; this.fpsAcc = [0, 0];
      if (this.autoQ !== false) {
        if (fps < 42 && this.quality > 0) this.setQuality(this.quality - 1);
        else if (fps > 58) { if (++this.highFps > 3 && this.quality < 2) { this.highFps = 0; this.setQuality(this.quality + 1); } } else this.highFps = 0;
      }
    }
    for (const m of [this.skyMat2, this.skyMat3, this.towerMat]) m.uniforms.uTime.value = t;
    this.skyMat.uniforms.uTime.value = t;
    this.rainMat.uniforms.uTime.value = t; this.rainMat.uniforms.uCam.value.copy(this.cam.position);
    const bps = this.stats ? this.stats.bps : 0, thr = Math.min(1, Math.log10(1 + bps) / 6.5);
    this.beacon.scale.setScalar(1 + thr * 1.5 + Math.sin(t * (3 + thr * 10)) * .4 * (0.3 + thr));
    this.redLight.intensity = 150 + 500 * thr * (.6 + .4 * Math.sin(t * 6));
    this.towerMat.uniforms.uAct.value = .25 + thr * .7;
    this.towerAlert = Math.max(0, (this.towerAlert || 0) - dt); this.towerMat.uniforms.uAlert.value = this.towerAlert > 0 ? 1 : 0;
    this.towerMat.uniforms.uSel.value = this.hlTower ? 1 : 0;
    this.beams.forEach((b, i) => { b.rotation.z = .55 + Math.sin(t * .3 + i) * .25; b.rotation.y = t * .25 + i * Math.PI / 2; });
    this.netRing.rotation.y = t * .05;
    for (const b of this.buildings.values()) {
      b.build = Math.min(1, b.build + dt / 2.2); b.height += (b.target - b.height) * Math.min(1, dt * 1.5);
      b.body.scale.y = b.height; const u = b.mat.uniforms;
      u.uTime.value = t; u.uBuild.value = b.build; u.uTop.value = b.height;
      b.flash = Math.max(0, (b.flash || 0) - dt * 2);
      u.uAct.value += (Math.min(1, b.act + b.flash * .4) - u.uAct.value) * Math.min(1, dt * 3);
      const fadeT = b.silent ? .22 : 1; u.uFade.value += (fadeT - u.uFade.value) * dt; b.edgeMat.opacity = u.uFade.value;
      b.alert = Math.max(0, b.alert - dt); u.uAlert.value = b.alert > 0 ? 1 : 0;
      b.label.position.y = b.height + 5 + Math.sin(t * 1.5 + b.born) * .4; b.label.material.opacity = b.build * u.uFade.value;
      if (b.you) b.you.position.y = b.height + 12 + Math.sin(t * 2) * .8;
      if (b.bb) { b.bbMat.uniforms.uTime.value = t; b.bb.scale.set(7, Math.max(4, b.height * .3), 1); b.bb.position.set(0, b.height * .55, 5.6); b.bb.visible = b.build > .9; }
    }
    for (const s of this.islands.values()) { s.g.position.y += Math.sin(t + s.phase) * .02; s.core.rotation.y += dt * (1 + s.hit * 6); s.hit = Math.max(0, s.hit - dt); s.core.scale.setScalar(1 + s.hit * .8); }
    const o = this._o, fw = new THREE.Vector3();
    for (let k = this.plist.length - 1; k >= 0; k--) {
      const p = this.plist[k]; p.d += p.v * dt;
      if (p.d >= p.len) { o.scale.set(0, 0, 0); o.updateMatrix(); this.pm.setMatrixAt(p.i, o.matrix); this.free.push(p.i); this.plist.splice(k, 1); continue; }
      let j = 1; while (p.seg[j] < p.d) j++;
      const a = p.path[j - 1], bb = p.path[j], f = (p.d - p.seg[j - 1]) / Math.max(1e-4, p.seg[j] - p.seg[j - 1]);
      o.position.lerpVectors(a, bb, f); fw.subVectors(bb, a).normalize(); o.lookAt(fw.add(o.position));
      o.scale.set(p.size * .6, p.size * .6, 3 + p.size * 4); o.updateMatrix(); this.pm.setMatrixAt(p.i, o.matrix); this.pm.setColorAt(p.i, p.c);
    }
    this.pm.instanceMatrix.needsUpdate = true; this.pm.instanceColor.needsUpdate = true;
    for (const r of this.rip) if (r.t < 1) { r.t += dt / 1.4; const s = 1 + r.t * 26; r.m.scale.set(s, 1, s); r.m.material.opacity = (1 - r.t) * 1.5; if (r.t >= 1) r.m.visible = false; }
    this.camera(dt, t);
    this.glitch = Math.max(0, this.glitch - dt * 1.2); this.fx.uniforms.uGlitch.value = this.glitch; this.fx.uniforms.uTime.value = t;
    this.composer.render(dt);
  }
  camera(dt, t) {
    const c = this.controls, k = 1 - Math.exp(-dt * 1.4);
    if (this.swoop) {
      this.cam.position.lerp(this.swoop.pos, k * 1.5); c.target.lerp(this.swoop.target, k * 1.5);
      if (this.cam.position.distanceTo(this.swoop.pos) < 1) this.swoop = null;
    } else if (this.mode === 'braindance') {
      const ph = (t % 48) / 48, a = t * .06;
      let pos, tgt;
      if (ph < .7) { const r = 175 + 55 * Math.sin(t * .11); pos = new THREE.Vector3(Math.cos(a) * r, 55 + 40 * Math.sin(t * .07), Math.sin(a) * r); tgt = new THREE.Vector3(0, 55, 0); }
      else { const u = (ph - .7) / .3, lane = CELL * 2.5; pos = new THREE.Vector3(lane, 9 + 5 * Math.sin(u * 6), -220 + u * 440).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.floor(t / 48) * 1.3); tgt = pos.clone().add(new THREE.Vector3(-lane * .6, 18, 60).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.floor(t / 48) * 1.3)); }
      this.cam.position.lerp(pos, k * .8); c.target.lerp(tgt, k * .8);
    } else if (this.keys.size) {
      const f = new THREE.Vector3(); this.cam.getWorldDirection(f); f.y = 0; f.normalize();
      const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)), m = new THREE.Vector3(), sp = (this.keys.has('shift') ? 160 : 60) * dt;
      if (this.keys.has('w')) m.add(f); if (this.keys.has('s')) m.sub(f); if (this.keys.has('d')) m.add(r); if (this.keys.has('a')) m.sub(r);
      if (this.keys.has('e')) m.y += 1; if (this.keys.has('c')) m.y -= 1;
      m.multiplyScalar(sp); this.cam.position.add(m); c.target.add(m);
    }
    c.update();
  }
}
