// Isometric Three.js stage: nodes on platforms, curved links, animated packets.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { KINDS } from './topics.js';

const S2 = Math.SQRT1_2;
const UP = new THREE.Vector3(0, 1, 0);
const TOWARD_VIEWER = new THREE.Vector3(S2, 0, S2);
const V_STRETCH = 1.3; // isometric squashes depth, so spread rows a bit
const toWorld = (u, v) => { v *= V_STRETCH; return new THREE.Vector3((u + v) * S2, 0, (v - u) * S2); };

export const FLOW_COLORS = {
  req: '#ee9a3f', res: '#6fb35c', push: '#a774d6', sync: '#3d8fdb', hs: '#2fae9c', miss: '#a39a90', fail: '#e2523f',
};

const THEMES = {
  light: { bg: '#f3ede2', grid: '#ddd2c1', ink: '#3a302a', platform: '#fcf8f0', focus: '#a5d585', edge: '#8a7d70' },
  dark:  { bg: '#1d1b19', grid: '#34302b', ink: '#0b0a09', platform: '#3a352f', focus: '#6fae52', edge: '#8d8378' },
};

const KIND_COLORS = {
  phone: '#3b3430', server: '#a9c6ea', cache: '#f4c96b', db: '#c9b6ec', queue: '#9fd9cc', cdn: '#a8d88f',
  push: '#f3a9bd', blob: '#bcc6d2', local: '#f6d58e', map: '#b5dc9a', worker: '#f5b384', module: '#9fd9cc',
};

const BEAT = 1.05, TRAVEL = 0.85, STAGGER = 0.16, TAIL = 1.6;

const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const backOut = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };

export function parseFlows(list = []) {
  const out = [];
  list.forEach((beat, bi) => {
    beat.split('|').forEach((s) => {
      const m = s.trim().match(/^(\w+)>(\w+):(\w+)(?:\*(\d+))?(?::(.*))?$/);
      if (!m) { console.warn('bad flow', s); return; }
      out.push({ from: m[1], to: m[2], kind: m[3], n: +(m[4] || 1), label: (m[5] || '').trim(), beat: bi });
    });
  });
  return out;
}

function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return new THREE.ShapeGeometry(s, 6);
}

export class Stage {
  constructor() {
    this.theme = THEMES.light;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = 'gl';

    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = 'labels';

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
    this.camDir = new THREE.Vector3(1, 1.05, 1).normalize();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, {
      enableDamping: true, dampingFactor: 0.08, screenSpacePanning: true,
      minZoom: 0.55, maxZoom: 3, minPolarAngle: 0.55, maxPolarAngle: 1.2,
      minAzimuthAngle: Math.PI / 4 - 0.7, maxAzimuthAngle: Math.PI / 4 + 0.7,
    });

    // toon ramp
    const ramp = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255, 200, 200, 200, 255, 255, 255, 255, 255]), 3, 1);
    ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.needsUpdate = true;
    this.ramp = ramp;

    this.hemi = new THREE.HemisphereLight(0xffffff, 0xe6d9c6, 1.5);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.7);
    this.sun.position.set(-6, 18, 10);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 60 });
    this.sun.shadow.radius = 4;
    this.sun.shadow.bias = -0.0008;
    this.scene.add(this.hemi, this.sun, this.sun.target);

    this.grid = new THREE.GridHelper(140, 140);
    this.grid.material.transparent = true; this.grid.material.opacity = 0.9;
    this.shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.ShadowMaterial({ opacity: 0.1 }));
    this.shadowPlane.rotation.x = -Math.PI / 2; this.shadowPlane.position.y = 0.002;
    this.shadowPlane.receiveShadow = true;
    this.scene.add(this.grid, this.shadowPlane);

    this.world = new THREE.Group();
    this.scene.add(this.world);

    this.outlineMats = [];
    this.inkThin = this.makeOutlineMat(0.03);
    this.inkMid = this.makeOutlineMat(0.05);

    this.nodes = {};
    this.flows = [];
    this.t = 0; this.paused = false;
    this.ray = new THREE.Raycaster(); this.pointer = new THREE.Vector2(); this.hover = null;
    this.onNodeClick = null;

    this.setTheme(false);
    this.bindPointer();
    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ── mounting & sizing ───────────────────────────────────────────
  mount(el, { zoom = true } = {}) {
    this.controls.enableZoom = zoom; // off on the home hero so the wheel scrolls the page
    if (this.host === el) return;
    this.host = el;
    el.appendChild(this.renderer.domElement);
    el.appendChild(this.labels.domElement);
    this.ro?.disconnect();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    this.resize();
  }
  resize() {
    if (!this.host) return;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    this.fit(true);
  }
  fit(keepZoom = false) {
    const ids = Object.keys(this.nodes);
    if (!ids.length || !this.host) return;
    const zoom = keepZoom ? this.camera.zoom : 1;
    const pts = [];
    ids.forEach((id) => {
      const p = this.nodes[id].pos;
      pts.push(p.clone(), p.clone().add(new THREE.Vector3(0, 2.4, 0)), p.clone().addScaledVector(TOWARD_VIEWER, 2.2));
      pts.push(p.clone().addScaledVector(new THREE.Vector3(1, 0, -1).normalize(), 1.8), p.clone().addScaledVector(new THREE.Vector3(-1, 0, 1).normalize(), 1.8));
    });
    const box = new THREE.Box3().setFromPoints(pts);
    const center = box.getCenter(new THREE.Vector3()); center.y = 0;
    this.camera.position.copy(center).addScaledVector(this.camDir, 60);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(center);
    this.camera.updateMatrixWorld();
    const inv = this.camera.matrixWorldInverse;
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    pts.forEach((p) => { const v = p.clone().applyMatrix4(inv); minx = Math.min(minx, v.x); maxx = Math.max(maxx, v.x); miny = Math.min(miny, v.y); maxy = Math.max(maxy, v.y); });
    const W = this.host.clientWidth, H = this.host.clientHeight, small = W < 640;
    miny -= small ? 0.2 : 1.1; maxy += small ? 0.2 : 0.5; // room for legend/controls overlay
    // make room for label widths so nothing is clipped at the stage edge
    const charPx = small ? 5.9 : 7.3, labH = small ? 16 : 24;
    const labs = ids.map((id) => {
      const n = this.nodes[id], d = n.def;
      const txt = d.label + (!small && d.sub ? `  ${d.sub}` : '');
      const v = n.pos.clone().add(n.label.position).applyMatrix4(inv);
      return { x: v.x, y: v.y, w: txt.length * charPx + (small ? 16 : 36) };
    });
    const aspect0 = W / H;
    for (let it = 0; it < 3; it++) {
      const hw0 = Math.max((maxx - minx) / 2, ((maxy - miny) / 2) * aspect0) * 1.08 + 0.4;
      const ppw = W / (2 * hw0), pad = 10 / ppw;
      labs.forEach((l) => {
        const half = l.w / 2 / ppw;
        minx = Math.min(minx, l.x - half - pad); maxx = Math.max(maxx, l.x + half + pad);
        miny = Math.min(miny, l.y - labH / ppw - pad); maxy = Math.max(maxy, l.y + labH / ppw + pad);
      });
    }
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const upv = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const shift = right.multiplyScalar((minx + maxx) / 2).add(upv.multiplyScalar((miny + maxy) / 2));
    center.add(shift);
    this.camera.position.add(shift);
    this.controls.target.copy(center);
    const aspect = this.host.clientWidth / this.host.clientHeight;
    const w = (maxx - minx) / 2, h = (maxy - miny) / 2;
    const hw = Math.max(w, h * aspect) * 1.02 + 0.2, hh = hw / aspect;
    Object.assign(this.camera, { left: -hw, right: hw, top: hh, bottom: -hh, zoom });
    this.camera.updateProjectionMatrix();
    this.sun.target.position.copy(center);
    this.sun.position.copy(center).add(new THREE.Vector3(-6, 18, 10));
    this.controls.update();
  }
  resetView() { this.fit(false); }

  setTheme(dark) {
    this.theme = dark ? THEMES.dark : THEMES.light;
    const th = this.theme;
    this.renderer.setClearColor(th.bg);
    this.grid.material.color.set(th.grid);
    this.grid.material.vertexColors = false;
    this.grid.material.needsUpdate = true;
    this.shadowPlane.material.opacity = dark ? 0.35 : 0.1;
    this.hemi.intensity = dark ? 1.0 : 1.5;
    this.outlineMats.forEach((m) => m.color.set(th.ink));
    Object.values(this.nodes).forEach((n) => { n.platformMat.color.set(th.platform); n.focusMat.color.set(th.focus); });
    this.edgeMat?.color.set(th.edge);
    this.phoneMats?.forEach((m) => m.color.set(dark ? '#7a6f66' : m.userData.light)); // dark body vanishes on the dark scene
    this.edgeActiveMat?.color.set(th.ink === '#0b0a09' ? '#d8cfc4' : th.ink);
  }

  // ── materials ───────────────────────────────────────────────────
  makeOutlineMat(thickness) {
    const m = new THREE.MeshBasicMaterial({ color: this.theme.ink, side: THREE.BackSide });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position + normal * ${thickness.toFixed(4)};`);
    };
    m.customProgramCacheKey = () => 'outline' + thickness;
    this.outlineMats.push(m);
    return m;
  }
  toon(color) { return new THREE.MeshToonMaterial({ color, gradientMap: this.ramp }); }
  mesh(geo, mat, outline = this.inkMid) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; m.receiveShadow = true;
    if (outline) m.add(new THREE.Mesh(geo, outline));
    return m;
  }

  // ── topic loading ───────────────────────────────────────────────
  clear() {
    Object.values(this.nodes).forEach((n) => n.label.element.remove());
    this.flows.forEach((f) => f.labelObj && f.labelObj.element.remove());
    const disposeTree = (o) => o.traverse((c) => {
      if (c.geometry) c.geometry.dispose();
      if (c.material && !this.outlineMats.includes(c.material)) (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => m.dispose());
    });
    disposeTree(this.world);
    this.world.clear();
    this.nodes = {}; this.flows = []; this.edges = null; this.phoneMats = [];
  }

  load(topic) {
    this.clear();
    this.topic = topic;
    this.parsed = topic.steps.map((s) => parseFlows(s.flows));
    const appear = {};
    topic.steps.forEach((s, i) => {
      const ids = new Set([...(s.focus || []), ...this.parsed[i].flatMap((f) => [f.from, f.to])]);
      ids.forEach((id) => { if (appear[id] === undefined) appear[id] = i; });
    });
    Object.entries(topic.nodes).forEach(([id, def]) => {
      const n = this.buildNode(id, def);
      n.appearAt = def.at ?? appear[id] ?? 0;
      this.nodes[id] = n;
      this.world.add(n.group);
    });
    this.edgeGroup = new THREE.Group();
    this.packetGroup = new THREE.Group();
    this.world.add(this.edgeGroup, this.packetGroup);
    this.edgeMat = new THREE.LineDashedMaterial({ color: this.theme.edge, dashSize: 0.22, gapSize: 0.18, transparent: true, opacity: 0.7 });
    this.edgeActiveMat = new THREE.MeshBasicMaterial({ color: this.theme.ink });
    this.setTheme(this.theme === THEMES.dark);
    this.step = -1;
    this.fit(false);
  }

  buildNode(id, def) {
    const kind = def.kind;
    const small = kind === 'local';
    const pw = small ? 1.7 : 2.3;
    const color = def.color || KIND_COLORS[kind] || '#ccc';
    const group = new THREE.Group();
    const pos = toWorld(def.u, def.v);
    group.position.copy(pos);

    const platformMat = this.toon(this.theme.platform);
    const platform = this.mesh(new RoundedBoxGeometry(pw, 0.3, pw, 3, 0.1), platformMat, this.inkThin);
    platform.position.y = 0.15;
    group.add(platform);

    const focusMat = new THREE.MeshBasicMaterial({ color: this.theme.focus, transparent: true, opacity: 0, depthWrite: false });
    const focus = new THREE.Mesh(roundedRect(pw + 0.9, pw + 0.9, 0.45), focusMat);
    focus.rotation.x = -Math.PI / 2; focus.position.y = 0.012;
    group.add(focus);

    const body = new THREE.Group();
    body.position.y = 0.3;
    group.add(body);
    const top = 0;
    let anchor = 1.35;
    const spin = [];

    const add = (m, y) => { m.position.y = y; body.add(m); return m; };
    if (kind === 'phone') {
      const ph = new THREE.Group();
      ph.rotation.order = 'YXZ'; ph.rotation.y = Math.PI / 4; ph.rotation.x = -0.2;
      const frameMat = this.toon(this.theme === THEMES.dark ? '#7a6f66' : color);
      frameMat.userData.light = color;
      (this.phoneMats ||= []).push(frameMat);
      const frame = this.mesh(new RoundedBoxGeometry(1.0, 1.75, 0.14, 4, 0.1), frameMat);
      ph.add(frame);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.56), new THREE.MeshBasicMaterial({ color: '#fffaf0' }));
      scr.position.z = 0.072; frame.add(scr);
      const accent = def.accent || '#cdbbe8';
      const blocks = [[0, 0.64, 0.86, 0.2, accent], [0, 0.3, 0.7, 0.34, '#f4c96b'], [0, -0.12, 0.7, 0.34, '#a9c6ea'], [0, -0.54, 0.7, 0.34, '#b5dc9a']];
      blocks.forEach(([x, y, w, h, c]) => {
        const b = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c }));
        b.position.set(x, y, 0.074); frame.add(b);
      });
      add(ph, 0.95);
      anchor = 1.6;
    } else if (kind === 'server' || kind === 'cache' || kind === 'worker') {
      const h = kind === 'cache' ? 0.8 : 1.05, r = kind === 'cache' ? 0.78 : 0.86;
      const prism = this.mesh(new THREE.CylinderGeometry(r, r, h, 6), this.toon(color));
      add(prism, top + h / 2);
      const dark = new THREE.Color(color).multiplyScalar(0.78);
      [0.32, 0.62].forEach((f) => { if (kind !== 'cache') { const band = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.012, r + 0.012, 0.05, 6), new THREE.MeshBasicMaterial({ color: dark })); add(band, top + h * f); } });
      if (kind === 'worker') {
        const gear = this.mesh(new THREE.TorusGeometry(0.42, 0.13, 8, 12), this.toon('#fbe0c6'), this.inkThin);
        gear.rotation.x = Math.PI / 2; add(gear, top + h + 0.12); spin.push([gear, 1.6, 'z']);
      }
      anchor = top + h + 0.6;
    } else if (kind === 'db' || kind === 'local') {
      const r = kind === 'local' ? 0.5 : 0.74, h = kind === 'local' ? 0.6 : 1.1;
      const cyl = this.mesh(new THREE.CylinderGeometry(r, r, h, 32), this.toon(color));
      add(cyl, top + h / 2);
      const dark = new THREE.Color(color).multiplyScalar(0.75);
      (kind === 'local' ? [0.5] : [0.36, 0.68]).forEach((f) => add(new THREE.Mesh(new THREE.TorusGeometry(r + 0.005, 0.025, 6, 40), new THREE.MeshBasicMaterial({ color: dark })), top + h * f).rotation.x = Math.PI / 2);
      anchor = top + h + 0.55;
    } else if (kind === 'queue') {
      const q = new THREE.Group(); q.rotation.y = Math.PI / 4;
      for (let i = 0; i < 4; i++) {
        const b = this.mesh(new RoundedBoxGeometry(0.34, 0.6, 0.85, 2, 0.06), this.toon(i === 3 ? '#e9f7f3' : color));
        b.position.set(-0.6 + i * 0.4, 0.3, 0); q.add(b);
      }
      add(q, top);
      anchor = 1.25;
    } else if (kind === 'cdn' || kind === 'push') {
      const stem = this.mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.8, 8), this.toon('#d8cdbd'), this.inkThin);
      add(stem, top + 0.4);
      const geo = kind === 'cdn' ? new THREE.IcosahedronGeometry(0.62, 0) : new THREE.OctahedronGeometry(0.62);
      const mat = this.toon(color); mat.flatShading = true;
      const gem = this.mesh(geo, mat);
      add(gem, top + 1.3); spin.push([gem, 0.6]);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.03, 6, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.7) }));
      ring.rotation.x = Math.PI / 2 - 0.35; add(ring, top + 1.3); spin.push([ring, -0.5, 'z']);
      anchor = top + 2.1;
    } else if (kind === 'blob') {
      const shades = [color, new THREE.Color(color).multiplyScalar(0.92).getStyle(), new THREE.Color(color).multiplyScalar(1.05).getStyle()];
      for (let i = 0; i < 3; i++) {
        const s = this.mesh(new RoundedBoxGeometry(1.4, 0.3, 1.4, 2, 0.08), this.toon(shades[i]));
        s.position.set(i === 1 ? 0.06 : 0, top + 0.15 + i * 0.34, i === 1 ? -0.05 : 0); s.rotation.y = i === 1 ? 0.12 : 0;
        body.add(s);
      }
      anchor = top + 1.6;
    } else if (kind === 'module') {
      const chip = this.mesh(new RoundedBoxGeometry(1.25, 0.55, 1.25, 3, 0.12), this.toon(color));
      add(chip, top + 0.275);
      const lid = this.mesh(new RoundedBoxGeometry(0.8, 0.14, 0.8, 2, 0.05), this.toon('#f4fbf9'), this.inkThin);
      add(lid, top + 0.6);
      const pin = new THREE.BoxGeometry(0.1, 0.12, 0.22), pinMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.6) });
      for (let i = -1; i <= 1; i++) for (const [x, z, r] of [[0.68, i * 0.35, 0], [-0.68, i * 0.35, 0], [i * 0.35, 0.68, 1], [i * 0.35, -0.68, 1]]) {
        const pm = new THREE.Mesh(pin, pinMat); pm.position.set(x, top + 0.2, z); pm.rotation.y = r * Math.PI / 2; body.add(pm);
      }
      anchor = top + 1.15;
    } else if (kind === 'map') {
      const tile = this.mesh(new RoundedBoxGeometry(1.8, 0.12, 1.8, 2, 0.05), this.toon(color));
      add(tile, top + 0.06);
      const lines = [];
      for (let i = -2; i <= 2; i++) { const o = i * 0.36; lines.push(-0.9, 0, o, 0.9, 0, o, o, 0, -0.9, o, 0, 0.9); }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
      const grid = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#7fae66' }));
      add(grid, top + 0.125);
      const pin = new THREE.Group();
      const head = this.mesh(new THREE.SphereGeometry(0.2, 16, 12), this.toon('#ef6b57'), this.inkThin); head.position.y = 0.62;
      const tip = this.mesh(new THREE.ConeGeometry(0.16, 0.45, 12), this.toon('#ef6b57'), this.inkThin); tip.rotation.x = Math.PI; tip.position.y = 0.32;
      pin.add(head, tip); pin.position.set(0.25, top + 0.1, 0.15); body.add(pin);
      anchor = top + 1.25;
    }

    // label
    const el = document.createElement('div');
    el.className = 'nlabel';
    el.innerHTML = `<span class="ic">${KINDS[kind]?.icon || '•'}</span><b>${def.label}</b>${def.sub ? `<i>${def.sub}</i>` : ''}`;
    el.addEventListener('click', (e) => { e.stopPropagation(); this.onNodeClick?.(id, def, e.clientX, e.clientY); });
    const label = new CSS2DObject(el);
    label.position.copy(TOWARD_VIEWER).multiplyScalar(pw / 2 + 0.45);
    group.add(label);

    group.traverse((o) => { o.userData.nodeId = id; });
    group.scale.setScalar(0.001); group.visible = false; label.visible = false;
    return { id, def, group, body, label, focus, focusMat, platformMat, pos, anchor, spin,
      shown: false, appearT: 0, bump: 0, lift: 0, focused: false };
  }

  anchorOf(id) { const n = this.nodes[id]; return n.pos.clone().setY(n.anchor + 0.3); }
  curve(a, b, side = 0) {
    const pa = this.anchorOf(a), pb = this.anchorOf(b);
    const d = pa.distanceTo(pb);
    const mid = pa.clone().lerp(pb, 0.5);
    mid.y += 0.6 + d * 0.11;
    if (side) mid.addScaledVector(new THREE.Vector3().subVectors(pb, pa).cross(UP).normalize(), side * 0.45);
    return new THREE.QuadraticBezierCurve3(pa, mid, pb);
  }

  // ── steps ───────────────────────────────────────────────────────
  setStep(i) {
    if (!this.topic) return;
    this.step = i;
    const step = this.topic.steps[i];
    const focus = new Set(step.focus || []);
    Object.values(this.nodes).forEach((n) => {
      const vis = n.appearAt <= i;
      if (vis && !n.shown) { n.appearT = 0; }
      n.shown = vis;
      n.focused = focus.has(n.id);
      n.label.element.classList.toggle('on', n.focused);
    });
    this.buildEdges(i);
    this.buildPackets(this.parsed[i]);
    this.t = 0;
  }

  buildEdges(i) {
    this.edgeGroup.children.forEach((c) => c.geometry.dispose());
    this.edgeGroup.clear();
    const seen = new Map();
    for (let s = 0; s <= i; s++) this.parsed[s].forEach((f) => {
      const k = [f.from, f.to].sort().join('|');
      if (!seen.has(k)) seen.set(k, { a: f.from, b: f.to, active: false });
      if (s === i) seen.get(k).active = true;
    });
    seen.forEach(({ a, b, active }) => {
      if (!this.nodes[a] || !this.nodes[b]) return;
      const c = this.curve(a, b, 0);
      if (active) {
        const tube = new THREE.Mesh(new THREE.TubeGeometry(c, 40, 0.028, 6), this.edgeActiveMat);
        this.edgeGroup.add(tube);
      } else {
        const g = new THREE.BufferGeometry().setFromPoints(c.getPoints(40));
        const line = new THREE.Line(g, this.edgeMat);
        line.computeLineDistances();
        this.edgeGroup.add(line);
      }
    });
  }

  buildPackets(flows) {
    this.flows.forEach((f) => { f.labelObj?.element.remove(); });
    this.packetGroup.traverse((c) => { c.geometry?.dispose(); if (c.material && !this.outlineMats.includes(c.material)) c.material.dispose(); });
    this.packetGroup.clear();
    this.flows = flows.filter((f) => this.nodes[f.from] && this.nodes[f.to]).map((f) => {
      const side = f.from < f.to ? 1 : -1;
      const curve = this.curve(f.from, f.to, side);
      const color = FLOW_COLORS[f.kind] || '#888';
      const packets = [];
      for (let k = 0; k < f.n; k++) {
        const grp = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), mat);
        ball.add(new THREE.Mesh(ball.geometry, this.inkThin));
        grp.add(ball);
        const trail = [0.5, 0.28].map((o, j) => {
          const t = new THREE.Mesh(new THREE.SphereGeometry(0.12 - j * 0.03, 10, 8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o }));
          this.packetGroup.add(t); return t;
        });
        grp.visible = false;
        this.packetGroup.add(grp);
        packets.push({ grp, ball, mat, trail, prev: -1 });
      }
      let labelObj = null;
      if (f.label) {
        const el = document.createElement('div');
        el.className = `flabel k-${f.kind}`;
        el.innerHTML = `<span class="fd" style="background:${color}"></span>${f.label}`;
        labelObj = new CSS2DObject(el);
        labelObj.position.copy(curve.getPoint(0.5)).add(new THREE.Vector3(0, 0.35, 0));
        labelObj.visible = false;
        this.packetGroup.add(labelObj);
      }
      return { ...f, curve, packets, labelObj, color };
    });
    this.period = this.flows.length ? (Math.max(...this.flows.map((f) => f.beat)) + 1) * BEAT + TAIL : 0;
  }

  replay() { this.t = 0; this.flows.forEach((f) => f.packets.forEach((p) => (p.prev = -1))); }
  setPaused(p) { this.paused = p; }

  // ── interaction ─────────────────────────────────────────────────
  bindPointer() {
    const el = this.renderer.domElement;
    const pick = (e) => {
      const r = el.getBoundingClientRect();
      this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.ray.setFromCamera(this.pointer, this.camera);
      const hits = this.ray.intersectObjects(Object.values(this.nodes).filter((n) => n.shown).map((n) => n.group), true);
      const h = hits.find((x) => x.object.userData.nodeId);
      return h ? h.object.userData.nodeId : null;
    };
    el.addEventListener('pointermove', (e) => { this.hover = pick(e); el.style.cursor = this.hover ? 'pointer' : 'grab'; });
    el.addEventListener('pointerleave', () => { this.hover = null; });
    let down = null;
    el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const id = pick(e);
      if (id) this.onNodeClick?.(id, this.nodes[id].def, e.clientX, e.clientY);
      else this.onNodeClick?.(null);
    });
  }

  // ── animation ───────────────────────────────────────────────────
  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const now = this.clock.elapsedTime;
    if (!this.host || document.hidden) return;
    this.controls.update();

    Object.values(this.nodes).forEach((n) => {
      if (n.shown) n.appearT = Math.min(1, n.appearT + dt / 0.55);
      else n.appearT = Math.max(0, n.appearT - dt / 0.25);
      const s = n.shown ? backOut(n.appearT) : n.appearT;
      n.group.scale.setScalar(Math.max(0.001, s));
      n.group.visible = s > 0.01;
      n.label.visible = n.shown && n.appearT > 0.5;
      n.bump = Math.max(0, n.bump - dt * 3);
      n.lift += ((this.hover === n.id ? 0.18 : 0) - n.lift) * Math.min(1, dt * 12);
      const bob = n.focused ? Math.sin(now * 2.2 + n.pos.x) * 0.05 + 0.05 : 0;
      n.body.position.y = 0.3 + bob + n.lift;
      n.body.scale.setScalar(1 + Math.sin(n.bump * Math.PI) * 0.12);
      n.focusMat.opacity = n.focused ? 0.45 + Math.sin(now * 3) * 0.15 : 0;
      n.spin.forEach(([o, sp, ax]) => { o.rotation[ax || 'y'] += dt * sp; });
    });

    if (this.period) {
      if (!this.paused) this.t += dt;
      const tt = this.t % this.period;
      const lastByPair = new Map();
      this.flows.forEach((f, fi) => {
        const start = f.beat * BEAT;
        f.packets.forEach((p, k) => {
          const local = (tt - start - k * STAGGER) / TRAVEL;
          const fail = f.kind === 'fail';
          const travelEnd = fail ? 0.5 : 1;
          const life = fail ? 0.9 : 1;
          const vis = local >= 0 && local <= life;
          p.grp.visible = vis;
          p.trail.forEach((t) => (t.visible = false));
          if (vis) {
            const prog = fail ? Math.min(local / 0.5, 1) * travelEnd : easeInOut(local);
            p.grp.position.copy(f.curve.getPoint(prog));
            if (fail && local > 0.5) {
              const b = (local - 0.5) / 0.4;
              p.grp.scale.setScalar(1 + b * 1.6); p.mat.opacity = 1 - b;
            } else {
              p.grp.scale.setScalar(1); p.mat.opacity = 1;
              p.trail.forEach((t, j) => {
                const tp = prog - (j + 1) * 0.045;
                if (tp > 0) { t.visible = true; t.position.copy(f.curve.getPoint(fail ? tp : tp)); }
              });
            }
          }
          if (!fail && p.prev < 1 && local >= 1 && p.prev >= 0) this.nodes[f.to].bump = 1;
          p.prev = local;
        });
        if (f.labelObj) {
          const started = tt >= start;
          if (started) {
            const key = [f.from, f.to].sort().join('|');
            lastByPair.set(key, fi);
          }
        }
      });
      const keep = new Set(lastByPair.values());
      this.flows.forEach((f, fi) => {
        if (!f.labelObj) return;
        const on = keep.has(fi) && tt < this.period - 0.25;
        f.labelObj.visible = true;
        f.labelObj.element.classList.toggle('show', on);
      });
    }

    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
    this.layoutLabels();
  }

  // Nudge labels apart and keep them inside the stage. Uses the CSS `translate`
  // property, which composes with the `transform` CSS2DRenderer writes each frame.
  layoutLabels() {
    const host = this.host.getBoundingClientRect();
    const W = host.width, H = host.height, gap = 3, edge = 4;
    const items = [];
    Object.values(this.nodes).forEach((n, i) => { if (n.label.visible) items.push({ el: n.label.element, node: true, i }); });
    this.flows.forEach((f, i) => { if (f.labelObj?.element.classList.contains('show')) items.push({ el: f.labelObj.element, node: false, i: 1000 + i }); });
    this.flows.forEach((f) => { if (f.labelObj && !f.labelObj.element.classList.contains('show') && f.labelObj.element._off) { f.labelObj.element._off = f.labelObj.element._tgt = null; f.labelObj.element.style.translate = ''; } });
    for (const it of items) {
      const r = it.el.getBoundingClientRect(), o = it.el._off || { x: 0, y: 0 };
      Object.assign(it, { o, x: r.left - host.left - o.x, y: r.top - host.top - o.y, w: r.width, h: r.height });
    }
    const placed = [];
    // overlap area (with a gap), ignoring the last pixel so sub-pixel jitter can't flip a decision
    const hits = (x, y, w, h) => placed.reduce((a, p) => a + Math.max(0, Math.min(x + w, p.x + p.w) + gap - Math.max(x, p.x) - 1) * Math.max(0, Math.min(y + h, p.y + p.h) + gap - Math.max(y, p.y) - 1), 0);
    const clampX = (x, w) => Math.min(Math.max(x, edge), Math.max(edge, W - edge - w));
    const clampY = (y, h) => Math.min(Math.max(y, edge), Math.max(edge, H - edge - h));
    items.sort((a, b) => a.i - b.i); // fixed order, so labels never trade places between frames
    for (const it of items) {
      const step = it.h + gap + 2, maxK = it.node ? 2 : 3;
      const cands = [[0, 0]];
      for (let k = 1; k <= maxK; k++) cands.push([0, k * step], [0, -k * step], [k * it.w * 0.35, 0], [-k * it.w * 0.35, 0]);
      // stick with last frame's choice unless it now collides; avoids flip-flopping between ties
      const prev = it.el._tgt;
      if (prev) cands.unshift([prev.x, prev.y]);
      let best = null;
      for (const [dx, dy] of cands) {
        const x = clampX(it.x + dx, it.w), y = clampY(it.y + dy, it.h);
        const sticky = prev && dx === prev.x && dy === prev.y ? -6 : 0;
        const cost = hits(x, y, it.w, it.h) * 100 + Math.hypot(x - it.x, y - it.y) + sticky;
        if (!best || cost < best.cost) best = { x, y, cost, dx, dy };
      }
      it.el._tgt = { x: best.dx, y: best.dy };
      placed.push({ x: best.x, y: best.y, w: it.w, h: it.h });
      const tx = best.x - it.x, ty = best.y - it.y;
      const nx = it.o.x + (tx - it.o.x) * 0.35, ny = it.o.y + (ty - it.o.y) * 0.35;
      const off = { x: Math.abs(tx - nx) < 0.5 ? tx : nx, y: Math.abs(ty - ny) < 0.5 ? ty : ny };
      it.el._off = off;
      it.el.style.translate = off.x || off.y ? `${off.x.toFixed(1)}px ${off.y.toFixed(1)}px` : '';
    }
  }
}
