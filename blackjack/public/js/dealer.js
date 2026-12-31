// The dealer: a rigged person whose arms are solved every frame so that the
// hands really follow the cards and chips.
import * as T from '../vendor/three.js';

const V = (x, y, z) => new T.Vector3(x, y, z);
const DOWN = V(0, -1, 0);
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

export class Dealer {
  constructor(gltf, tableY) {
    this.root = gltf.scene;
    this.bones = {};
    this.faces = [];
    this.root.traverse((o) => {
      if (o.isBone) this.bones[o.name] = o;
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
      if (o.morphTargetDictionary) this.faces.push(o);
      const m = o.material;
      const kind = m.name.split('.')[0];
      if (m.map) m.map.anisotropy = 8;
      if (kind === 'skin') Object.assign(m, { roughness: 0.5, envMapIntensity: 0.75 });
      if (kind === 'cloth') Object.assign(m, { roughness: 0.82, envMapIntensity: 0.7, transparent: false, alphaTest: 0.5, side: T.FrontSide });
      if (kind === 'hair') Object.assign(m, { roughness: 0.48, envMapIntensity: 0.7, transparent: false, alphaTest: 0.42, alphaToCoverage: true, depthWrite: true, side: T.DoubleSide });
      if (kind === 'eyebrows' || kind === 'eyelashes') {
        Object.assign(m, { transparent: true, depthWrite: false, roughness: 0.9, envMapIntensity: 0.3 });
        o.castShadow = false;
        o.renderOrder = 3;
      }
      if (kind === 'eyes') {
        Object.assign(m, { roughness: 0.08, transparent: true, envMapIntensity: 1 });
        o.castShadow = false;
        o.renderOrder = 2;
      }
      if (kind === 'teeth') m.color.set('#b9b2a8');
    });
    this.tableY = tableY;
    this.root.position.z = -0.72;
    this.root.updateWorldMatrix(true, true);
    this.root.position.y = 1.555 - this.at('head').y; // everyone deals from the same height
    this.root.updateWorldMatrix(true, true);
    this.rest = new Map(Object.values(this.bones).map((b) => [b, b.quaternion.clone()]));
    this.arms = { L: this.arm('L'), R: this.arm('R') };
    this.face = { smile: 0.3, mouth: 0, blink: 0, brow: 0 };
    this.look = V(0, 1.55, 1.4);
    this.lookNow = this.look.clone();
    this.nextBlink = 2;
    this.lean = 0;
    this.time = 0;
  }

  at(name) {
    return this.bones[name].getWorldPosition(V());
  }

  arm(s) {
    const up = this.bones[`upperarm01${s}`];
    const fore = this.bones[`lowerarm01${s}`];
    const wrist = this.bones[`wrist${s}`];
    const [a, b, c] = [up, fore, wrist].map((o) => o.getWorldPosition(V()));
    // The hand's own axes at rest: along the fingers, and out of the palm.
    const along = this.at(`finger3-1${s}`).sub(c).normalize();
    const across = this.at(`finger2-1${s}`).sub(this.at(`finger5-1${s}`)).normalize();
    const palm = V().crossVectors(across, along).normalize().multiplyScalar(s === 'L' ? -1 : 1);
    const basis = (f, p) => new T.Matrix4().makeBasis(f, p, V().crossVectors(f, p));
    const flat = palm.clone().addScaledVector(along, -palm.dot(along)).normalize();
    const curl = [];
    for (let f = 1; f <= 5; f++) {
      for (let j = 1; j <= 3; j++) {
        const bone = this.bones[`finger${f}-${j}${s}`];
        const q = bone.getWorldQuaternion(new T.Quaternion()).invert();
        const hinge = V().crossVectors(along, flat).normalize();
        curl.push({ bone, f, j, axis: hinge.applyQuaternion(q), rest: bone.quaternion.clone() });
      }
    }
    const side = s === 'L' ? 1 : -1;
    const home = V(side * 0.2, this.tableY + 0.035, -0.4);
    return {
      s, side, up, fore, wrist, curl, a: a.distanceTo(b), b: b.distanceTo(c), home,
      handRest: basis(along, flat), wristRest: wrist.getWorldQuaternion(new T.Quaternion()),
      hand: home.clone(), aim: V(side * -0.35, -0.16, 1).normalize(), grip: 0.35, goal: null, reach: this.at(`finger3-3${s}`).distanceTo(c),
    };
  }

  // Send a hand to a point on the table; the point is where the fingertips go.
  hold(s, point, grip = 0.55) {
    this.arms[s].goal = point ? point.clone() : null;
    this.arms[s].gripGoal = point ? grip : 0.35;
  }

  say(level) {
    this.face.voice = level;
  }

  react(mood) {
    this.mood = { smile: mood === 'happy' ? 1 : mood === 'sorry' ? 0.05 : 0.5, brow: mood === 'sorry' ? 0.7 : mood === 'happy' ? 0.45 : 0, until: this.time + 2.2 };
  }

  spin(name, x, y, z) {
    const bone = this.bones[name];
    if (!bone) return;
    // Turn about the world axes, on top of the resting pose.
    const parent = bone.parent.getWorldQuaternion(new T.Quaternion());
    const turn = new T.Quaternion().setFromEuler(new T.Euler(x, y, z, 'YXZ'));
    bone.quaternion.copy(parent.clone().invert().multiply(turn).multiply(parent).multiply(this.rest.get(bone)));
    bone.updateWorldMatrix(false, false);
  }

  solve(arm) {
    const { up, fore, wrist, a, b, side } = arm;
    up.quaternion.copy(this.rest.get(up));
    fore.quaternion.copy(this.rest.get(fore));
    up.updateWorldMatrix(true, true);
    const shoulder = up.getWorldPosition(V());
    const target = arm.hand.clone().addScaledVector(arm.aim, -arm.reach * 0.86);
    target.y = Math.max(target.y, this.tableY + 0.035);
    const to = target.clone().sub(shoulder);
    const d = Math.min(to.length(), (a + b) * 0.995);
    to.normalize();
    const pole = V(side * 0.75, -0.85, -0.35);
    pole.addScaledVector(to, -pole.dot(to)).normalize();
    const cos = T.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    const elbow = shoulder.clone().addScaledVector(to, a * cos).addScaledVector(pole, a * Math.sqrt(1 - cos * cos));
    const hand = shoulder.clone().addScaledVector(to, d);
    this.point(up, fore.getWorldPosition(V()), elbow);
    this.point(fore, wrist.getWorldPosition(V()), hand);
    const f = arm.aim;
    const palm = DOWN.clone().addScaledVector(f, -DOWN.dot(f)).normalize();
    const m = new T.Matrix4().makeBasis(f, palm, V().crossVectors(f, palm)).multiply(arm.handRest.clone().transpose());
    const q = new T.Quaternion().setFromRotationMatrix(m).multiply(arm.wristRest);
    wrist.quaternion.copy(wrist.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(q));
    for (const c of arm.curl) {
      const base = c.f === 1 ? [0.05, 0.25, 0.3][c.j - 1] : [0.35, 0.7, 0.45][c.j - 1] + (c.f - 2) * 0.05;
      c.bone.quaternion.copy(c.rest).multiply(new T.Quaternion().setFromAxisAngle(c.axis, base * arm.grip));
    }
  }

  // Swing a bone so that a point it carries lands on another point.
  point(bone, from, to) {
    const o = bone.getWorldPosition(V());
    const swing = new T.Quaternion().setFromUnitVectors(from.sub(o).normalize(), to.clone().sub(o).normalize());
    const world = swing.multiply(bone.getWorldQuaternion(new T.Quaternion()));
    bone.quaternion.copy(bone.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(world));
    bone.updateWorldMatrix(false, true);
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    // Hands first, so the body can lean towards whatever they reach for.
    let far = 0;
    let turn = 0;
    for (const arm of Object.values(this.arms)) {
      const idle = arm.home.clone().add(V(Math.sin(t * 0.7 + arm.side) * 0.006, 0, Math.cos(t * 0.5 + arm.side) * 0.006));
      const goal = arm.goal ?? idle;
      const rate = arm.goal ? 17 : 6;
      arm.hand.lerp(goal, 1 - Math.exp(-rate * dt));
      arm.grip = damp(arm.grip, arm.gripGoal ?? 0.35, 10, dt);
      const aim = arm.goal ? V(goal.x * 0.55 - arm.side * 0.1, -0.2, 0.75).normalize() : V(arm.side * -0.35, -0.16, 1).normalize();
      arm.aim.lerp(aim, 1 - Math.exp(-9 * dt)).normalize();
      far = Math.max(far, arm.hand.z + 0.3);
      turn += arm.hand.x - arm.home.x;
    }
    this.lean = damp(this.lean, T.MathUtils.clamp(far * 0.5, 0, 0.22), 7, dt);
    this.turn = damp(this.turn ?? 0, T.MathUtils.clamp(turn * 0.28, -0.3, 0.3), 6, dt);
    const breath = Math.sin(t * 1.5) * 0.008;
    const sway = Math.sin(t * 0.43) * 0.012;
    this.spin('spine05', this.lean * 0.35, this.turn * 0.3, sway);
    this.spin('spine03', this.lean * 0.65 + breath, this.turn * 0.45, 0);
    this.spin('spine01', this.lean * 0.95 + breath, this.turn * 0.7, 0);

    this.lookNow.lerp(this.look, 1 - Math.exp(-5 * dt));
    const head = this.at('head');
    const dir = this.lookNow.clone().sub(head);
    const yaw = T.MathUtils.clamp(Math.atan2(dir.x, dir.z), -0.95, 0.95);
    const pitch = T.MathUtils.clamp(-Math.atan2(dir.y - 0.06, Math.hypot(dir.x, dir.z)), -0.3, 0.6);
    const idleX = Math.sin(t * 0.9) * 0.012;
    // The neck undoes what the leaning body adds, so the eyes stay on target.
    const nod = T.MathUtils.clamp(pitch - this.lean * 1.95, -0.45, 0.6);
    const twist = T.MathUtils.clamp(yaw - this.turn * 1.45, -1, 1);
    this.spin('neck01', nod * 0.25, twist * 0.25, 0);
    this.spin('neck03', nod * 0.35, twist * 0.35, Math.sin(t * 0.37) * 0.015);
    this.spin('head', nod * 0.4 + idleX, twist * 0.4, Math.sin(t * 0.61) * 0.018);
    for (const s of 'LR') this.solve(this.arms[s]);

    // Face: blinking, a resting smile, and a mouth that follows the voice.
    const face = this.face;
    this.nextBlink -= dt;
    if (this.nextBlink < -0.16) this.nextBlink = 1.6 + Math.random() * 4;
    const blink = this.nextBlink < 0 ? Math.sin((-this.nextBlink / 0.16) * Math.PI) : 0;
    const mood = this.mood && t < this.mood.until ? this.mood : { smile: 0.3, brow: 0 };
    face.smile = damp(face.smile, mood.smile, 5, dt);
    face.brow = damp(face.brow, mood.brow, 5, dt);
    face.mouth = damp(face.mouth, face.voice ?? 0, 26, dt);
    const round = (Math.sin(t * 9.3) * 0.5 + 0.5) * face.mouth;
    const set = { blinkL: blink, blinkR: blink, smile: face.smile * (1 - face.mouth * 0.4), open: face.mouth * 0.42, part: face.mouth * 0.2, round: round * 0.45, browUp: face.brow + face.mouth * 0.12 };
    for (const o of this.faces) for (const k in set) if (k in o.morphTargetDictionary) o.morphTargetInfluences[o.morphTargetDictionary[k]] = set[k];
  }
}
