// The 3D table: felt, rail, chips, cards and light. It knows how things look
// and move; main.js tells it what is happening.
import * as T from '../vendor/three.js';
import { CHIPS } from './shared.js';
import { Dealer } from './dealer.js';

const V = (x, y, z) => new T.Vector3(x, y, z);
const E = (x, y, z, o = 'YXZ') => new T.Quaternion().setFromEuler(new T.Euler(x, y, z, o));
const ease = (k) => k * k * (3 - 2 * k);
const out = (k) => 1 - (1 - k) ** 3;

const Y = 0.95; // height of the felt
const CW = 0.1;
const CH = CW * 1.4;
const CT = 0.0007;
const CHIP_R = 0.0235;
const CHIP_H = 0.0042;
const CENTRE = V(0, Y, -0.38);
const RX = 1.1; // half width of the felt
const RZ = 0.98;
const ANGLES = [55, 28, 0, -28, -55].map((a) => (a * Math.PI) / 180); // seat 0 is on the dealer's left
const SHOE = V(0.82, Y, -0.27);
const MOUTH = V(0.735, Y + 0.022, -0.195); // where cards leave the shoe
const DISCARD = V(-0.8, Y, -0.29);
const TRAY = V(0, Y + 0.01, -0.29);
const FELT = { green: ['#0b5a35', '#07351f'], blue: ['#14407e', '#0a2348'], red: ['#7b1220', '#430711'] };
const CHIP_LOOK = {
  5: ['#b5121f', '#f6efe2'], 25: ['#0f7a3f', '#f6efe2'], 100: ['#17171c', '#e7c987'],
  500: ['#5b2a9a', '#f0dcff'], 1000: ['#d98b12', '#2a1503'], 5000: ['#c9ced6', '#7a1020'],
};
const RANKS = 'A23456789TJQK';

const spot = (i, r, dx = 0) => {
  const a = ANGLES[i];
  return V(CENTRE.x + Math.sin(a) * r * RX + Math.cos(a) * dx, Y, CENTRE.z + Math.cos(a) * r * RZ - Math.sin(a) * dx);
};

function canvas(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

const load = (url, colour = true, repeat) => new Promise((ok, no) => {
  new T.TextureLoader().load(url, (t) => {
    if (colour) t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 16;
    if (repeat) {
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.repeat.set(...repeat);
    }
    ok(t);
  }, undefined, no);
});

function cardShape(w, h, r) {
  const s = new T.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2).absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0);
  s.lineTo(w / 2, h / 2 - r).absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2);
  s.lineTo(-w / 2 + r, h / 2).absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI);
  s.lineTo(-w / 2, -h / 2 + r).absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5);
  return s;
}

export class Scene {
  constructor(el) {
    this.el = el;
    this.quality = matchMedia('(pointer: coarse)').matches || innerWidth < 800 ? 'low' : 'high';
    const r = (this.renderer = new T.WebGLRenderer({ canvas: el, antialias: this.quality === 'low', powerPreference: 'high-performance' }));
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.02;
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFSoftShadowMap;
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(45, 1, 0.05, 60);
    this.moves = [];
    this.hands = new Map(); // "seat:hand" -> cards
    this.dealerCards = [];
    this.stacks = new Map(); // key -> group of chips
    this.seat = 2;
    this.sway = { x: 0, y: 0 };
    this.clock = new T.Clock();
    this.slow = 0;
    this.last = 0;
    this.active = -1;
    this.onFrame = () => {};
    addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') this.sway = { x: e.clientX / innerWidth - 0.5, y: e.clientY / innerHeight - 0.5 };
    });
  }

  // ---------- Building ----------

  async build(info, progress = () => {}) {
    this.info = info;
    const steps = [
      load('img/cards.webp'), load('img/felt.webp', true, [5, 5]), load('img/felt_n.webp', false, [5, 5]),
      load('img/leather_n.webp', false, [26, 2.2]), load('img/wood.webp', true, [3, 0.6]), load('img/casino.webp'),
      new T.HDRLoader().loadAsync('img/casino.hdr'), new T.GLTFLoader().loadAsync(`models/${info.dealer}.glb`),
    ];
    let done = 0;
    steps.forEach((p) => p.then(() => progress(++done / steps.length)));
    const [cards, felt, feltN, leatherN, wood, room, hdr, person] = await Promise.all(steps);
    this.cards = cards;
    const pm = new T.PMREMGenerator(this.renderer);
    hdr.mapping = T.EquirectangularReflectionMapping;
    this.scene.environment = pm.fromEquirectangular(hdr).texture;
    this.scene.environmentIntensity = 0.5;
    this.scene.environmentRotation.y = -Math.PI / 2;
    hdr.dispose();
    pm.dispose();
    this.buildRoom(room);
    this.buildLights();
    this.buildTable(felt, feltN, leatherN, wood);
    this.buildCards();
    this.buildChips();
    this.buildProps(wood);
    this.dealer = new Dealer(person, Y);
    this.scene.add(this.dealer.root);
    this.buildPost();
    new ResizeObserver(() => this.resize()).observe(this.el);
    this.resize();
    // Compile shaders before the first frame, so the reveal does not stutter.
    await this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  buildRoom(tex) {
    // Half a turn of the room, painted on the inside of a sphere.
    const lat0 = 50;
    const lat1 = 45;
    const geo = new T.SphereGeometry(20, 64, 32, Math.PI, Math.PI, T.MathUtils.degToRad(90 - lat1), T.MathUtils.degToRad(lat0 + lat1));
    geo.scale(-1, 1, 1);
    const m = new T.MeshBasicMaterial({ map: tex, side: T.DoubleSide, depthWrite: false, fog: false });
    m.color.setScalar(1.9); // the picture is stored two stops down, to keep the lamps bright
    this.room = new T.Mesh(geo, m);
    this.room.renderOrder = -10;
    this.room.position.set(0, 1.62, 1.3);
    this.room.rotation.x = -0.23; // tip the ceiling into view
    this.scene.add(this.room);
    this.scene.background = new T.Color('#0a0605');
  }

  buildLights() {
    const lamp = new T.SpotLight('#ffe0b4', 15, 9, 0.86, 0.75, 2);
    lamp.position.set(0.18, 3.1, 0.42);
    lamp.target.position.set(0, Y, -0.12);
    lamp.castShadow = true;
    lamp.shadow.mapSize.setScalar(this.quality === 'high' ? 4096 : 2048);
    lamp.shadow.camera.near = 0.8;
    lamp.shadow.camera.far = 4;
    lamp.shadow.bias = -0.0002;
    lamp.shadow.normalBias = 0.002;
    lamp.shadow.radius = 4;
    // Room light on the dealer: a warm key from the front and a cool rim behind.
    const key = new T.SpotLight('#ffd2a6', 3.4, 6, 0.42, 1, 2);
    key.position.set(-1.1, 2.3, 1.5);
    key.target.position.set(0, 1.5, -0.7);
    const rim = new T.SpotLight('#8fb2ff', 7, 6, 0.6, 1, 2);
    rim.position.set(1.2, 2.5, -2.2);
    rim.target.position.set(0, 1.45, -0.7);
    this.scene.add(lamp, lamp.target, key, key.target, rim, rim.target);
  }

  // The straight edge is the dealer's side; the curve is the players'.
  outline(grow = 0, back = 0) {
    const pts = [];
    for (let i = 0; i <= 72; i++) {
      const a = -Math.PI / 2 + (i / 72) * Math.PI;
      pts.push(new T.Vector2(CENTRE.x + Math.sin(a) * (RX + grow), CENTRE.z + Math.cos(a) * (RZ + grow)));
    }
    if (back) pts.unshift(new T.Vector2(pts[0].x, CENTRE.z - back)), pts.push(new T.Vector2(pts.at(-1).x, CENTRE.z - back));
    return pts;
  }

  buildTable(felt, feltN, leatherN, wood) {
    const [light, dark] = FELT[this.info.felt];
    const flat = (pts) => {
      const g = new T.ShapeGeometry(new T.Shape(pts.map((p) => new T.Vector2(p.x, -p.y))), 1);
      g.rotateX(-Math.PI / 2);
      return g;
    };
    const back = 0.06;
    const top = flat(this.outline(0.01, back));
    const pos = top.attributes.position;
    const W = 2 * (RX + 0.01);
    const D = RZ + 0.01 + back;
    const uv = [];
    for (let i = 0; i < pos.count; i++) uv.push((pos.getX(i) + W / 2) / W, 1 - (pos.getZ(i) - CENTRE.z + back) / D);
    top.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    const size = this.quality === 'high' ? 4096 : 2048;
    const print = canvas(size, Math.round((size * D) / W), (g, w, h) => this.paintFelt(g, w, h, w / W, felt.image, light, dark, back));
    feltN.repeat.set(7, 3.4);
    const cloth = new T.Mesh(top, new T.MeshPhysicalMaterial({
      map: print, normalMap: feltN, normalScale: new T.Vector2(0.55, 0.55), roughness: 0.96, envMapIntensity: 0.5,
      sheen: 0.35, sheenRoughness: 0.55, sheenColor: new T.Color(light).lerp(new T.Color('#fff'), 0.2),
    }));
    cloth.position.y = Y;
    cloth.receiveShadow = true;
    this.scene.add(cloth);

    // Padded leather rail, swept around the players' side.
    const sweep = (profile, grow, seg, repeat) => {
      const path = this.outline(grow, back + 0.04);
      const p = [];
      const u = [];
      const idx = [];
      let run = 0;
      path.forEach((c, i) => {
        const a = path[Math.max(0, i - 1)];
        const b = path[Math.min(path.length - 1, i + 1)];
        const n = new T.Vector2(-(b.y - a.y), b.x - a.x).normalize();
        if (i) run += c.distanceTo(path[i - 1]);
        profile.forEach(([x, y], j) => {
          p.push(c.x + n.x * x, y, c.y + n.y * x);
          u.push(run * repeat, j / (profile.length - 1));
          if (i && j) {
            const q = profile.length;
            const k = i * q + j;
            idx.push(k - q - 1, k - q, k - 1, k - 1, k - q, k);
          }
        });
      });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(u, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const pad = [];
    for (let i = 0; i <= 18; i++) {
      const a = Math.PI * 1.08 - (i / 18) * Math.PI * 1.45;
      pad.push([0.075 + Math.cos(a) * 0.078, Y + 0.012 + Math.sin(a) * 0.044]);
    }
    leatherN.repeat.set(7, 1.6);
    const leather = new T.MeshPhysicalMaterial({
      color: '#1b0d0a', roughness: 0.46, normalMap: leatherN, normalScale: new T.Vector2(0.7, 0.7), clearcoat: 0.25, clearcoatRoughness: 0.42, side: T.DoubleSide,
    });
    const rail = new T.Mesh(sweep(pad, 0, 18, 1), leather);
    const brass = (this.brass = new T.MeshStandardMaterial({ color: '#d9a24a', metalness: 1, roughness: 0.22, side: T.DoubleSide }));
    const trim = new T.Mesh(sweep([[-0.004, Y - 0.002], [-0.006, Y + 0.004], [0, Y + 0.0065], [0.005, Y + 0.004]], 0, 4, 1), brass);
    const walnut = (this.walnut = new T.MeshPhysicalMaterial({ map: wood, roughness: 0.34, clearcoat: 0.8, clearcoatRoughness: 0.16, side: T.DoubleSide }));
    const skirt = new T.Mesh(sweep([[0.135, Y - 0.02], [0.15, Y - 0.05], [0.14, Y - 0.12], [0.06, Y - 0.2], [-0.2, Y - 0.24]], 0, 5, 1.2), walnut);
    for (const m of [rail, trim, skirt]) m.castShadow = m.receiveShadow = true;
    const edge = new T.Mesh(new T.RoundedBoxGeometry(2 * RX + 0.3, 0.05, 0.07, 4, 0.016), walnut);
    edge.position.set(0, Y - 0.012, CENTRE.z - back - 0.03);
    edge.castShadow = edge.receiveShadow = true;
    this.scene.add(rail, trim, skirt, edge);
  }

  paintFelt(g, w, h, px, grain, light, dark, back) {
    const cx = w / 2;
    const cy = back * px;
    const grad = g.createRadialGradient(cx, h * 0.42, 0, cx, h * 0.42, w * 0.6);
    grad.addColorStop(0, light);
    grad.addColorStop(1, dark);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = g.createPattern(grain, 'repeat');
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
    const gold = '#e4be72';
    const pale = 'rgba(244,228,190,.92)';
    // Text set along the table's curve.
    const arc = (text, r, font, fill, spacing = 0, stretch = 1) => {
      g.font = font;
      g.fillStyle = fill;
      g.textAlign = 'center';
      const widths = [...text].map((c) => g.measureText(c).width * stretch + spacing);
      const total = widths.reduce((a, b) => a + b, 0);
      const k = RZ / RX;
      const R = r * px;
      let at = -total / 2;
      [...text].forEach((c, i) => {
        const a = (at + widths[i] / 2) / R;
        at += widths[i];
        g.save();
        g.translate(cx + Math.sin(a) * R, cy + Math.cos(a) * R * k);
        g.rotate(-Math.atan2(Math.sin(a) * k, Math.cos(a)));
        g.scale(stretch, 1);
        g.fillText(c, 0, 0);
        g.restore();
      });
    };
    const ring = (r, width, colour) => {
      g.strokeStyle = colour;
      g.lineWidth = width * px;
      g.beginPath();
      g.ellipse(cx, cy, r * px, r * px * (RZ / RX), 0, 0.33, Math.PI - 0.33);
      g.stroke();
    };
    const serif = '"DM Serif Display", serif';
    arc('BLACKJACK PAYS 3 TO 2', 0.492, `${0.058 * px}px ${serif}`, gold, 0.008 * px);
    arc('Dealer must stand on all 17s', 0.408, `${0.03 * px}px ${serif}`, pale, 0.0045 * px);
    ring(0.53, 0.0028, gold);
    ring(0.583, 0.0028, gold);
    arc('✦   INSURANCE PAYS 2 TO 1   ✦   INSURANCE PAYS 2 TO 1   ✦', 0.566, `${0.026 * px}px ${serif}`, pale, 0.0055 * px);

    ANGLES.forEach((a) => {
      const place = (r, dx = 0) => [cx + (Math.sin(a) * r * RX + Math.cos(a) * dx) * px, cy + (Math.cos(a) * r * RZ - Math.sin(a) * dx) * px];
      const [x, y] = place(0.845);
      g.save();
      g.translate(x, y);
      g.rotate(-a);
      g.strokeStyle = gold;
      g.fillStyle = 'rgba(0,0,0,.16)';
      g.lineWidth = 0.0042 * px;
      g.beginPath();
      g.arc(0, 0, 0.05 * px, 0, 7);
      g.fill();
      g.stroke();
      g.lineWidth = 0.0015 * px;
      g.beginPath();
      g.arc(0, 0, 0.043 * px, 0, 7);
      g.stroke();
      g.fillStyle = 'rgba(228,190,114,.6)';
      g.font = `${0.05 * px}px ${serif}`;
      g.textAlign = 'center';
      g.fillText('G', 0, 0.018 * px);
      for (const [dx, t1, t2] of [[-0.095, 'PERFECT', 'PAIRS'], [0.095, '21+3', '']]) {
        g.lineWidth = 0.0022 * px;
        g.strokeStyle = pale;
        g.beginPath();
        g.arc(dx * px, -0.005 * px, 0.03 * px, 0, 7);
        g.stroke();
        g.fillStyle = pale;
        g.font = `600 ${(t2 ? 0.0098 : 0.016) * px}px Figtree, sans-serif`;
        g.fillText(t1, dx * px, (t2 ? -0.006 : 0.001) * px);
        if (t2) g.fillText(t2, dx * px, 0.006 * px);
      }
      g.restore();
    });
    // A sign of the limits by the discard tray.
    g.textAlign = 'center';
    g.fillStyle = gold;
    g.font = `${0.03 * px}px ${serif}`;
    const sx = cx - 0.43 * px;
    g.fillText('MIN  $' + this.info.min.toLocaleString('en-US'), sx, cy + 0.1 * px);
    g.fillText('MAX  $' + this.info.max.toLocaleString('en-US'), sx, cy + 0.14 * px);
  }

  buildCards() {
    this.front = new T.ShapeGeometry(cardShape(CW, CH, 0.0055), 5);
    this.sideGeo = new T.ExtrudeGeometry(cardShape(CW, CH, 0.0055), { depth: CT, bevelEnabled: false, curveSegments: 5 });
    this.sideGeo.translate(0, 0, -CT / 2);
    this.sideMat = new T.MeshStandardMaterial({ color: '#c4c0b8', roughness: 0.7 });
    this.faceMat = new T.MeshPhysicalMaterial({ map: this.cards, color: '#d2cfca', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.55 });
    this.faces = new Map();
    this.backGeo = this.cardFace(0, 4);
    this.backGeo.rotateY(Math.PI);
    this.backGeo.translate(0, 0, -CT / 2 - 0.00006);
  }

  cardFace(col, row) {
    const g = this.front.clone();
    const p = g.attributes.position;
    const uv = [];
    const e = 0.004;
    for (let i = 0; i < p.count; i++) {
      const u = e + (p.getX(i) / CW + 0.5) * (1 - 2 * e);
      const v = e + (p.getY(i) / CH + 0.5) * (1 - 2 * e);
      uv.push((col + u) / 13, 1 - (row + 1 - v) / 5);
    }
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    return g;
  }

  // A card lies face up when its group has no turn about its own long axis.
  makeCard(code) {
    const card = new T.Group();
    const side = new T.Mesh(this.sideGeo, this.sideMat);
    side.castShadow = side.receiveShadow = true;
    const back = new T.Mesh(this.backGeo, this.faceMat);
    back.receiveShadow = true;
    card.add(side, back);
    card.userData.code = null;
    this.setFace(card, code);
    this.scene.add(card);
    return card;
  }

  setFace(card, code) {
    if (!code || card.userData.code) return;
    let g = this.faces.get(code);
    if (!g) {
      g = this.cardFace(RANKS.indexOf(code[0]), 'shdc'.indexOf(code[1]));
      g.translate(0, 0, CT / 2 + 0.00006);
      this.faces.set(code, g);
    }
    const front = new T.Mesh(g, this.faceMat);
    front.receiveShadow = true;
    card.add(front);
    card.userData.code = code;
  }

  buildChips() {
    this.chipGeo = new T.CylinderGeometry(CHIP_R, CHIP_R, CHIP_H, 40, 1);
    this.chipMats = {};
    for (const n of CHIPS) {
      const [base, mark] = CHIP_LOOK[n];
      const edge = canvas(512, 32, (g, w, h) => {
        g.fillStyle = base;
        g.fillRect(0, 0, w, h);
        g.fillStyle = mark;
        for (let i = 0; i < 6; i++) g.fillRect((i * w) / 6 + 14, 0, w / 13, h);
        g.fillStyle = 'rgba(0,0,0,.35)';
        g.fillRect(0, 0, w, 3);
        g.fillRect(0, h - 3, w, 3);
      });
      const face = canvas(256, 256, (g) => {
        g.translate(128, 128);
        const disc = (r, c) => ((g.fillStyle = c), g.beginPath(), g.arc(0, 0, r, 0, 7), g.fill());
        disc(130, base);
        for (let i = 0; i < 6; i++) {
          g.save();
          g.rotate((i / 6) * Math.PI * 2 + 0.36);
          g.fillStyle = mark;
          g.fillRect(-20, -130, 40, 38);
          g.restore();
        }
        disc(88, 'rgba(0,0,0,.35)');
        disc(84, mark);
        disc(77, base);
        g.strokeStyle = mark;
        g.lineWidth = 2;
        g.setLineDash([5, 6]);
        g.beginPath();
        g.arc(0, 0, 68, 0, 7);
        g.stroke();
        g.fillStyle = mark;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = `700 ${n > 999 ? 56 : n > 99 ? 58 : 72}px Figtree, sans-serif`;
        g.fillText(n >= 1000 ? `${n / 1000}K` : n, 0, 4);
      });
      const clay = { roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.35 };
      const top = new T.MeshPhysicalMaterial({ map: face, ...clay });
      this.chipMats[n] = [new T.MeshPhysicalMaterial({ map: edge, ...clay }), top, top];
    }
  }

  buildProps(wood) {
    const black = new T.MeshPhysicalMaterial({ color: '#0c0b0d', roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 });
    const add = (geo, mat, x, y, z, parent = this.scene) => {
      const m = new T.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    // The chip tray: a brass-edged rack with tubes of chips lying on their side.
    const tray = new T.Group();
    tray.position.copy(TRAY).setY(Y);
    this.scene.add(tray);
    add(new T.RoundedBoxGeometry(0.5, 0.016, 0.158, 3, 0.006), this.brass, 0, 0.004, 0, tray);
    add(new T.RoundedBoxGeometry(0.484, 0.018, 0.144, 3, 0.006), black, 0, 0.005, 0, tray);
    const tubes = [5000, 1000, 500, 100, 25, 5, 5, 25];
    const per = 26;
    const counts = {};
    tubes.forEach((n) => (counts[n] = (counts[n] ?? 0) + per));
    const inst = {};
    for (const n in counts) {
      inst[n] = new T.InstancedMesh(this.chipGeo, this.chipMats[n], counts[n]);
      inst[n].castShadow = inst[n].receiveShadow = true;
      inst[n].count = 0;
      tray.add(inst[n]);
    }
    const m = new T.Matrix4();
    tubes.forEach((n, i) => {
      for (let k = 0; k < per; k++) {
        m.compose(V((i - 3.5) * 0.0585, 0.0155, (k - per / 2 + 0.5) * (CHIP_H + 0.0006)), E(Math.PI / 2, 0, Math.random() * 6), V(1, 1, 1));
        inst[n].setMatrixAt(inst[n].count++, m);
      }
    });
    // The shoe, with the next card showing at its mouth.
    const shoe = new T.Group();
    shoe.position.copy(SHOE);
    shoe.rotation.y = -0.78;
    this.scene.add(shoe);
    const smoke = new T.MeshPhysicalMaterial({ color: '#15110f', roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.82 });
    for (const s of [-1, 1]) {
      const g = new T.Shape([[-0.17, 0], [0.13, 0], [0.13, 0.02], [0.06, 0.1], [-0.17, 0.122]].map(([x, y]) => new T.Vector2(x, y)));
      const wall = add(new T.ExtrudeGeometry(g, { depth: 0.006, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 2 }), smoke, s * 0.061 - 0.003, 0, 0, shoe);
      wall.rotation.y = -Math.PI / 2;
    }
    add(new T.RoundedBoxGeometry(0.128, 0.008, 0.3, 2, 0.003), black, 0, 0.004, -0.02, shoe);
    add(new T.RoundedBoxGeometry(0.128, 0.125, 0.008, 2, 0.003), black, 0, 0.062, -0.17, shoe);
    const cover = add(new T.RoundedBoxGeometry(0.128, 0.006, 0.15, 2, 0.002), black, 0, 0.112, -0.1, shoe);
    cover.rotation.x = 0.095;
    const stack = add(new T.BoxGeometry(CW * 1.02, 0.09, 0.15), new T.MeshStandardMaterial({ color: '#a8a294', roughness: 0.95 }), 0, 0.053, -0.06, shoe);
    stack.rotation.x = 0.35;
    const lip = this.makeCard();
    lip.quaternion.copy(E(-Math.PI / 2 + 0.55, 0, 0)).multiply(E(0, Math.PI, 0));
    lip.position.set(0, 0.052, 0.062);
    shoe.add(lip);
    const plate = add(new T.PlaneGeometry(0.07, 0.024), new T.MeshStandardMaterial({ color: '#8a6a34', metalness: 0.6, roughness: 0.6 }), 0, 0.012, 0.135, shoe);
    plate.rotation.x = -0.9;
    // The discard rack.
    const bin = new T.Group();
    bin.position.copy(DISCARD);
    bin.rotation.y = 0.5;
    this.scene.add(bin);
    add(new T.RoundedBoxGeometry(0.125, 0.008, 0.16, 2, 0.003), black, 0, 0.004, 0, bin);
    const glass = new T.MeshPhysicalMaterial({ color: '#7a1620', roughness: 0.06, transparent: true, opacity: 0.45, clearcoat: 1 });
    add(new T.RoundedBoxGeometry(0.005, 0.09, 0.16, 2, 0.002), glass, -0.061, 0.05, 0, bin);
    add(new T.RoundedBoxGeometry(0.005, 0.09, 0.16, 2, 0.002), glass, 0.061, 0.05, 0, bin);
    add(new T.RoundedBoxGeometry(0.125, 0.09, 0.005, 2, 0.002), glass, 0, 0.05, -0.079, bin);
    this.used = new T.Group();
    this.used.position.y = 0.008;
    const pile = add(new T.BoxGeometry(CW, 1, CH), new T.MeshStandardMaterial({ color: '#ece7dc', roughness: 0.85 }), 0, 0.5, 0, this.used);
    const cap = new T.Mesh(this.backGeo, this.faceMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.y = 1.05;
    this.used.add(pile, cap);
    bin.add(this.used);
    this.setUsed(0);
    // A soft light on the betting spot of whoever is playing.
    const glow = canvas(128, 128, (g) => {
      const gr = g.createRadialGradient(64, 64, 30, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,214,120,0)');
      gr.addColorStop(0.55, 'rgba(255,214,120,.95)');
      gr.addColorStop(1, 'rgba(255,190,80,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
    });
    this.halo = add(new T.PlaneGeometry(0.17, 0.17), new T.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, blending: T.AdditiveBlending }), 0, 0, 0);
    this.halo.rotation.x = -Math.PI / 2;
    this.halo.castShadow = this.halo.receiveShadow = this.halo.visible = false;
  }

  setUsed(n) {
    this.used.visible = n > 0;
    this.used.scale.y = Math.max(0.0003, Math.min(n, 200) * 0.0004);
  }

  buildPost() {
    if (this.quality === 'low') return;
    const target = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 });
    this.composer = new T.EffectComposer(this.renderer, target);
    this.composer.addPass(new T.RenderPass(this.scene, this.camera));
    this.bloom = new T.UnrealBloomPass(new T.Vector2(256, 256), 0.11, 0.5, 1.35);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new T.OutputPass());
  }

  // ---------- Camera ----------

  resize() {
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.quality === 'high' ? 2 : 1.75) * (this.scale ?? 1));
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
    this.camera.aspect = w / h;
    this.tall = w / h < 0.85;
    this.placeCamera(true);
  }

  placeCamera(now) {
    const a = this.seat < 0 ? 0 : ANGLES[this.seat];
    const k = this.tall ? 0.72 : 0.42;
    const t = a * k;
    const wide = T.MathUtils.clamp((this.camera.aspect - 0.85) / 0.9, 0, 1);
    const dist = this.tall ? 1.9 : T.MathUtils.lerp(1.95, 1.72, wide);
    this.eye = V(Math.sin(t) * dist, this.tall ? 1.95 : 1.68, CENTRE.z + 0.02 + Math.cos(t) * dist);
    this.focus = V(Math.sin(t) * (this.tall ? 0.14 : 0.05), this.tall ? 1.0 : 1.05, this.tall ? -0.16 : -0.3);
    this.camera.fov = this.tall ? 62 : T.MathUtils.lerp(60, 52, wide);
    this.camera.updateProjectionMatrix();
    if (now || !this.eyeNow) {
      this.eyeNow = this.eye.clone();
      this.focusNow = this.focus.clone();
    }
  }

  setSeat(i) {
    this.seat = i;
    this.placeCamera(false);
  }

  // Where a point on the table falls on the page.
  project(p) {
    const q = p.clone().project(this.camera);
    return { x: ((q.x + 1) / 2) * this.el.clientWidth, y: ((1 - q.y) / 2) * this.el.clientHeight };
  }

  anchor(kind, i, h = 0) {
    if (kind === 'dealer') return this.project(V(0, Y + 0.02, -0.17));
    if (kind === 'bet') return this.project(spot(i, 0.845));
    if (kind === 'pp') return this.project(spot(i, 0.845, -0.095));
    if (kind === 'tp') return this.project(spot(i, 0.845, 0.095));
    if (kind === 'rail') return this.project(spot(i, 1.07).setY(Y + 0.06));
    const list = this.hands.get(`${i}:${h}`);
    if (!list?.length) return this.project(spot(i, 0.62));
    const c = list.at(-1).userData.to ?? list.at(-1).position;
    return this.project(c.clone().add(V(0, 0.01, -CH * 0.62)));
  }

  frame(now) {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.adapt(now);
    const time = now / 1000;
    for (const m of [...this.moves]) {
      const k = (now - m.start) / m.ms;
      if (k < 0) continue;
      m.step(Math.min(1, k));
      if (k >= 1) {
        this.moves.splice(this.moves.indexOf(m), 1);
        m.done();
      }
    }
    this.dealer.update(dt);
    this.halo.visible = this.active >= 0;
    if (this.halo.visible) {
      this.halo.position.copy(spot(this.active, 0.845)).setY(Y + 0.0012);
      this.halo.material.opacity = 0.55 + Math.sin(time * 4) * 0.25;
    }
    const e = 1 - Math.exp(-3.2 * dt);
    this.eyeNow.lerp(this.eye, e);
    this.focusNow.lerp(this.focus, e);
    this.camera.position.copy(this.eyeNow).add(V(this.sway.x * 0.09 + Math.sin(time * 0.31) * 0.006, -this.sway.y * 0.05 + Math.sin(time * 0.47) * 0.004, 0));
    this.camera.lookAt(this.focusNow);
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    this.onFrame(dt);
  }

  // Trade resolution for smoothness on slower machines.
  adapt(now) {
    const ms = now - this.last;
    this.last = now;
    if (document.hidden || ms > 400) return;
    this.slow = ms > 24 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    if (this.slow < 50 || (this.scale ?? 1) <= 0.5) return;
    this.slow = 0;
    this.scale = (this.scale ?? 1) * 0.8;
    if (this.scale < 0.66 && this.composer) this.composer = null;
    this.resize();
  }

  // ---------- Moving things ----------

  tween(ms, step, wait = 0) {
    return new Promise((done) => this.moves.push({ start: performance.now() + wait, ms, step, done }));
  }

  wait(ms) {
    return this.tween(ms, () => {});
  }

  cardHome(i, h, n, count = this.handsAt(i)) {
    if (i < 0) {
      const x = -0.056 + n * (CW + 0.01);
      return { p: V(x, Y + 0.0012 + n * 0.0009, -0.095), q: E(-Math.PI / 2, 0, 0) };
    }
    const a = ANGLES[i];
    const gap = count > 2 ? 0.108 : 0.13;
    const dx = (count - 1) * -gap * 0.5 + h * gap + n * (count > 1 ? 0.013 : 0.026);
    const p = spot(i, 0.655 - n * 0.022, dx - (count > 1 ? 0.006 : 0.012));
    p.y = Y + 0.0012 + n * 0.0011;
    return { p, q: E(-Math.PI / 2, a, 0) };
  }

  handsAt(i) {
    let n = 1;
    for (const key of this.hands.keys()) if (key.startsWith(`${i}:`)) n = Math.max(n, Number(key.slice(2)) + 1);
    return n;
  }

  // Move the second card of a pair into a hand of its own, with its own bet.
  splitHand(i, h, bet) {
    for (let k = this.handsAt(i) - 1; k > h; k--) {
      this.hands.set(`${i}:${k + 1}`, this.hands.get(`${i}:${k}`));
      const g = this.stacks.get(`bet:${i}:${k}`);
      if (!g) continue;
      this.stacks.delete(`bet:${i}:${k}`);
      this.stacks.set(`bet:${i}:${k + 1}`, g);
      g.position.copy(this.chipHome(`bet:${i}:${k + 1}`));
    }
    this.hands.set(`${i}:${h + 1}`, [this.listOf(i, h).pop()]);
    return Promise.all([this.tidy(i, 600), this.setStack(`bet:${i}:${h + 1}`, bet)]);
  }

  // Rearrange a seat's cards, for instance when a pair is split.
  tidy(i, ms = 420) {
    const jobs = [];
    for (const [key, list] of this.hands) {
      const [s, h] = key.split(':').map(Number);
      if (s !== i) continue;
      list.forEach((card, n) => {
        const { p, q } = this.cardHome(i, h, n);
        card.userData.to = p;
        const p0 = card.position.clone();
        const q0 = card.quaternion.clone();
        jobs.push(this.tween(ms, (k) => {
          card.position.lerpVectors(p0, p, ease(k));
          card.quaternion.slerpQuaternions(q0, q, ease(k));
        }));
      });
    }
    return Promise.all(jobs);
  }

  listOf(i, h) {
    if (i < 0) return this.dealerCards;
    const key = `${i}:${h}`;
    if (!this.hands.has(key)) this.hands.set(key, []);
    return this.hands.get(key);
  }

  // The left hand draws from the shoe; the nearer hand sends it to its place.
  dealCard(i, h, code, onLand = () => {}) {
    const list = this.listOf(i, h);
    const { p, q } = this.cardHome(i, h, list.length);
    const card = this.makeCard(code);
    list.push(card);
    card.userData.to = p;
    const flat = E(-Math.PI / 2, 0, 0);
    const turn = E(0, Math.PI, 0); // face down
    const q0 = E(-Math.PI / 2, -0.78, 0).multiply(turn);
    const mid = V(i < 0 ? 0.12 : 0.16, Y + 0.05, -0.12);
    const right = p.x < 0.12;
    const wrist = V();
    const side = right ? 'R' : 'L';
    let landed = false;
    let held = 'L';
    this.dealer.look.copy(p);
    card.position.copy(MOUTH);
    card.quaternion.copy(q0);
    // As far as an arm can comfortably follow before the card slides on alone.
    const throwAt = V(p.x, 0, p.z).sub(V(0, 0, -0.3));
    const far = Math.min(1, 0.33 / throwAt.length());
    const release = V(throwAt.x * far, Y + 0.05, -0.3 + throwAt.z * far);
    return this.tween(800, (k) => {
      if (k < 0.18) {
        wrist.copy(MOUTH).add(V(0, 0.022, -0.02));
        this.dealer.hold('L', wrist, 0.45);
      } else if (k < 0.45) {
        const e = ease((k - 0.18) / 0.27);
        card.position.lerpVectors(MOUTH, mid, e);
        card.position.y += Math.sin(e * Math.PI) * 0.035;
        card.quaternion.slerpQuaternions(q0, flat.clone().multiply(turn), e);
        this.dealer.hold('L', card.position.clone().add(V(0.02, 0.014, -0.045)), 0.6);
        if (right) this.dealer.hold('R', mid.clone().add(V(-0.03, 0.02, -0.04)), 0.45);
      } else {
        if (held !== side) {
          held = side;
          if (right) this.dealer.hold('L', null);
        }
        const e = out((k - 0.45) / 0.55);
        const slide = (k - 0.45) / 0.55;
        card.position.lerpVectors(mid, p, e);
        card.position.y = T.MathUtils.lerp(mid.y, p.y, e) + Math.sin(Math.min(1, slide * 1.15) * Math.PI) * (code ? 0.045 : 0.012);
        const from = flat.clone().multiply(turn);
        card.quaternion.slerpQuaternions(from, code ? q : q.clone().multiply(turn), ease(Math.min(1, slide * 1.25)));
        const reach = ease(Math.min(1, slide * 1.7));
        this.dealer.hold(side, V().lerpVectors(mid, release, reach).add(V(0, 0.02, -0.03)), 0.6 - reach * 0.35);
        if (!landed && slide > 0.72) {
          landed = true;
          onLand();
        }
      }
    }).then(() => {
      this.dealer.hold('L', null);
      this.dealer.hold('R', null);
    });
  }

  // Turn over the hole card.
  flip(code, onFlip = () => {}) {
    const card = this.dealerCards[1];
    if (!card) return Promise.resolve();
    this.setFace(card, code);
    const { p, q } = this.cardHome(-1, 0, 1);
    const q0 = card.quaternion.clone();
    const over = E(0, 0, 0);
    this.dealer.look.copy(p);
    let rung = false;
    return this.tween(850, (k) => {
      const e = ease(T.MathUtils.clamp((k - 0.3) / 0.5, 0, 1));
      card.position.copy(p).setY(p.y + Math.sin(e * Math.PI) * 0.052);
      over.slerpQuaternions(q0, q, e);
      card.quaternion.copy(over);
      this.dealer.hold('R', k < 0.85 ? card.position.clone().add(V(0.02 - e * 0.05, 0.02 + Math.sin(e * Math.PI) * 0.02, -0.05)) : null, 0.5);
      if (e > 0.5 && !rung) {
        rung = true;
        onFlip();
      }
    });
  }

  // The dealer lifts the corner of the hole card to check for blackjack.
  peek() {
    const card = this.dealerCards[1];
    if (!card) return Promise.resolve();
    const { p } = this.cardHome(-1, 0, 1);
    const q0 = card.quaternion.clone();
    this.dealer.look.copy(p);
    return this.tween(1300, (k) => {
      const lift = Math.sin(T.MathUtils.clamp((k - 0.15) / 0.7, 0, 1) * Math.PI);
      card.quaternion.copy(E(lift * 0.32, 0, 0)).multiply(q0);
      card.position.copy(p).setY(p.y + lift * CH * 0.17);
      this.dealer.hold('R', k < 0.9 ? p.clone().add(V(0.01, 0.03 + lift * 0.02, -0.07)) : null, 0.7);
      this.dealer.hold('L', k < 0.9 ? p.clone().add(V(0.05, 0.05, 0.02)) : null, 0.3);
    });
  }

  sweep(onStart = () => {}) {
    const cards = [...this.hands.values()].flat().concat(this.dealerCards);
    this.hands.clear();
    this.dealerCards = [];
    if (!cards.length) return Promise.resolve();
    onStart();
    cards.sort((a, b) => b.position.x - a.position.x);
    const end = DISCARD.clone().setY(Y + 0.06);
    const q = E(-Math.PI / 2, 0.5, 0).multiply(E(0, Math.PI, 0));
    const jobs = cards.map((c, n) => {
      const p0 = c.position.clone();
      const q0 = c.quaternion.clone();
      const mid = V(-0.1, Y + 0.05, -0.02);
      return this.tween(620, (k) => {
        const e = ease(k);
        const a = V().lerpVectors(p0, mid, e);
        const b = V().lerpVectors(mid, end, e);
        c.position.lerpVectors(a, b, e);
        c.quaternion.slerpQuaternions(q0, q, ease(Math.min(1, k * 1.3)));
      }, (n / cards.length) * 380).then(() => this.scene.remove(c));
    });
    this.dealer.look.set(-0.2, Y, 0.1);
    jobs.push(this.tween(1000, (k) => {
      const x = T.MathUtils.lerp(0.35, -0.6, ease(k));
      this.dealer.hold('R', k < 0.95 ? V(x, Y + 0.05, -0.08 - Math.max(0, k - 0.6) * 0.3) : null, 0.4);
    }));
    return Promise.all(jobs);
  }

  shuffle(onCut = () => {}) {
    this.setUsed(0);
    this.dealer.look.copy(SHOE);
    let n = 0;
    return this.tween(3000, (k) => {
      const w = Math.sin(k * 34) * 0.03;
      this.dealer.hold('L', k < 0.95 ? V(0.5 + w, Y + 0.09, -0.24) : null, 0.7);
      this.dealer.hold('R', k < 0.95 ? V(0.36 - w, Y + 0.07, -0.2) : null, 0.7);
      if (k * 9 > n) {
        n++;
        onCut();
      }
    });
  }

  // ---------- Chips ----------

  static split(amount) {
    const list = [];
    for (const n of [...CHIPS].reverse()) {
      while (amount >= n && list.length < 14) {
        list.push(n);
        amount -= n;
      }
    }
    return list;
  }

  makeStack(amount) {
    const g = new T.Group();
    Scene.split(amount).forEach((n, k) => {
      const m = new T.Mesh(this.chipGeo, this.chipMats[n]);
      m.position.set((Math.random() - 0.5) * 0.0022, CHIP_H * (k + 0.5) + 0.0006, (Math.random() - 0.5) * 0.0022);
      m.rotation.y = Math.random() * 6;
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    });
    g.userData.amount = amount;
    this.scene.add(g);
    return g;
  }

  chipHome(key) {
    const [kind, i, h = 0] = key.split(':');
    const n = Number(i);
    if (kind === 'bet') return spot(n, 0.845, Number(h) * 0.052);
    if (kind === 'pp') return spot(n, 0.84, -0.095);
    if (kind === 'tp') return spot(n, 0.84, 0.095);
    if (kind === 'ins') return spot(n, 0.52);
    return spot(n, 0.95);
  }

  // Make the chips at a spot worth this much, sliding in from the player.
  setStack(key, amount, from = 'player') {
    const old = this.stacks.get(key);
    if ((old?.userData.amount ?? 0) === amount) return Promise.resolve();
    if (old) this.scene.remove(old);
    this.stacks.delete(key);
    if (!amount) return Promise.resolve();
    const g = this.makeStack(amount);
    this.stacks.set(key, g);
    const home = this.chipHome(key);
    if (from === 'none') {
      g.position.copy(home);
      return Promise.resolve();
    }
    const seat = Number(key.split(':')[1]);
    const start = from === 'dealer' ? TRAY : old ? home.clone().setY(Y + 0.03) : spot(seat, 1.02).setY(Y + 0.05);
    g.position.copy(start);
    return this.tween(old ? 160 : 380, (k) => {
      g.position.lerpVectors(start, home, out(k));
      if (!old) g.position.y += Math.sin(k * Math.PI) * 0.03;
    });
  }

  take(key) {
    const g = this.stacks.get(key);
    if (!g) return Promise.resolve();
    this.stacks.delete(key);
    const from = g.position.clone();
    const hand = from.x > 0 ? 'L' : 'R';
    this.dealer.look.copy(from);
    return this.tween(560, (k) => {
      const e = ease(k);
      g.position.lerpVectors(from, TRAY, e);
      g.position.y = Y + Math.sin(e * Math.PI) * 0.012;
      const p = g.position.clone();
      const r = Math.min(1, 0.36 / Math.max(0.01, Math.hypot(p.x, p.z + 0.3)));
      this.dealer.hold(hand, k < 0.95 ? V(p.x * r, Y + 0.045, -0.3 + (p.z + 0.3) * r) : null, 0.7);
    }).then(() => this.scene.remove(g));
  }

  // Winnings come from the tray, sit beside the bet, then both go home.
  async payOut(key, amount) {
    const home = this.chipHome(key);
    const seat = Number(key.split(':')[1]);
    const a = ANGLES[seat];
    const g = this.makeStack(amount);
    const beside = home.clone().add(V(-Math.cos(a) * 0.052, 0, Math.sin(a) * 0.052));
    const hand = home.x > 0 ? 'L' : 'R';
    this.dealer.look.copy(home);
    await this.tween(480, (k) => {
      const e = ease(k);
      g.position.lerpVectors(TRAY, beside, e);
      g.position.y = Y + Math.sin(e * Math.PI) * 0.02;
      const p = g.position;
      const r = Math.min(1, 0.36 / Math.max(0.01, Math.hypot(p.x, p.z + 0.3)));
      this.dealer.hold(hand, k < 0.95 ? V(p.x * r, Y + 0.05, -0.3 + (p.z + 0.3) * r) : null, 0.6);
    });
    return g;
  }

  goHome(groups, seat) {
    const end = spot(seat, 1.03).setY(Y + 0.045);
    return Promise.all(groups.filter(Boolean).map((g) => {
      const from = g.position.clone();
      for (const [k, v] of this.stacks) if (v === g) this.stacks.delete(k);
      return this.tween(460, (k) => {
        g.position.lerpVectors(from, end, ease(k));
        g.position.y += Math.sin(k * Math.PI) * 0.03;
      }).then(() => this.scene.remove(g));
    }));
  }

  // Put everything where a fresh snapshot says it is, without any animation.
  place(state) {
    this.moves.splice(0).forEach((m) => m.done());
    for (const c of [...this.hands.values()].flat().concat(this.dealerCards)) this.scene.remove(c);
    this.hands.clear();
    this.dealerCards = [];
    for (const g of this.stacks.values()) this.scene.remove(g);
    this.stacks.clear();
    const put = (i, h, code, count) => {
      const list = this.listOf(i, h);
      const { p, q } = this.cardHome(i, h, list.length, count);
      const c = this.makeCard(code);
      c.position.copy(p);
      c.quaternion.copy(code ? q : q.clone().multiply(E(0, Math.PI, 0)));
      c.userData.to = p;
      list.push(c);
    };
    state.dealer.forEach((c) => put(-1, 0, c));
    state.seats.forEach((s, i) => {
      if (!s) return;
      s.hands.forEach((hand, h) => {
        hand.cards.forEach((c) => put(i, h, c, s.hands.length));
        if (!hand.result) this.setStack(`bet:${i}:${h}`, hand.bet, 'none');
      });
      if (state.phase === 'bet') {
        this.setStack(`bet:${i}:0`, s.bet, 'none');
        this.setStack(`pp:${i}`, s.pp, 'none');
        this.setStack(`tp:${i}`, s.tp, 'none');
      }
      if (s.ins && state.hidden !== false && state.phase === 'play') this.setStack(`ins:${i}`, s.ins, 'none');
    });
    this.setUsed(state.used);
  }
}
