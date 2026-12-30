// The 3D table: wood, felt, lighting, and every card on it.
import * as THREE from 'three';
import { RoomEnvironment } from './../vendor/RoomEnvironment.js';
import { SUITS, paintFace, paintBack } from './cards.js';

const CW = 1; // card width
const CH = 1.5;
const CT = 0.012; // card thickness
const PILE_SCALE = 1.3;
const HAND_DIST = 5; // the hand floats this far in front of the camera
const MAX_DISCARDS = 16;

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const Q = (x, y, z, order) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, order));
const smooth = (k) => k * k * (3 - 2 * k);

function canvasTexture(w, h, paint, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function cardGeometry() {
  const r = 0.075;
  const x = CW / 2;
  const y = CH / 2;
  const s = new THREE.Shape();
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0);
  s.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI);
  s.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5);
  const g = new THREE.ExtrudeGeometry(s, { depth: CT, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -CT / 2);
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / CW + 0.5;
    uv.setXY(i, nor.getZ(i) < -0.5 ? 1 - u : u, pos.getY(i) / CH + 0.5);
  }
  // Extrude puts the back cap first, then the front cap, then the edge.
  const caps = g.groups[0].count;
  const edge = g.groups[1];
  g.clearGroups();
  g.addGroup(caps / 2, caps / 2, 0); // front
  g.addGroup(0, caps / 2, 1); // back
  g.addGroup(edge.start, edge.count, 2);
  return g;
}

// A mesh that glides to wherever it is told to be.
class Card {
  constructor(mesh) {
    this.mesh = mesh;
    this.to = null;
  }

  place(pos, quat, scale) {
    this.mesh.position.copy(pos);
    this.mesh.quaternion.copy(quat);
    this.mesh.scale.setScalar(scale);
    this.to = null;
    this.goal = { pos: pos.clone(), quat: quat.clone(), scale };
  }

  go(pos, quat, scale, { dur = 0.28, delay = 0, arc = 0, hide = false } = {}) {
    const g = this.goal;
    if (g && g.pos.distanceToSquared(pos) < 1e-6 && Math.abs(g.quat.dot(quat)) > 0.999999 && g.scale === scale) return;
    this.goal = { pos: pos.clone(), quat: quat.clone(), scale };
    const now = performance.now() / 1000;
    const m = this.mesh;
    const waiting = this.to && now < this.to.start;
    const start = waiting ? this.to.start : now + delay;
    // Re-aiming a card already in flight keeps its arc rather than snapping.
    this.to = {
      start,
      dur: this.to ? Math.max(dur, this.to.dur * 0.8) : dur,
      arc: waiting ? this.to.arc : arc,
      p0: m.position.clone(),
      q0: m.quaternion.clone(),
      s0: m.scale.x,
    };
    if (hide) m.visible = false;
  }

  update(now) {
    const t = this.to;
    if (!t || now < t.start) return;
    const m = this.mesh;
    m.visible = true;
    const k = Math.min(1, (now - t.start) / t.dur);
    const e = smooth(k);
    m.position.lerpVectors(t.p0, this.goal.pos, e);
    m.position.y += Math.sin(Math.PI * k) * t.arc;
    m.quaternion.slerpQuaternions(t.q0, this.goal.quat, e);
    m.scale.setScalar(t.s0 + (this.goal.scale - t.s0) * e);
    if (k === 1) this.to = null;
  }
}

export class Table {
  constructor(canvas) {
    this.canvas = canvas;
    this.onCard = () => {};
    this.onDeck = () => {};
    this.onLayout = () => {};
    this.hand = new Map(); // card id -> Card
    this.handOrder = [];
    this.playable = new Set();
    this.opponents = new Map(); // player id -> { cards: Card[], theta }
    this.discards = [];
    this.leaving = [];
    this.hover = null;
    this.view = null;

    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.toneMapping = THREE.NeutralToneMapping; // keeps bright card colours bright
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0b0807');
    this.scene.fog = new THREE.Fog('#0b0807', 18, 46);
    this.scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.32;
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    // The hand is a second scene drawn on top, with its own lighting, so the
    // lamp over the table never glares on the cards you are trying to read.
    this.handScene = new THREE.Scene();
    this.handScene.add(new THREE.HemisphereLight('#fff6e8', '#b8a48c', 1.7));
    this.handGroup = new THREE.Group();
    this.handScene.add(this.handGroup);
    const key = new THREE.DirectionalLight('#fff0da', 2.3);
    key.position.set(-1.5, 3, 3.5);
    this.handGroup.add(key, key.target);

    this.buildMaterials();
    this.buildRoom();
    this.buildPiles();
    this.bindPointer();

    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    r.setAnimationLoop(() => this.frame());
  }

  // ---------- Scene ----------

  buildMaterials() {
    this.geo = cardGeometry();
    const paper = { roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.22 };
    this.paper = paper;
    this.edgeMat = new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.8 });
    this.backMat = new THREE.MeshPhysicalMaterial({ ...paper, map: this.cardTexture(paintBack()) });
    this.faceMats = new Map();
    const glow = canvasTexture(128, 192, (g, w, h) => {
      g.filter = 'blur(10px)';
      g.fillStyle = '#000';
      g.beginPath();
      g.roundRect(20, 20, w - 40, h - 40, 10);
      g.fill();
    });
    this.contactMat = new THREE.MeshBasicMaterial({ map: glow, transparent: true, opacity: 0.6, depthWrite: false });
    this.contactGeo = new THREE.PlaneGeometry(CW * 1.36, CH * 1.24);
  }

  cardTexture(c) {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  // Each face gets a bright material and a dimmed one for unplayable cards.
  faceMat(card, dim = false) {
    const key = `${card.s}|${card.v}`;
    let m = this.faceMats.get(key);
    if (!m) {
      const map = this.cardTexture(paintFace(card));
      m = [
        new THREE.MeshPhysicalMaterial({ ...this.paper, map }),
        new THREE.MeshPhysicalMaterial({ ...this.paper, map, color: '#77716c' }),
      ];
      this.faceMats.set(key, m);
    }
    return m[dim ? 1 : 0];
  }

  makeCard(card, parent = this.scene) {
    const front = card ? this.faceMat(card) : this.backMat;
    const mesh = new THREE.Mesh(this.geo, [front, this.backMat, this.edgeMat]);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    const c = new Card(mesh);
    c.data = card;
    return c;
  }

  buildRoom() {
    const wood = (w, h, base, dark, lines) => (g) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < lines; i++) {
        const y = Math.random() * h;
        const amp = 2 + Math.random() * 7;
        const phase = Math.random() * 7;
        g.strokeStyle = Math.random() < 0.72 ? dark : '#c98a52';
        g.globalAlpha = 0.04 + Math.random() * 0.17;
        g.lineWidth = 0.5 + Math.random() * 2.2;
        g.beginPath();
        // Whole number of waves, so the texture repeats without a seam.
        for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin((x / w) * Math.PI * 4 + phase) * amp);
        g.stroke();
      }
      g.globalAlpha = 1;
    };
    this.rimTex = canvasTexture(1024, 256, wood(1024, 256, '#5a2c14', '#1c0a03', 420));
    this.rimTex.wrapS = this.rimTex.wrapT = THREE.RepeatWrapping;
    this.rimMat = new THREE.MeshPhysicalMaterial({
      map: this.rimTex, roughness: 0.38, clearcoat: 0.9, clearcoatRoughness: 0.14,
    });

    const floorTex = canvasTexture(1024, 1024, (g, w, h) => {
      wood(w, h, '#33200f', '#0d0603', 700)(g);
      g.fillStyle = '#080403';
      for (let y = 0; y < h; y += 128) g.fillRect(0, y, w, 3);
      for (let y = 0, i = 0; y < h; y += 128, i++) g.fillRect((i * 397) % w, y, 3, 128);
    });
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(7, 7);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -5;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Woven cloth: speckled colour plus a bump map of short crossing fibres.
    const feltTex = canvasTexture(512, 512, (g, w, h) => {
      g.fillStyle = '#d6d6d6'; // tinted by setFelt
      g.fillRect(0, 0, w, h);
      const img = g.getImageData(0, 0, w, h);
      for (let i = 0; i < img.data.length; i += 4) {
        const n = (Math.random() - 0.5) * 70;
        for (let j = 0; j < 3; j++) img.data[i + j] += n;
      }
      g.putImageData(img, 0, 0);
    });
    const feltBump = canvasTexture(512, 512, (g, w, h) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 26000; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        const a = Math.random() * 7;
        g.strokeStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.22)';
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5);
        g.stroke();
      }
    }, false);
    for (const t of [feltTex, feltBump]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(5, 5);
    }
    this.felt = new THREE.Mesh(
      new THREE.CircleGeometry(1, 96),
      new THREE.MeshPhysicalMaterial({
        map: feltTex, bumpMap: feltBump, bumpScale: 1.6, roughness: 1,
        sheen: 0.5, sheenRoughness: 0.6, sheenColor: new THREE.Color('#888888'),
      }),
    );
    this.felt.rotation.x = -Math.PI / 2;
    this.felt.receiveShadow = true;
    this.rim = new THREE.Mesh(new THREE.BufferGeometry(), this.rimMat);
    this.rim.castShadow = this.rim.receiveShadow = true;
    this.scene.add(this.felt, this.rim);

    // A warm lamp straight over the table, and a cool fill from behind us.
    const lamp = new THREE.SpotLight('#ffe2b8', 620, 60, 0.95, 0.9, 2);
    lamp.position.set(-1.5, 13, -1.5);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    lamp.shadow.camera.near = 4;
    lamp.shadow.camera.far = 24;
    lamp.shadow.bias = -0.0004;
    lamp.shadow.normalBias = 0.01;
    lamp.shadow.radius = 5;
    this.scene.add(lamp, lamp.target);
    const fill = new THREE.DirectionalLight('#dfe8ff', 0.85);
    fill.position.set(2, 6, 14);
    this.scene.add(fill);

    // Arrows printed in light on the felt: whose way play goes, and which suit.
    const ringTex = canvasTexture(1024, 1024, (g) => {
      g.translate(512, 512);
      g.strokeStyle = g.fillStyle = '#fff';
      g.lineWidth = 13;
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.arc(0, 0, 470, 0.14, (Math.PI * 2) / 3 - 0.12);
        g.stroke();
        g.save();
        g.rotate((Math.PI * 2) / 3 - 0.1);
        g.translate(470, 0);
        g.beginPath();
        g.moveTo(-34, -20);
        g.lineTo(0, 44);
        g.lineTo(34, -20);
        g.fill();
        g.restore();
        g.rotate((Math.PI * 2) / 3);
      }
    });
    this.ring = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 6),
      new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.012;
    this.ring.visible = false;
    this.scene.add(this.ring);
  }

  buildPiles() {
    this.deckPos = V(-0.95, 0, 0);
    this.discardPos = V(0.95, 0, 0);
    this.deck = new THREE.InstancedMesh(this.geo, [this.backMat, this.backMat, this.edgeMat], 108);
    this.deck.castShadow = this.deck.receiveShadow = true;
    this.deck.frustumCulled = false;
    const m = new THREE.Matrix4();
    const s = V(PILE_SCALE, PILE_SCALE, PILE_SCALE);
    for (let i = 0; i < 108; i++) {
      const jitter = () => (Math.random() - 0.5) * 0.022;
      const pos = V(this.deckPos.x + jitter(), this.pileY(i), this.deckPos.z + jitter());
      m.compose(pos, Q(Math.PI / 2, 0, jitter()), s);
      this.deck.setMatrixAt(i, m);
    }
    this.scene.add(this.deck);
    this.deckHit = new THREE.Mesh(new THREE.BoxGeometry(CW * 1.45, 1.7, CH * 1.45));
    this.deckHit.position.copy(this.deckPos).setY(0.85);
    this.deckHit.visible = false;
    this.scene.add(this.deckHit);
    this.setDeck(80);
  }

  pileY(i) {
    return 0.02 + i * CT * PILE_SCALE;
  }

  setDeck(n) {
    this.deckCount = n;
    this.deck.count = n;
  }

  deckTop() {
    return V(this.deckPos.x, this.pileY(this.deckCount) + 0.03, this.deckPos.z);
  }

  // ---------- Layout ----------

  setFelt(color) {
    this.felt.material.color.set(color);
    this.felt.material.sheenColor.set(color).lerp(new THREE.Color('#ffffff'), 0.25);
  }

  resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    const cam = this.camera;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();

    const tall = cam.aspect < 0.9;
    const [rx, rz] = tall ? [4, 5.4] : [6.6, 4.5];
    if (rx !== this.rx) this.shapeTable(rx, rz);
    this.tall = tall;
    this.fitCamera();
    this.handGroup.position.copy(cam.position);
    this.handGroup.quaternion.copy(cam.quaternion);
    this.handGroup.updateMatrixWorld(true);
    const away = cam.position.length();
    this.scene.fog.near = away + 4;
    this.scene.fog.far = away + 30;
    this.halfH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * HAND_DIST;
    this.halfW = this.halfH * cam.aspect;
    this.layoutHand(true);
    this.layoutOpponents(true);
    this.onLayout();
  }

  shapeTable(rx, rz) {
    this.rx = rx;
    this.rz = rz;
    this.felt.scale.set(rx + 0.05, rz + 0.05, 1);
    // Sweep a rounded wooden profile around the ellipse.
    const profile = [];
    profile.push([0, -0.05]);
    for (let i = 0; i <= 14; i++) {
      const a = Math.PI - (i / 14) * Math.PI;
      profile.push([0.36 + Math.cos(a) * 0.36, 0.02 + Math.sin(a) * 0.2]);
    }
    profile.push([0.7, -0.35], [0.45, -0.6], [-0.4, -0.65]);
    const seg = 160;
    const pos = [];
    const uv = [];
    const idx = [];
    const n = profile.length;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2 + Math.PI / 2; // seam faces us, behind the hand
      const c = Math.cos(a);
      const s = Math.sin(a);
      const len = Math.hypot(c / rx, s / rz);
      profile.forEach(([out, y], j) => {
        pos.push(c * rx + (c / rx / len) * out, y, s * rz + (s / rz / len) * out);
        uv.push((i / seg) * 6, j / n);
        if (i < seg && j < n - 1) {
          const k = i * n + j;
          idx.push(k, k + 1, k + n, k + 1, k + n + 1, k + n);
        }
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // The first and last slices are the same place: share normals to hide the join.
    const nor = g.attributes.normal;
    for (let j = 0; j < n; j++) {
      const k = seg * n + j;
      const v = V(nor.getX(j) + nor.getX(k), nor.getY(j) + nor.getY(k), nor.getZ(j) + nor.getZ(k)).normalize();
      nor.setXYZ(j, v.x, v.y, v.z);
      nor.setXYZ(k, v.x, v.y, v.z);
    }
    this.rim.geometry.dispose();
    this.rim.geometry = g;
    this.rimMat.side = THREE.DoubleSide;
  }

  // Move the camera in as close as it can go with the whole table in frame.
  fitCamera() {
    const cam = this.camera;
    const dir = (this.tall ? V(0, 1, 0.62) : V(0, 0.86, 1)).normalize();
    const edge = 0.75;
    const pts = [V(-this.rx - edge, 0, 0), V(this.rx + edge, 0, 0), V(0, 1.3, -this.rz - 0.3), V(0, 0, this.rz)];
    for (let dist = 9; dist < 45; dist += 0.25) {
      for (let tz = 0; tz < 5; tz += 0.25) {
        const target = V(0, 0, tz);
        cam.position.copy(target).addScaledVector(dir, dist);
        cam.lookAt(target);
        cam.updateMatrixWorld();
        const [l, r, top, bottom] = pts.map((p) => p.clone().project(cam));
        if (l.x > -1 && r.x < 1 && top.y < 0.8 && bottom.y > -0.66) return;
      }
    }
  }

  layoutHand(instant = false) {
    const cards = this.handOrder.map((id) => this.hand.get(id)).filter(Boolean);
    const n = cards.length;
    if (!n || !this.halfH) return;
    const ch = this.halfH * 2 * (this.tall ? 0.19 : 0.25);
    const scale = ch / CH;
    const cw = scale * CW;
    const room = Math.min(this.halfW * 2 * 0.94, cw * 12) - cw;
    const minGap = cw * (this.tall ? 0.36 : 0.3);
    const rows = n > 1 && room / (n - 1) < minGap ? 2 : 1;
    const perRow = Math.ceil(n / rows);
    cards.forEach((c, i) => {
      const row = Math.floor(i / perRow); // 0 is the back row
      const inRow = Math.min(perRow, n - row * perRow);
      const gap = inRow > 1 ? Math.min(cw * 0.72, room / (inRow - 1)) : 0;
      const off = (i % perRow) - (inRow - 1) / 2;
      const bend = off / Math.max(6, inRow);
      const canPlay = this.playable.has(c.data.id);
      const lifted = this.hover === c.data.id;
      const x = off * gap;
      let y = -this.halfH + ch * 0.47 - bend * bend * ch * 0.5 + (rows - 1 - row) * ch * 0.5;
      if (canPlay) y += ch * 0.09;
      c.hit = { x, top: y + ch / 2, bottom: y - ch * 0.75, w: cw };
      if (lifted) y += ch * 0.16;
      const z = -HAND_DIST + i * 0.022 + (lifted ? 0.25 : 0);
      const pos = V(x, y, z);
      const quat = Q(-0.06, 0.05, lifted ? 0 : -bend * 0.42);
      if (instant && !c.to) c.place(pos, quat, scale);
      else c.go(pos, quat, scale, c.spawn ?? { dur: 0.16 });
      c.spawn = undefined;
      const dim = this.playable.size > 0 && !canPlay;
      c.mesh.material[0] = this.faceMat(c.data, dim);
    });
  }

  seatPoint(theta, inset = 0.93) {
    return V(-Math.sin(theta) * this.rx * inset, 0, Math.cos(theta) * this.rz * inset);
  }

  layoutOpponents(instant = false) {
    const scale = this.tall ? 0.72 : 0.85;
    for (const o of this.opponents.values()) {
      const base = this.seatPoint(o.theta, this.tall ? 0.84 : 0.9);
      // Turn side players partly towards the far end so we only see card backs.
      const yaw = -(o.theta + (Math.PI - o.theta) * 0.45);
      const seat = Q(-0.32, yaw, 0, 'YXZ');
      const n = o.cards.length;
      const step = Math.min(0.13, 1.1 / Math.max(1, n));
      o.cards.forEach((c, i) => {
        const a = (i - (n - 1) / 2) * step;
        const reach = 1.7;
        const local = V(Math.sin(a) * reach, Math.cos(a) * reach - reach + 0.72, i * 0.016).multiplyScalar(scale);
        const pos = local.applyQuaternion(seat).add(base);
        const quat = seat.clone().multiply(Q(0, 0, -a));
        if (instant && !c.to) c.place(pos, quat, scale);
        else c.go(pos, quat, scale, c.spawn ?? {});
        c.spawn = undefined;
      });
    }
  }

  // Screen position in CSS pixels, for the HTML labels.
  toScreen(v) {
    const p = v.clone().project(this.camera);
    return [((p.x + 1) / 2) * this.canvas.clientWidth, ((1 - p.y) / 2) * this.canvas.clientHeight];
  }

  seatScreen(id) {
    const o = this.opponents.get(id);
    return o && this.toScreen(this.seatPoint(o.theta, 1).setY(1.25));
  }

  pileScreen() {
    return this.toScreen(V(this.discardPos.x + 1.05, 0.2, -0.95));
  }

  // Height in CSS pixels of the strip the hand takes up.
  handTop() {
    let top = -this.halfH * 0.5;
    for (const c of this.hand.values()) if (c.hit) top = Math.max(top, c.hit.top);
    return ((top + this.halfH) / (this.halfH * 2)) * this.canvas.clientHeight;
  }

  // ---------- Game state ----------

  clear() {
    for (const c of this.hand.values()) c.mesh.removeFromParent();
    for (const o of this.opponents.values()) for (const c of o.cards) c.mesh.removeFromParent();
    for (const c of [...this.discards, ...this.leaving]) c.mesh.removeFromParent();
    this.hand.clear();
    this.handOrder = [];
    this.opponents.clear();
    this.discards = [];
    this.leaving = [];
    this.playable = new Set();
    this.hover = null;
    this.ring.visible = false;
    this.view = null;
    this.setDeck(80);
  }

  setView(view) {
    const events = view.events;
    const deal = events.some((e) => e.t === 'deal');
    const fresh = !this.view || deal;
    if (deal || (view.phase === 'lobby' && this.view)) this.clear();
    this.view = view;
    if (view.phase === 'lobby') return;
    this.setDeck(view.deckCount);

    this.seatOpponents(view);
    for (const e of events) if (e.t === 'play') this.playCard(e, view.you);

    // Anything we did not see happen (joining, reconnecting) is just put down.
    const last = this.discards[this.discards.length - 1];
    if (view.top && last?.data.id !== view.top.id) {
      const c = this.makeCard(view.top);
      this.discards.push(c);
      const [pos, quat] = this.discardSpot(this.discards.length - 1);
      c.place(this.deckTop(), Q(Math.PI / 2, 0, 0), PILE_SCALE);
      c.go(pos, quat, PILE_SCALE, { dur: 0.5, arc: 0.8, delay: deal ? 0.4 : 0, hide: deal });
    }

    this.syncHand(view, fresh);
    this.syncOpponents(view, fresh);
    this.ring.visible = view.phase === 'play';
    this.ring.scale.x = view.dir;
    if (view.color !== null) this.ring.material.color.set(SUITS[view.color].color).multiplyScalar(1.7);
  }

  seatOpponents(view) {
    const at = view.order.indexOf(view.you);
    const others = at < 0 ? view.order : [...view.order.slice(at + 1), ...view.order.slice(0, at)];
    for (const [id, o] of this.opponents) {
      if (others.includes(id)) continue;
      for (const c of o.cards) c.mesh.removeFromParent();
      this.opponents.delete(id);
    }
    others.forEach((id, i) => {
      const theta = THREE.MathUtils.degToRad(72 + (216 * (i + 0.5)) / others.length);
      const o = this.opponents.get(id);
      if (o) o.theta = theta;
      else this.opponents.set(id, { cards: [], theta });
    });
  }

  discardSpot(i, spin = (Math.random() - 0.5) * 0.55) {
    const jitter = () => (Math.random() - 0.5) * 0.16;
    const pos = V(this.discardPos.x + jitter(), this.pileY(i), this.discardPos.z + jitter());
    return [pos, Q(-Math.PI / 2, spin, 0, 'YXZ')];
  }

  playCard(e, you) {
    let c;
    if (e.by === you) {
      c = this.hand.get(e.card.id);
      this.hand.delete(e.card.id);
      if (c) {
        this.scene.attach(c.mesh);
        c.shadow?.removeFromParent();
        c.mesh.castShadow = true;
        c.mesh.material[0] = this.faceMat(e.card);
        c.to = c.goal = null;
      }
    } else {
      const from = this.opponents.get(e.by)?.cards.pop();
      c = this.makeCard(e.card);
      if (from) {
        c.place(from.mesh.position, from.mesh.quaternion, from.mesh.scale.x);
        from.mesh.removeFromParent();
      }
    }
    c ??= this.makeCard(e.card);
    this.discards.push(c);
    if (this.discards.length > MAX_DISCARDS) {
      this.discards.shift().mesh.removeFromParent();
      this.discards.forEach((d) => {
        if (d === c) return;
        d.mesh.position.y -= CT * PILE_SCALE;
        if (d.goal) d.goal.pos.y -= CT * PILE_SCALE;
      });
    }
    const [pos, quat] = this.discardSpot(this.discards.length - 1);
    c.go(pos, quat, PILE_SCALE, { dur: 0.42, arc: 0.9 });
  }

  syncHand(view, fresh) {
    const ids = new Set(view.hand.map((c) => c.id));
    for (const [id, c] of this.hand) {
      if (ids.has(id)) continue;
      c.mesh.removeFromParent();
      this.hand.delete(id);
    }
    let k = 0;
    for (const data of view.hand) {
      if (this.hand.has(data.id)) continue;
      const c = this.makeCard(data);
      c.mesh.castShadow = c.mesh.receiveShadow = false;
      c.shadow = new THREE.Mesh(this.contactGeo, this.contactMat);
      c.shadow.position.set(-0.03, -0.02, -0.011);
      c.mesh.add(c.shadow);
      c.place(this.deckTop(), Q(Math.PI / 2, 0, 0), PILE_SCALE);
      this.handGroup.attach(c.mesh);
      c.goal = null;
      c.spawn = { dur: 0.5, delay: k++ * (fresh ? 0.11 : 0.09), arc: 0.25, hide: true };
      this.hand.set(data.id, c);
    }
    const rank = (c) => (c.s === null ? 90 : c.s * 20) + ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', '+2', 'wild', '+4'].indexOf(c.v);
    this.handOrder = [...view.hand].sort((a, b) => rank(a) - rank(b) || a.id - b.id).map((c) => c.id);
    this.playable = new Set(view.playable);
    if (!ids.has(this.hover)) this.hover = null;
    this.layoutHand();
  }

  syncOpponents(view, fresh) {
    for (const [id, o] of this.opponents) {
      const count = view.players.find((p) => p.id === id)?.count ?? 0;
      while (o.cards.length > count) o.cards.pop().mesh.removeFromParent();
      let k = 0;
      while (o.cards.length < count) {
        const c = this.makeCard(null);
        c.place(this.deckTop(), Q(Math.PI / 2, 0, 0), PILE_SCALE);
        c.spawn = { dur: 0.5, delay: k++ * (fresh ? 0.11 : 0.09), arc: 0.9, hide: true };
        o.cards.push(c);
      }
    }
    this.layoutOpponents();
  }

  // ---------- Input ----------

  setHover(id) {
    if (id === this.hover) return;
    this.hover = id;
    this.layoutHand();
  }

  cardAt(x, y) {
    for (let i = this.handOrder.length - 1; i >= 0; i--) {
      const id = this.handOrder[i];
      const h = this.hand.get(id)?.hit;
      const lift = id === this.hover ? h.w * 0.24 : 0;
      if (h && Math.abs(x - h.x) < h.w / 2 && y < h.top + lift && y > h.bottom) return id;
    }
    return null;
  }

  bindPointer() {
    const ray = new THREE.Raycaster();
    const pick = (e) => {
      const r = this.canvas.getBoundingClientRect();
      const n = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
      const card = this.cardAt(n.x * this.halfW, n.y * this.halfH);
      if (card !== null) return { card };
      ray.setFromCamera(n, this.camera);
      return { card: null, deck: ray.intersectObject(this.deckHit).length > 0 };
    };
    this.canvas.addEventListener('pointermove', (e) => {
      const hit = pick(e);
      if (e.pointerType === 'mouse' || e.buttons) this.setHover(hit.card);
      this.canvas.style.cursor = this.playable.has(hit.card) || hit.deck ? 'pointer' : '';
    });
    this.canvas.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && this.setHover(null));
    // Fingers cover cards, so on touch the first tap lifts and the second plays.
    let armed = null;
    this.canvas.addEventListener('pointerdown', (e) => {
      const { card } = pick(e);
      armed = e.pointerType === 'mouse' || card === this.hover ? card : null;
      this.setHover(card);
    });
    this.canvas.addEventListener('pointerup', (e) => {
      const hit = pick(e);
      if (hit.card !== null && hit.card === armed) this.onCard(hit.card);
      else if (hit.deck) this.onDeck();
    });
  }

  frame() {
    const now = performance.now() / 1000;
    for (const c of this.hand.values()) c.update(now);
    for (const o of this.opponents.values()) for (const c of o.cards) c.update(now);
    for (const c of this.discards) c.update(now);
    if (this.view) this.ring.rotation.z = -now * 0.25 * this.view.dir;
    const r = this.renderer;
    r.autoClear = true;
    r.render(this.scene, this.camera);
    r.autoClear = false;
    r.clearDepth();
    r.render(this.handScene, this.camera);
  }
}
