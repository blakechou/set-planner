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
    shL: [0, 0, 8], shR: [0, 0, -8], elL: [-10, 0, 0], elR: [-10, 0, 0]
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

// ---------- 平滑人體：用「斷面放樣」做出連續的軀幹與四肢（取代膠囊拼接） ----------
// 斷面取樣 [y, 半寬 a, 前方深度 bf, 後方深度 bb, 前後位移 z]，依 y 由小到大，Catmull-Rom 平滑插值
function sampleProfile(S, y) {
  if (y <= S[0][0]) return S[0].slice(1);
  if (y >= S[S.length - 1][0]) return S[S.length - 1].slice(1);
  let i = 0; while (S[i + 1][0] < y) i++;
  const p0 = S[Math.max(0, i - 1)], p1 = S[i], p2 = S[i + 1], p3 = S[Math.min(S.length - 1, i + 2)];
  const t = (y - p1[0]) / (p2[0] - p1[0]), t2 = t * t, t3 = t2 * t;
  const out = [];
  for (let k = 1; k < p1.length; k++) {
    const v0 = p0[k], v1 = p1[k], v2 = p2[k], v3 = p3[k];
    out.push(0.5 * (2 * v1 + (-v0 + v2) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 + (-v0 + 3 * v1 - 3 * v2 + v3) * t3));
  }
  return out;
}
/** 沿 Y 放樣成封閉管狀網格；n = 超橢圓指數（2 = 橢圓，越大越方） */
function loft(S, y0, y1, { steps = 18, radial = 32, n = 2, capBottom = false, capTop = false, offsetY = 0 } = {}) {
  const pos = [], idx = [];
  const ex = 2 / n;
  const ring = y => {
    const [a, bf, bb, z] = sampleProfile(S, y);
    for (let j = 0; j < radial; j++) {
      const th = j / radial * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      pos.push(a * Math.sign(c) * Math.abs(c) ** ex, y - offsetY, (s >= 0 ? bf : bb) * Math.sign(s) * Math.abs(s) ** ex + z);
    }
  };
  for (let i = 0; i <= steps; i++) ring(y0 + (y1 - y0) * i / steps);
  for (let i = 0; i < steps; i++) for (let j = 0; j < radial; j++) {
    const a = i * radial + j, b = i * radial + (j + 1) % radial, c = a + radial, d = b + radial;
    idx.push(a, c, b, b, c, d);
  }
  const cap = (ringI, top) => {
    const base = ringI * radial; let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < radial; j++) { cx += pos[(base + j) * 3]; cy += pos[(base + j) * 3 + 1]; cz += pos[(base + j) * 3 + 2]; }
    const ci = pos.length / 3; pos.push(cx / radial, cy / radial + (top ? 0.004 : -0.004), cz / radial);
    for (let j = 0; j < radial; j++) top ? idx.push(ci, base + (j + 1) % radial, base + j) : idx.push(ci, base + j, base + (j + 1) % radial);
  };
  if (capBottom) cap(0, false);
  if (capTop) cap(steps, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const scaleProfile = (S, sa, sd = sa) => S.map(([y, a, bf, bb, z]) => [y, a * sa, bf * sd, bb * sd, z * sd]);

// 軀幹斷面（以骨盆骨為原點，m）
const TORSO = {
  male: [
    [-0.135, 0.06, 0.05, 0.05, 0], [-0.105, 0.125, 0.08, 0.09, -0.005], [-0.05, 0.162, 0.092, 0.108, -0.008],
    [0.02, 0.155, 0.092, 0.095, -0.002], [0.1, 0.143, 0.09, 0.084, 0.004], [0.18, 0.15, 0.096, 0.085, 0.008],
    [0.27, 0.166, 0.108, 0.09, 0.01], [0.34, 0.176, 0.112, 0.094, 0.01], [0.4, 0.178, 0.098, 0.09, 0],
    [0.44, 0.16, 0.08, 0.08, -0.01], [0.475, 0.105, 0.06, 0.066, -0.014], [0.505, 0.056, 0.048, 0.052, -0.01]
  ],
  female: [
    [-0.135, 0.06, 0.05, 0.05, 0], [-0.105, 0.135, 0.08, 0.1, -0.006], [-0.05, 0.172, 0.09, 0.122, -0.012],
    [0.02, 0.16, 0.088, 0.1, -0.006], [0.1, 0.122, 0.078, 0.074, 0], [0.18, 0.126, 0.082, 0.074, 0.004],
    [0.255, 0.14, 0.098, 0.078, 0.008], [0.31, 0.148, 0.124, 0.083, 0.008], [0.365, 0.152, 0.104, 0.084, 0.002],
    [0.41, 0.148, 0.08, 0.074, -0.008], [0.45, 0.098, 0.058, 0.058, -0.012], [0.48, 0.05, 0.043, 0.046, -0.008]
  ]
};
const UPPER_ARM = [[-0.29, 0.033, 0.032, 0.032, 0], [-0.24, 0.036, 0.035, 0.035, 0], [-0.14, 0.041, 0.041, 0.039, 0.003], [-0.06, 0.044, 0.043, 0.043, 0], [-0.01, 0.043, 0.044, 0.044, 0], [0.025, 0.026, 0.03, 0.03, 0]];
const FOREARM = [[-0.252, 0.022, 0.019, 0.019, 0], [-0.2, 0.026, 0.023, 0.023, 0], [-0.1, 0.034, 0.03, 0.03, 0], [-0.04, 0.038, 0.034, 0.034, 0], [0.012, 0.033, 0.032, 0.032, 0]];
// 手掌：手臂自然下垂時掌心朝身體，所以 x 是厚度、z 是寬度
const HAND = [[-0.43, 0.006, 0.008, 0.008, 0], [-0.415, 0.011, 0.026, 0.026, 0], [-0.37, 0.014, 0.039, 0.039, 0], [-0.315, 0.019, 0.043, 0.041, 0], [-0.275, 0.02, 0.035, 0.033, 0], [-0.245, 0.018, 0.024, 0.024, 0]];
const THIGH = [[-0.43, 0.047, 0.049, 0.047, 0], [-0.36, 0.051, 0.052, 0.05, 0.002], [-0.25, 0.064, 0.066, 0.062, 0.004], [-0.12, 0.077, 0.078, 0.076, 0.002], [-0.02, 0.084, 0.08, 0.086, -0.004], [0.04, 0.072, 0.068, 0.074, -0.004]];
const SHIN = [[-0.395, 0.029, 0.03, 0.03, 0], [-0.34, 0.032, 0.032, 0.033, 0], [-0.22, 0.04, 0.038, 0.046, -0.006], [-0.12, 0.05, 0.043, 0.058, -0.01], [-0.04, 0.049, 0.046, 0.05, -0.002], [0.02, 0.047, 0.047, 0.047, 0]];
const PANT_SHIN = [[-0.4, 0.052, 0.054, 0.054, 0], [-0.3, 0.053, 0.054, 0.055, -0.002], [-0.15, 0.056, 0.052, 0.062, -0.006], [-0.04, 0.054, 0.052, 0.054, -0.002], [0.02, 0.052, 0.052, 0.052, 0]];
// 鞋：沿腳的前後方向放樣（[前後, 半寬, 下, 上, 位移]）
const SHOE = [[-0.075, 0.016, 0.022, 0.02, 0], [-0.06, 0.034, 0.034, 0.046, 0], [-0.01, 0.04, 0.035, 0.058, 0], [0.06, 0.046, 0.035, 0.036, 0], [0.13, 0.048, 0.035, 0.026, 0], [0.18, 0.038, 0.033, 0.02, 0], [0.205, 0.012, 0.018, 0.01, 0.004]];

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
/** 頭髮外殼：每個方位角由頭頂往下長到髮際線，邊緣平滑 */
function hairShell(HS, style, fem) {
  const long = style === 'long';
  const thick = style === 'buzz' ? 1.03 : 1.07;
  const frontT = x => (fem ? 0.6 : 0.62) - 0.34 * x * x;
  const sideT = long ? -0.3 : style === 'buzz' ? 0.22 : 0.14;
  const backT = long ? -0.6 : style === 'buzz' ? -0.36 : -0.48;
  const thrAt = (x, z) => z > 0 ? sideT + (frontT(x) - sideT) * smooth(0.1, 0.6, z) : sideT + (backT - sideT) * smooth(0.0, 0.6, -z);
  const RA = 72, RP = 26, pos = [], idx = [];
  for (let i = 0; i <= RP; i++) for (let j = 0; j < RA; j++) {
    const al = j / RA * Math.PI * 2, sx0 = Math.sin(al), cz0 = Math.cos(al);
    const thMax = Math.acos(Math.max(-0.98, Math.min(0.98, thrAt(sx0, cz0))));
    const th = thMax * (i / RP) ** 0.9;
    const x = Math.sin(th) * sx0, y = Math.cos(th), z = Math.sin(th) * cz0;
    const edge = i / RP;
    // 越往髮梢越貼近頭皮，邊緣不會像安全帽一樣翹起
    const r = (1 + (thick - 1) * (1 - 0.55 * edge ** 3)) * (1 + 0.03 * Math.max(0, y)) * (z < 0 ? 1 + 0.025 * -z : 1);
    let k = 1;
    if (y < -0.15 && !long) k = 1 - 0.18 * Math.min(1, (-y - 0.15) / 0.8);
    pos.push(x * r * k * HS[0], y * r * HS[1], z * r * HS[2]);
  }
  for (let i = 0; i < RP; i++) for (let j = 0; j < RA; j++) {
    const a = i * RA + j, b = i * RA + (j + 1) % RA, c = a + RA, d = b + RA;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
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
    const bw = { slim: 0.9, average: 1, broad: 1.13 }[p.build] || 1;
    const limb = bw * (fem ? 0.9 : 1);
    const shoulderW = (fem ? 0.163 : 0.19) * bw;
    const hipW = (fem ? 0.092 : 0.09) * bw;

    const fabric = (c, o = {}) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.82, sheen: 0.5, sheenRoughness: 0.75, sheenColor: new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.25), ...o });
    const skin = new THREE.MeshPhysicalMaterial({ color: p.skin, roughness: 0.5, sheen: 0.25, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffd8c4'), clearcoat: 0.04, clearcoatRoughness: 0.6 });
    const topM = fabric(p.topColor, p.top === 'suit' ? { roughness: 0.7, sheen: 0.3 } : p.top === 'gown' ? { roughness: 0.45, sheen: 0.8, sheenRoughness: 0.35 } : {});
    const botM = fabric(p.bottomColor, p.bottom === 'pants' ? { roughness: 0.78 } : {});
    const shoeM = new THREE.MeshPhysicalMaterial({ color: p.shoes, roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.4 });
    const hairM = new THREE.MeshPhysicalMaterial({ color: p.hairColor, roughness: 0.42, sheen: 0.6, sheenRoughness: 0.4, sheenColor: new THREE.Color(p.hairColor).lerp(new THREE.Color('#ffffff'), 0.35), side: THREE.DoubleSide });

    const isDress = p.top === 'dress' || p.top === 'gown';
    const longSleeve = ['longsleeve', 'suit', 'hoodie', 'gown'].includes(p.top);
    const shortSleeve = p.top === 'tshirt' || p.top === 'dress';
    const legsCovered = !isDress && p.bottom === 'pants';
    const thighCovered = !isDress && (p.bottom === 'pants' || p.bottom === 'shorts');
    const openNeck = ['tshirt', 'tank', 'dress', 'gown'].includes(p.top);

    const mesh = (g, m, parent, pos) => { const o = new THREE.Mesh(g, m); if (pos) o.position.set(...pos); parent.add(o); return o; };
    const B = (name, parent, pos) => { const g = new THREE.Group(); g.name = name; g.position.set(...pos); parent.add(g); this.bones[name] = g; return g; };

    const scaler = new THREE.Group(); scaler.scale.setScalar(S); this.root.add(scaler); this.scaler = scaler;

    // ---- 軀幹：同一條輪廓切成骨盆／腰／胸三段，接縫處斷面完全相同 ----
    const T = scaleProfile(TORSO[fem ? 'female' : 'male'], bw, 0.5 + 0.5 * bw);
    const N = 2.35;
    const pelvis = B('pelvis', scaler, [0, 0.92, 0]);
    mesh(loft(T, -0.135, 0.06, { n: N, steps: 14, capBottom: true }), isDress ? topM : botM, pelvis);
    const spine = B('spine', pelvis, [0, 0.06, 0]);
    mesh(loft(T, 0.06, 0.26, { n: N, steps: 12, offsetY: 0.06 }), topM, spine);
    const chest = B('chest', spine, [0, 0.2, 0]);
    const neckY = fem ? 0.44 : 0.455;
    mesh(loft(T, 0.26, neckY, { n: N, steps: 14, offsetY: 0.26 }), topM, chest);
    mesh(loft(T, neckY, fem ? 0.48 : 0.505, { n: N, steps: 5, offsetY: 0.26 }), openNeck ? skin : topM, chest);
    if (p.top === 'tank') { // 背心：肩膀露出
      [-1, 1].forEach(x => { const s = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), skin); s.scale.set(1.15 * bw, 0.75, 0.9); s.position.set(x * (shoulderW - 0.03), 0.14, -0.005); chest.add(s); });
    }
    if (p.top === 'suit') { // 西裝：V 領內搭白襯衫
      // 貼著胸口曲面的 V 形，才不會陷進身體或浮在外面
      const pos = [], idx = [], ROWS = 14, COLS = 8, y0 = 0.33, y1 = 0.472;
      for (let i = 0; i <= ROWS; i++) {
        const y = y0 + (y1 - y0) * i / ROWS, half = 0.044 * i / ROWS, [ax, bf, , z] = sampleProfile(T, y);
        for (let j = 0; j <= COLS; j++) {
          const x = half * (j / COLS * 2 - 1);
          pos.push(x, y - 0.26, bf * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / ax, N)), 1 / N) + z + 0.003);
          if (i < ROWS && j < COLS) { const q = i * (COLS + 1) + j, r = q + COLS + 1; idx.push(q, q + 1, r, q + 1, r + 1, r); }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      mesh(g, fabric('#f3f3f1', { roughness: 0.6 }), chest);
    }
    if (p.top === 'hoodie') {
      const hood = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.03, 10, 24), topM);
      hood.rotation.x = Math.PI / 2 - 0.45; hood.position.set(0, 0.235, -0.04); hood.scale.set(1.15, 1, 1); chest.add(hood);
    }

    // ---- 頸、頭 ----
    const neck = B('neck', chest, [0, 0.21, 0]);
    const NECK = [[-0.04, 0.05, 0.048, 0.05, -0.008], [0.03, 0.045, 0.043, 0.045, 0], [0.11, 0.043, 0.042, 0.044, 0.004]];
    mesh(loft(scaleProfile(NECK, fem ? 0.95 : 1.05), -0.04, 0.11, { steps: 6, radial: 24 }), skin, neck);
    const head = B('head', neck, [0, 0.08, 0]);
    const HS = [fem ? 0.086 : 0.09, 0.11, 0.097];
    const headGeo = sculptHead(HS, fem);
    mesh(headGeo, skin, head, [0, 0.1, 0.005]);
    this.headGeo = headGeo; this.HS = HS;
    // 眼睛：小一點、加上眼皮，避免「瞪大眼」的詭異感
    const eyeW = new THREE.MeshPhysicalMaterial({ color: '#ebe5dc', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 });
    const iris = new THREE.MeshPhysicalMaterial({ color: '#2e1d12', roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
    const browM = new THREE.MeshStandardMaterial({ color: new THREE.Color(p.hairColor).multiplyScalar(0.9), roughness: 0.7 });
    [-1, 1].forEach(x => {
      const ep = facePoint(HS, x * 0.34, 0.1, -0.0065); ep.y += 0.1; ep.z += 0.005;
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.0112, 18, 12), eyeW); e.position.copy(ep); head.add(e);
      const ir = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 14, 10), iris); ir.scale.z = 0.5; ir.position.copy(ep).add(new THREE.Vector3(0, 0, 0.0092)); head.add(ir);
      const lid = new THREE.Mesh(new THREE.SphereGeometry(0.0122, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.33), skin);
      lid.position.copy(ep); lid.rotation.x = 0.28; head.add(lid);
      const low = new THREE.Mesh(new THREE.SphereGeometry(0.0118, 18, 6, 0, Math.PI * 2, Math.PI * 0.72, Math.PI * 0.28), skin);
      low.position.copy(ep); low.rotation.x = -0.35; head.add(low);
      const bp = facePoint(HS, x * 0.33, 0.29, 0.002); bp.y += 0.1; bp.z += 0.004;
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(fem ? 0.0017 : 0.0024, fem ? 0.028 : 0.03, 3, 8), browM);
      brow.position.copy(bp); brow.rotation.set(-0.25, x * 0.25, Math.PI / 2 + x * (fem ? 0.12 : 0.06)); head.add(brow);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.021, 14, 10), skin);
      ear.scale.set(0.42, 1.15, 0.75); ear.rotation.y = x * 0.35; ear.position.set(x * HS[0] * 0.97, 0.093, -0.008); head.add(ear);
    });
    const lp = facePoint(HS, 0, -0.42, -0.002); lp.y += 0.1; lp.z += 0.004;
    const lipM = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(p.skin).lerp(new THREE.Color(fem ? '#b4565c' : '#9a5a52'), fem ? 0.55 : 0.35), roughness: 0.35, clearcoat: 0.3 });
    const upLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0045, 0.02, 4, 10), lipM); upLip.rotation.z = Math.PI / 2; upLip.scale.z = 0.45; upLip.position.copy(lp).add(new THREE.Vector3(0, 0.004, 0)); head.add(upLip);
    const loLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0052, 0.016, 4, 10), lipM); loLip.rotation.z = Math.PI / 2; loLip.scale.z = 0.5; loLip.position.copy(lp).add(new THREE.Vector3(0, -0.0065, -0.001)); head.add(loLip);
    if (p.faceImage) this.addFaceImage(head);
    this.buildHair(head, hairM, p.hair, fem);

    // ---- 手臂 ----
    const arm = (side) => {
      const sh = B(side < 0 ? 'shR' : 'shL', chest, [side * shoulderW, 0.135, 0]);
      const sleeveM = p.top === 'tank' ? skin : topM;
      const delt = new THREE.Mesh(new THREE.SphereGeometry(0.044 * limb, 18, 14), (longSleeve || shortSleeve) ? topM : skin);
      delt.scale.set(1, 1.1, 0.95); delt.position.set(-side * 0.014, -0.012, 0); sh.add(delt);
      const UA = scaleProfile(UPPER_ARM, limb);
      if (shortSleeve) {
        mesh(loft(UA, -0.15, 0.025, { steps: 8, radial: 24 }), sleeveM, sh).scale.set(1.12, 1, 1.12);
        mesh(loft(UA, -0.29, -0.15, { steps: 8, radial: 24 }), skin, sh);
      } else mesh(loft(UA, -0.29, 0.025, { steps: 14, radial: 24 }), longSleeve ? topM : skin, sh);
      const el = B(side < 0 ? 'elR' : 'elL', sh, [0, -0.28, 0]);
      mesh(new THREE.SphereGeometry(0.033 * limb, 14, 10), longSleeve ? topM : skin, el);
      mesh(loft(scaleProfile(FOREARM, limb), -0.252, 0.012, { steps: 12, radial: 24 }), longSleeve ? topM : skin, el);
      if (longSleeve) mesh(loft([[-0.255, 0.027 * limb, 0.026 * limb, 0.026 * limb, 0], [-0.2, 0.029 * limb, 0.027 * limb, 0.027 * limb, 0]], -0.255, -0.2, { steps: 2, radial: 24 }), topM, el);
      const handM = skin;
      const hand = mesh(loft(scaleProfile(HAND, fem ? 0.9 : 1), -0.43, -0.245, { steps: 12, radial: 22, capBottom: true }), handM, el);
      hand.rotation.y = side * 0.12;
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105 * (fem ? 0.9 : 1), 0.038, 4, 10), handM);
      thumb.position.set(-side * 0.008, -0.315, 0.034); thumb.rotation.set(0.35, 0, side * 0.25); el.add(thumb);
    };
    arm(1); arm(-1);

    // ---- 腿 ----
    const leg = (side) => {
      const hip = B(side < 0 ? 'hipR' : 'hipL', pelvis, [side * hipW, -0.04, 0]);
      const TH = scaleProfile(THIGH, bw * (fem ? 1.04 : 1));
      if (p.bottom === 'shorts' && !isDress) {
        mesh(loft(scaleProfile(THIGH, bw * 1.08), -0.2, 0.04, { steps: 10, radial: 26 }), botM, hip);
        mesh(loft(TH, -0.43, -0.2, { steps: 10, radial: 26 }), skin, hip);
      } else mesh(loft(legsCovered ? scaleProfile(THIGH, bw * 1.06) : TH, -0.43, 0.04, { steps: 18, radial: 26 }), thighCovered ? botM : skin, hip);
      const knee = B(side < 0 ? 'kneeR' : 'kneeL', hip, [0, -0.42, 0]);
      mesh(new THREE.SphereGeometry((legsCovered ? 0.053 : 0.048) * bw, 16, 12), legsCovered ? botM : skin, knee);
      mesh(loft(scaleProfile(legsCovered ? PANT_SHIN : SHIN, bw), legsCovered ? -0.4 : -0.395, 0.02, { steps: 16, radial: 26 }), legsCovered ? botM : skin, knee);
      // 鞋：沿前後放樣後轉成水平
      const shoeG = loft(scaleProfile(SHOE, fem ? 0.88 : 1, 1), -0.075, 0.205, { steps: 16, radial: 24, n: 2.6, capBottom: true, capTop: true });
      shoeG.rotateX(Math.PI / 2);
      const shoe = mesh(shoeG, shoeM, knee, [0, -0.455 + 0.035, 0.01]);
      shoe.rotation.y = side * 0.06;
    };
    leg(1); leg(-1);

    // ---- 裙子／洋裝 ----
    const skirtLen = p.top === 'gown' ? 0.9 : p.top === 'dress' ? 0.5 : p.bottom === 'longskirt' ? 0.82 : p.bottom === 'skirt' ? 0.36 : 0;
    if (skirtLen) {
      const m = (isDress ? topM : botM).clone(); m.side = THREE.DoubleSide;
      const sitting = p.pose.startsWith('sit');
      const [a0, bf0, bb0, z0] = sampleProfile(T, 0.0);
      if (sitting) {
        const SK = [[-0.1, a0 * 1.15, bf0 + 0.2, bb0 * 1.1, 0.02], [0.06, a0 * 1.02, bf0 * 1.02, bb0 * 1.02, z0]];
        mesh(loft(SK, -0.1, 0.06, { steps: 6, radial: 36 }), m, pelvis);
      } else {
        const flare = skirtLen * (p.top === 'gown' ? 0.32 : 0.24);
        const SK = [[0.06 - skirtLen, (a0 + flare) * 1.04, bf0 + flare, bb0 + flare * 1.1, 0], [0.06 - skirtLen * 0.5, a0 + flare * 0.45, bf0 + flare * 0.4, bb0 + flare * 0.5, z0 * 0.5], [-0.05, a0 * 1.04, bf0 * 1.04, bb0 * 1.04, z0], [0.06, a0 * 1.01, bf0 * 1.01, bb0 * 1.01, z0]];
        mesh(loft(SK, 0.06 - skirtLen, 0.06, { steps: 14, radial: 40, n: 2.2 }), m, pelvis);
      }
    }

    this.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.applyPose();
  }

  buildHair(head, hairM, style, fem) {
    if (style === 'bald') return;
    const HS = this.HS;
    const shell = new THREE.Mesh(hairShell(HS, style, fem), hairM);
    shell.position.set(0, 0.1, 0.005); head.add(shell);
    if (style === 'long') {
      // 披肩長髮：從後腦垂到上背
      const L = [[-0.2, 0.07, 0.012, 0.03, -0.07], [-0.12, 0.092, 0.018, 0.042, -0.066], [0.0, 0.098, 0.03, 0.06, -0.05], [0.08, 0.094, 0.04, 0.07, -0.03]];
      head.add(new THREE.Mesh(loft(L, -0.2, 0.08, { steps: 12, radial: 30, capBottom: true }), hairM));
      [-1, 1].forEach(x => {
        const SL = [[-0.13, 0.014, 0.012, 0.016, 0], [-0.03, 0.022, 0.018, 0.024, 0], [0.08, 0.024, 0.02, 0.026, 0]];
        const s = new THREE.Mesh(loft(SL, -0.13, 0.08, { steps: 8, radial: 16, capBottom: true }), hairM);
        s.position.set(x * HS[0] * 0.93, 0.02, -0.012); s.rotation.z = -x * 0.08; head.add(s);
      });
    }
    if (style === 'bun') { const b = new THREE.Mesh(new THREE.SphereGeometry(0.042, 20, 14), hairM); b.scale.set(1, 0.85, 0.9); b.position.set(0, 0.19, -0.085); head.add(b); }
    if (style === 'ponytail') {
      const PT = [[-0.2, 0.008, 0.008, 0.008, 0], [-0.14, 0.022, 0.02, 0.02, 0], [-0.05, 0.03, 0.026, 0.026, 0], [0.02, 0.022, 0.02, 0.02, 0]];
      const t = new THREE.Mesh(loft(PT, -0.2, 0.02, { steps: 10, radial: 16, capBottom: true, capTop: true }), hairM);
      t.position.set(0, 0.14, -0.105); t.rotation.x = 0.22; head.add(t);
    }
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
