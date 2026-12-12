import * as THREE from 'three';
import { Entity, mat } from '../core/entity.js';
import { round } from '../utils/photo.js';

const D2R = THREE.MathUtils.degToRad;

const DEFAULTS = {
  __name: '人物',
  gender: 'female',
  build: 'average',
  height: 1.65,
  skin: '#d9a77f',
  hair: 'long',
  hairColor: '#2a1b12',
  top: 'longsleeve',
  topColor: '#e8e4dc',
  bottom: 'pants',
  bottomColor: '#2c3440',
  shoes: '#1a1a1a',
  pose: 'stand',
  seatHeight: 0.45,
  torsoYaw: 0,
  headYaw: 0,
  headPitch: 0,
  headRoll: 0,
  armL: 0,
  armR: 0,
  faceImage: null,
  bodyImage: null,
  standee: false,
  description: ''
};

export const SKIN_TONES = { '#f3d3bd': '白皙', '#e6b896': '自然', '#d9a77f': '小麥', '#b07a52': '健康', '#7a4a2e': '深膚', '#4a2c1c': '黝黑' };

export const POSES = {
  stand: '站姿・自然',
  contra: '站姿・重心單腳（對立式）',
  hips: '站姿・雙手叉腰',
  crossed: '站姿・雙手抱胸',
  pocket: '站姿・單手插口袋',
  walk: '走路',
  sitChair: '坐姿・椅子/箱子',
  sitCross: '坐姿・翹腳',
  sitFloor: '坐姿・地上',
  lean: '站姿・倚靠'
};

const TOPS = { tshirt: 'T 恤', longsleeve: '長袖上衣/襯衫', tank: '背心', suit: '西裝外套', hoodie: '連帽衣', dress: '洋裝（連身）', gown: '長禮服（連身）' };
const BOTTOMS = { pants: '長褲', shorts: '短褲', skirt: '短裙', longskirt: '長裙' };
const HAIRS = { short: '短髮', long: '長髮', bun: '包頭', ponytail: '馬尾', buzz: '平頭', bald: '光頭' };

/** 姿勢：各關節旋轉 (度) + 骨盆高度 */
function poseData(pose, seat) {
  const P = {
    pelvisY: null, pelvis: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0],
    hipL: [0, 0, 0], hipR: [0, 0, 0], kneeL: [0, 0, 0], kneeR: [0, 0, 0],
    shL: [0, 0, 6], shR: [0, 0, -6], elL: [-8, 0, 0], elR: [-8, 0, 0]
  };
  switch (pose) {
    case 'contra':
      Object.assign(P, { pelvis: [0, 0, 4], spine: [0, 0, -5], hipL: [0, 0, -4], hipR: [-6, 0, -2], kneeR: [14, 0, 0], shL: [0, 0, 8], shR: [0, 0, -9] });
      break;
    case 'hips':
      Object.assign(P, { shL: [8, 0, 42], shR: [8, 0, -42], elL: [-20, 0, -95], elR: [-20, 0, 95] });
      // 手肘往後彎、前臂向內
      P.elL = [-10, 75, 0]; P.elR = [-10, -75, 0];
      break;
    case 'crossed':
      Object.assign(P, { shL: [-35, 0, 12], shR: [-38, 0, -12], elL: [-110, 0, -20], elR: [-105, 0, 22] });
      P.elL = [-105, -15, 0]; P.elR = [-100, 15, 0];
      break;
    case 'pocket':
      Object.assign(P, { shR: [10, 0, -14], elR: [-25, 0, 0], shL: [-5, 0, 7] });
      break;
    case 'walk':
      Object.assign(P, { hipL: [-22, 0, 0], hipR: [16, 0, 0], kneeR: [22, 0, 0], kneeL: [6, 0, 0], shL: [18, 0, 6], shR: [-20, 0, -6], elR: [-25, 0, 0], spine: [0, 4, 0] });
      break;
    case 'sitChair':
      Object.assign(P, { pelvisY: seat + 0.1, hipL: [-88, 0, -3], hipR: [-88, 0, 3], kneeL: [85, 0, 0], kneeR: [85, 0, 0], shL: [-25, 0, 10], shR: [-25, 0, -10], elL: [-45, 0, 0], elR: [-45, 0, 0], spine: [4, 0, 0] });
      break;
    case 'sitCross':
      Object.assign(P, { pelvisY: seat + 0.1, hipL: [-88, 0, -3], hipR: [-100, -10, 16], kneeL: [85, 0, 0], kneeR: [70, 0, 0], shL: [-25, 0, 10], shR: [-30, 0, -14], elL: [-50, 0, 0], elR: [-50, 0, 0], spine: [2, 0, 0] });
      break;
    case 'sitFloor':
      Object.assign(P, { pelvisY: 0.1, hipL: [-75, 0, -12], hipR: [-75, 0, 12], kneeL: [110, 0, 0], kneeR: [110, 0, 0], shL: [-20, 0, 25], shR: [-20, 0, -25], elL: [-30, 0, 0], elR: [-30, 0, 0], spine: [8, 0, 0] });
      break;
    case 'lean':
      Object.assign(P, { pelvis: [0, 0, 6], spine: [-6, 0, -8], hipL: [10, 0, -5], hipR: [-15, 0, 12], kneeR: [10, 0, 0], shL: [0, 0, 12], shR: [-10, 0, -10], elR: [-30, 0, 0] });
      break;
    default: break;
  }
  return P;
}


// ---------- 頭部雕刻：在球體上加入鼻樑、眉骨、眼窩、顴骨、嘴唇、下巴，讓光影（鼻影、林布蘭三角）正確 ----------
const FEATURES = [
  // [cx, cy, sx, sy, amp]
  [0, 0.06, 0.07, 0.16, 0.10],     // 鼻樑
  [0, -0.17, 0.11, 0.09, 0.24],    // 鼻頭
  [-0.12, -0.2, 0.06, 0.05, 0.06], [0.12, -0.2, 0.06, 0.05, 0.06], // 鼻翼
  [-0.34, 0.1, 0.13, 0.11, -0.10], [0.34, 0.1, 0.13, 0.11, -0.10], // 眼窩
  [-0.3, 0.29, 0.2, 0.07, 0.06], [0.3, 0.29, 0.2, 0.07, 0.06],     // 眉骨
  [-0.47, -0.1, 0.15, 0.13, 0.06], [0.47, -0.1, 0.15, 0.13, 0.06], // 顴骨
  [0, -0.42, 0.2, 0.06, 0.06],     // 嘴唇
  [0, -0.31, 0.06, 0.04, -0.03],   // 人中
  [0, -0.68, 0.2, 0.1, 0.07]       // 下巴
];
function faceDisp(x, y) {
  let d = 0;
  for (const [cx, cy, sx, sy, a] of FEATURES) d += a * Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2) / 2);
  return d;
}
function sculptHead(HS, fem) {
  const g = new THREE.SphereGeometry(1, 72, 54);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    let r = 1;
    if (v.z > 0) r += faceDisp(v.x, v.y) * Math.min(1, v.z * 2.2);
    // 下顎收窄、後腦較圓
    let sx = 1;
    if (v.y < -0.15) sx = 1 - (fem ? 0.32 : 0.22) * Math.min(1, (-v.y - 0.15) / 0.8) * (0.4 + 0.6 * Math.max(0, v.z));
    if (v.y < -0.55 && v.z < 0.2) r *= 0.92;
    pos.setXYZ(i, v.x * r * sx * HS[0], v.y * r * HS[1], v.z * r * HS[2]);
  }
  g.computeVertexNormals();
  return g;
}
/** 臉上某點（單位球座標）的實際位置（頭部網格的區域座標） */
function facePoint(HS, x, y, push = 0) {
  const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
  const r = 1 + faceDisp(x, y) * Math.min(1, z * 2.2);
  let sx = 1;
  return new THREE.Vector3(x * r * sx * HS[0], y * r * HS[1], z * r * HS[2] + push);
}

export class PersonEntity extends Entity {
  constructor(data = {}) {
    super('person', DEFAULTS, data);
    this.gizmo.translate.y = false;
    this.textures = {};
    this.build();
  }

  build() {
    const p = this.params;
    this.clearChildren();
    this.bones = {};
    if (p.standee && p.bodyImage) return this.buildStandee();

    const S = p.height / 1.7;
    const fem = p.gender === 'female';
    const bw = { slim: 0.88, average: 1, broad: 1.15 }[p.build] || 1;
    const shoulderW = (fem ? 0.17 : 0.2) * bw;
    const hipW = (fem ? 0.1 : 0.095) * bw;

    const skin = mat(p.skin, { roughness: 0.55 });
    const topM = mat(p.topColor, { roughness: 0.85 });
    const botM = mat(p.bottomColor, { roughness: 0.85 });
    const shoeM = mat(p.shoes, { roughness: 0.5 });
    const hairM = mat(p.hairColor, { roughness: 0.6 });

    const isDress = p.top === 'dress' || p.top === 'gown';
    const longSleeve = ['longsleeve', 'suit', 'hoodie', 'gown'].includes(p.top) ? true : false;
    const shortSleeve = p.top === 'tshirt' || p.top === 'dress';
    const legsCovered = !isDress && (p.bottom === 'pants');
    const thighCovered = !isDress && (p.bottom === 'pants' || p.bottom === 'shorts');

    const capsule = (r, len, m, sx = 1, sz = 1) => {
      const g = new THREE.CapsuleGeometry(r, len, 6, 16);
      const mesh = new THREE.Mesh(g, m); mesh.scale.set(sx, 1, sz); return mesh;
    };
    const B = (name, parent, pos) => { const g = new THREE.Group(); g.name = name; g.position.set(...pos); parent.add(g); this.bones[name] = g; return g; };

    const scaler = new THREE.Group(); scaler.scale.setScalar(S); this.root.add(scaler); this.scaler = scaler;

    const pelvis = B('pelvis', scaler, [0, 0.92, 0]);
    const pelvisMesh = capsule(0.11, 0.08, isDress ? topM : botM, 1.6 * bw * (fem ? 1.08 : 1), 0.95);
    pelvisMesh.rotation.z = Math.PI / 2; pelvisMesh.scale.set(0.95, 1.55 * bw * (fem ? 1.08 : 1), 0.95);
    pelvisMesh.position.y = 0.0; pelvis.add(pelvisMesh);

    const spine = B('spine', pelvis, [0, 0.06, 0]);
    // 腰
    const waist = capsule(0.1, 0.12, topM, 1.35 * bw * (fem ? 0.92 : 1), 0.85); waist.position.y = 0.1; spine.add(waist);
    const chest = B('chest', spine, [0, 0.2, 0]);
    const chestMesh = capsule(0.12, 0.12, topM, 1.45 * bw * (fem ? 0.95 : 1.08), 0.82); chestMesh.position.y = 0.06; chest.add(chestMesh);
    if (fem) {
      [-1, 1].forEach(x => { const b = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), topM); b.position.set(x * 0.06, 0.05, 0.075); b.scale.set(1, 0.9, 0.8); chest.add(b); });
    }
    if (p.top === 'suit') {
      const lapel = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 3), mat('#f2f2f2', { roughness: 0.7 }));
      lapel.position.set(0, 0.07, 0.1); lapel.rotation.set(Math.PI, 0, 0); lapel.scale.z = 0.3; chest.add(lapel);
    }
    if (p.top === 'hoodie') {
      const hood = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.035, 8, 16), topM); hood.rotation.x = Math.PI / 2 - 0.3; hood.position.set(0, 0.2, -0.03); chest.add(hood);
    }
    // 頸、頭
    const neck = B('neck', chest, [0, 0.21, 0]);
    const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 12), skin); neckMesh.position.y = 0.03; neck.add(neckMesh);
    const head = B('head', neck, [0, 0.08, 0]);
    const HS = [fem ? 0.088 : 0.092, 0.112, 0.098]; // 頭部半徑 (x,y,z)
    const headGeo = sculptHead(HS, fem);
    const headMesh = new THREE.Mesh(headGeo, skin); headMesh.position.set(0, 0.1, 0.005); head.add(headMesh);
    this.headGeo = headGeo; this.HS = HS;
    // 五官（眼睛嵌在眼窩裡）
    const eyeW = mat('#f2f0ea', { roughness: 0.15 }), eyeD = mat('#24160c', { roughness: 0.1 });
    [-1, 1].forEach(x => {
      const ep = facePoint(HS, x * 0.34, 0.1, -0.012); ep.y += 0.1; ep.z += 0.005;
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 14, 10), eyeW); e.position.copy(ep); head.add(e);
      const pu = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 10, 8), eyeD); pu.position.copy(ep).add(new THREE.Vector3(0, 0, 0.0095)); head.add(pu);
      const bp = facePoint(HS, x * 0.33, 0.3, 0.004); bp.y += 0.1; bp.z += 0.005;
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.0045, 0.008), hairM); brow.position.copy(bp); brow.rotation.set(-0.3, x * 0.15, -x * 0.1); head.add(brow);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), skin); ear.scale.set(0.5, 1.1, 0.8); ear.position.set(x * HS[0] * 0.98, 0.095, -0.005); head.add(ear);
    });
    const lp = facePoint(HS, 0, -0.42, 0.0); lp.y += 0.1; lp.z += 0.005;
    const lips = new THREE.Mesh(new THREE.CapsuleGeometry(0.0065, 0.024, 4, 8), mat(fem ? '#b0545a' : '#a86a60', { roughness: 0.4 })); lips.rotation.z = Math.PI / 2; lips.position.copy(lp); lips.scale.z = 0.7; head.add(lips);
    // 臉部照片
    if (p.faceImage) this.addFaceImage(head);
    this.buildHair(head, hairM, p.hair, fem);

    // 手臂
    const arm = (side) => {
      const x = side * shoulderW;
      const sh = B(side < 0 ? 'shR' : 'shL', chest, [x, 0.15, 0]);
      const delt = new THREE.Mesh(new THREE.SphereGeometry(0.052 * bw, 12, 10), p.top === 'tank' ? skin : topM); sh.add(delt);
      const upper = capsule(0.042 * bw, 0.2, (longSleeve || shortSleeve) ? topM : skin); upper.position.y = -0.14; sh.add(upper);
      const el = B(side < 0 ? 'elR' : 'elL', sh, [0, -0.28, 0]);
      const fore = capsule(0.035 * bw, 0.18, longSleeve ? topM : skin); fore.position.y = -0.12; el.add(fore);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), skin); hand.scale.set(0.7, 1.25, 0.45); hand.position.y = -0.29; el.add(hand);
    };
    arm(1); arm(-1);

    // 腿
    const leg = (side) => {
      const hip = B(side < 0 ? 'hipR' : 'hipL', pelvis, [side * hipW, -0.04, 0]);
      const thigh = capsule(0.068 * bw * (fem ? 1.05 : 1), 0.28, thighCovered ? botM : skin); thigh.position.y = -0.21; hip.add(thigh);
      const knee = B(side < 0 ? 'kneeR' : 'kneeL', hip, [0, -0.42, 0]);
      const shin = capsule(0.05 * bw, 0.3, legsCovered ? botM : skin); shin.position.y = -0.2; knee.add(shin);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 0.24), shoeM); foot.position.set(0, -0.395, 0.05); knee.add(foot);
    };
    leg(1); leg(-1);

    // 裙子 / 洋裝
    const skirtLen = p.top === 'gown' ? 0.9 : p.top === 'dress' ? 0.5 : p.bottom === 'longskirt' ? 0.82 : p.bottom === 'skirt' ? 0.36 : 0;
    if (skirtLen) {
      const m = isDress ? topM : botM;
      const sitting = p.pose.startsWith('sit');
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * bw, (sitting ? 0.2 : 0.17 + skirtLen * 0.2) * bw, sitting ? 0.18 : skirtLen, 20, 1, true), m);
      skirt.material = m.clone(); skirt.material.side = THREE.DoubleSide;
      if (sitting) { skirt.position.set(0, -0.06, 0.12); skirt.scale.set(1.1, 1, 1.6); }
      else skirt.position.y = -skirtLen / 2 + 0.04;
      pelvis.add(skirt);
    }

    this.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.applyPose();
  }

  buildHair(head, hairM, style, fem) {
    if (style === 'bald') return;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.102, 24, 16, 0, Math.PI * 2, 0, style === 'buzz' ? 1.25 : 1.45), hairM);
    cap.scale.set(fem ? 0.93 : 0.97, 1.17, 1.04); cap.position.set(0, 0.11, -0.006); cap.rotation.x = -0.25; head.add(cap);
    if (style === 'long') {
      const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.2, 6, 14), hairM);
      back.scale.set(1.15, 1, 0.55); back.position.set(0, -0.02, -0.05); head.add(back);
      [-1, 1].forEach(x => { const s = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.18, 4, 8), hairM); s.position.set(x * 0.078, 0.0, 0.02); head.add(s); });
    }
    if (style === 'bun') { const b = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), hairM); b.position.set(0, 0.2, -0.07); head.add(b); }
    if (style === 'ponytail') { const t = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.2, 4, 8), hairM); t.position.set(0, 0.05, -0.12); t.rotation.x = 0.25; head.add(t); }
  }

  addFaceImage(head) {
    const tex = this.loadTexture('face', this.params.faceImage);
    const src = this.headGeo, HS = this.HS;
    const pos = src.attributes.position, idx = src.index;
    // 取正面頂點，平面投影 UV
    const keep = new Map(); const verts = [], uvs = [], tris = [];
    const ok = i => pos.getZ(i) > HS[2] * 0.25 && Math.abs(pos.getX(i)) < HS[0] * 0.82 && pos.getY(i) < HS[1] * 0.62 && pos.getY(i) > -HS[1] * 0.95;
    const get = i => {
      if (keep.has(i)) return keep.get(i);
      const n = verts.length / 3; keep.set(i, n);
      verts.push(pos.getX(i) * 1.006, pos.getY(i) * 1.006, pos.getZ(i) * 1.006);
      uvs.push(0.5 + pos.getX(i) / (HS[0] * 1.64), 0.5 + (pos.getY(i) + HS[1] * 0.16) / (HS[1] * 1.6));
      return n;
    };
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
      if (ok(a) && ok(b) && ok(c)) tris.push(get(a), get(b), get(c));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(tris); geo.computeVertexNormals();
    const face = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
    face.position.set(0, 0.1, 0.005);
    head.add(face);
    this.faceMesh = face;
  }

  buildStandee() {
    const p = this.params;
    const tex = this.loadTexture('body', p.bodyImage, (t) => {
      const img = t.image; if (!img) return;
      const ar = img.width / img.height;
      if (this.standeeMesh) { this.standeeMesh.scale.set(p.height * ar, p.height, 1); }
    });
    const m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    const img = tex.image; const ar = img && img.width ? img.width / img.height : 0.4;
    mesh.scale.set(p.height * ar, p.height, 1);
    mesh.geometry.translate(0, 0.5, 0);
    mesh.castShadow = mesh.receiveShadow = true;
    this.standeeMesh = mesh;
    this.root.add(mesh);
    // 放一個隱形頭部骨架供對焦/測光
    const head = new THREE.Group(); head.position.set(0, p.height - 0.12, 0); this.root.add(head);
    this.bones = { head };
  }

  loadTexture(slot, dataUrl, onLoad) {
    if (this.textures[slot]?.userData.src === dataUrl) return this.textures[slot];
    const tex = new THREE.TextureLoader().load(dataUrl, t => { onLoad?.(t); });
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.src = dataUrl; tex.userData.shared = true;
    this.textures[slot] = tex;
    return tex;
  }

  applyPose() {
    const p = this.params, b = this.bones;
    if (!b.pelvis) return;
    const P = poseData(p.pose, p.seatHeight / (p.height / 1.7));
    const set = (bone, r) => bone && bone.rotation.set(D2R(r[0]), D2R(r[1]), D2R(r[2]));
    b.pelvis.position.y = P.pelvisY ?? 0.92;
    set(b.pelvis, P.pelvis);
    set(b.spine, [P.spine[0], P.spine[1] + p.torsoYaw * 0.6, P.spine[2]]);
    set(b.chest, [P.chest[0], p.torsoYaw * 0.4, P.chest[2]]);
    ['hipL', 'hipR', 'kneeL', 'kneeR', 'elL', 'elR'].forEach(k => set(b[k], P[k]));
    // 手臂抬起滑桿（往前抬）
    set(b.shL, [P.shL[0] - p.armL, P.shL[1], P.shL[2] + p.armL * 0.15]);
    set(b.shR, [P.shR[0] - p.armR, P.shR[1], P.shR[2] - p.armR * 0.15]);
    b.head.rotation.set(D2R(p.headPitch), D2R(p.headYaw), D2R(p.headRoll), 'YXZ');
    b.neck.rotation.set(D2R(p.headPitch * 0.3), D2R(p.headYaw * 0.3), 0);
  }

  set(key, value) {
    this.params[key] = value;
    const poseOnly = ['torsoYaw', 'headYaw', 'headPitch', 'headRoll', 'armL', 'armR', 'seatHeight'];
    if (poseOnly.includes(key) && this.bones.pelvis) this.applyPose();
    else this.build();
  }

  /** 眼睛世界座標（對焦/測光） */
  getEyePosition() {
    this.root.updateMatrixWorld(true);
    const v = new THREE.Vector3(0, 0.115, 0.09);
    if (this.params.standee) v.set(0, 0.05, 0.05);
    return this.bones.head ? this.bones.head.localToWorld(v) : this.root.position.clone().add(new THREE.Vector3(0, 1.5, 0));
  }

  /** 臉部朝向（世界） */
  getFaceDirection() {
    const q = new THREE.Quaternion();
    (this.bones.head || this.root).getWorldQuaternion(q);
    return new THREE.Vector3(0, 0, 1).applyQuaternion(q).normalize();
  }

  getSchema() {
    const p = this.params;
    const opts = o => Object.entries(o).map(([value, label]) => ({ value, label }));
    const s = [
      { key: 'name', label: '名稱', type: 'text' },
      { type: 'buttons', buttons: [{ id: 'face-camera', label: '🙂 面向相機' }, { id: 'look-camera', label: '👀 只轉頭看鏡頭' }] },
      { type: 'section', label: '姿勢與方向' },
      { key: 'pose', label: '姿勢', type: 'select', options: opts(POSES) },
    ];
    if (p.pose === 'sitChair' || p.pose === 'sitCross') s.push({ key: 'seatHeight', label: '座高', type: 'range', min: 0.2, max: 0.85, step: 0.01, unit: 'm' });
    s.push(
      { key: '__yaw', label: '身體轉向', type: 'range', min: -180, max: 180, step: 1, unit: '°' },
      { key: 'torsoYaw', label: '上身扭轉', type: 'range', min: -45, max: 45, step: 1, unit: '°' },
      { key: 'headYaw', label: '臉部左右', type: 'range', min: -75, max: 75, step: 1, unit: '°' },
      { key: 'headPitch', label: '抬頭/低頭', type: 'range', min: -35, max: 35, step: 1, unit: '°' },
      { key: 'headRoll', label: '歪頭', type: 'range', min: -25, max: 25, step: 1, unit: '°' },
      { key: 'armL', label: '左手抬起', type: 'range', min: -30, max: 160, step: 1, unit: '°' },
      { key: 'armR', label: '右手抬起', type: 'range', min: -30, max: 160, step: 1, unit: '°' },
      { type: 'section', label: '外型' },
      { key: 'gender', label: '性別', type: 'select', options: [{ value: 'female', label: '女' }, { value: 'male', label: '男' }] },
      { key: 'build', label: '體型', type: 'select', options: opts({ slim: '纖瘦', average: '標準', broad: '壯碩' }) },
      { key: 'height', label: '身高', type: 'range', min: 0.9, max: 2.0, step: 0.01, unit: 'm' },
      { key: 'skin', label: '膚色', type: 'swatches', options: Object.entries(SKIN_TONES).map(([value, label]) => ({ value, label })) },
      { key: 'hair', label: '髮型', type: 'select', options: opts(HAIRS) },
      { key: 'hairColor', label: '髮色', type: 'color' },
      { type: 'section', label: '服裝' },
      { key: 'top', label: '上衣', type: 'select', options: opts(TOPS) },
      { key: 'topColor', label: '上衣顏色', type: 'color' },
    );
    if (!(p.top === 'dress' || p.top === 'gown')) s.push(
      { key: 'bottom', label: '下身', type: 'select', options: opts(BOTTOMS) },
      { key: 'bottomColor', label: '下身顏色', type: 'color' });
    s.push(
      { key: 'shoes', label: '鞋子顏色', type: 'color' },
      { type: 'section', label: '照片' },
      { key: 'faceImage', label: '臉部照片（正面）', type: 'image' },
      { key: 'bodyImage', label: '全身照（去背 PNG 最佳）', type: 'image' },
      { key: 'standee', label: '以全身照當人形立牌', type: 'checkbox', disabled: !p.bodyImage },
      { key: 'description', label: '人物描述（給 AI 渲染）', type: 'textarea', placeholder: '例：30 歲亞洲女性、黑色長直髮、自然妝感、米白色亞麻襯衫' },
      { type: 'info', label: '說明', text: '上傳的照片會作為 AI 渲染的人物參考圖，讓成品長相/服裝接近本人。' }
    );
    return s;
  }

  describe() {
    const p = this.params;
    if (p.description) return p.description;
    const g = p.gender === 'female' ? 'woman' : 'man';
    const pose = { stand: 'standing naturally', contra: 'standing with weight on one leg', hips: 'standing with hands on hips', crossed: 'standing with arms crossed', pocket: 'standing with one hand in pocket', walk: 'walking', sitChair: 'sitting on a seat', sitCross: 'sitting with legs crossed', sitFloor: 'sitting on the floor', lean: 'leaning casually' }[p.pose];
    const top = { tshirt: 't-shirt', longsleeve: 'long-sleeve shirt', tank: 'tank top', suit: 'suit jacket', hoodie: 'hoodie', dress: 'dress', gown: 'long evening gown' }[p.top];
    const bottom = (p.top === 'dress' || p.top === 'gown') ? '' : ` and ${p.bottomColor} ${({ pants: 'trousers', shorts: 'shorts', skirt: 'short skirt', longskirt: 'long skirt' })[p.bottom]}`;
    return `a ${round(p.height, 2)}m tall ${g}, ${p.hair} ${p.hairColor} hair, wearing a ${p.topColor} ${top}${bottom}, ${pose}`;
  }
}
