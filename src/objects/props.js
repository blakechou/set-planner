import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PhysicalSpotLight } from 'three-gpu-pathtracer';
import { Entity, mat, markHelper } from '../core/entity.js';
import { app } from '../core/app.js';
import { PROP_TYPES } from '../data/gear.js';
import { lightColor } from '../utils/photo.js';

// 各道具預設
const PRESET = {
  backdrop: { w: 2.72, h: 2.6, d: 2.2, color: '#d8d6d0', roughness: 0.95 },
  vflat: { w: 1.2, h: 2.4, d: 0.05, color: '#f4f4f2', side: 'white', open: 90 },
  reflector: { w: 1.1, h: 1.1, d: 0.02, color: '#ffffff', surface: 'white', shape: 'round' },
  flag: { w: 0.6, h: 0.75, d: 0.01, color: '#0b0b0b' },
  blackcloth: { w: 1.8, h: 2.0, d: 0.01, color: '#050505' },
  applebox: { w: 0.51, d: 0.3, h: 0.2, color: '#b8895a', size: 'full', orient: 'flat' },
  cstand: { w: 0.8, h: 2.2, d: 0.8, color: '#9aa0a6' },
  chair: { w: 0.48, d: 0.5, h: 0.45, color: '#6b4a32' },
  stool: { w: 0.38, d: 0.38, h: 0.72, color: '#333333' },
  table: { w: 1.4, d: 0.8, h: 0.75, color: '#8a6a4a' },
  sofa: { w: 1.9, d: 0.9, h: 0.82, color: '#6d7b7f' },
  shelf: { w: 1.0, d: 0.35, h: 1.9, color: '#7a5c42' },
  plant: { w: 0.5, d: 0.5, h: 1.3, color: '#3f6b3a' },
  rug: { w: 2.0, d: 1.4, h: 0.01, color: '#8a6f62' },
  floorlamp: { w: 0.4, d: 0.4, h: 1.6, color: '#efe6d6', lampOn: true, lampCct: 2800, lampLux: 60 },
  window: { w: 1.4, h: 1.6, d: 0.1, color: '#f0f0f0', sill: 0.8, outdoorLux: 8000, cct: 6500 },
  door: { w: 0.9, h: 2.1, d: 0.05, color: '#a28c74' },
  box: { w: 0.5, d: 0.5, h: 0.5, color: '#9e9e9e' },
  cylinder: { w: 0.4, d: 0.4, h: 0.8, color: '#9e9e9e' },
  sphere: { w: 0.5, d: 0.5, h: 0.5, color: '#9e9e9e' },
  image: { w: 1.0, h: 1.0, d: 0.02, color: '#ffffff', image: null, elevation: 0 },
  model: { w: 1, h: 1, d: 1, color: '#ffffff', model: null, scale: 1 }
};

const APPLE = { full: [0.51, 0.3, 0.2], half: [0.51, 0.3, 0.1], quarter: [0.51, 0.3, 0.05], pancake: [0.51, 0.3, 0.025] };
const REFLECT_SURF = { white: { color: '#f5f5f5', rho: 0.8, rough: 0.9, metal: 0 }, silver: { color: '#d8dce0', rho: 0.85, rough: 0.35, metal: 0.8 }, gold: { color: '#e8c070', rho: 0.7, rough: 0.35, metal: 0.8 }, black: { color: '#0a0a0a', rho: 0.03, rough: 1, metal: 0 } };

export class PropEntity extends Entity {
  constructor(data = {}) {
    const kind = data.params?.kind || data.kind || 'box';
    super('prop', { __name: PROP_TYPES[kind]?.name || '道具', kind, ...PRESET[kind] }, data);
    if (!data.transform) this.root.position.set(0, 0, 0);
    if (['window', 'door'].includes(kind)) this.gizmo.translate.y = kind === 'window';
    this.gizmo.rotate = { x: false, y: true, z: false };
    if (['image', 'model', 'box', 'cylinder', 'flag', 'reflector'].includes(kind)) this.gizmo.rotate = { x: true, y: true, z: true };
    this.bounce = null;
    this.build();
  }

  get kind() { return this.params.kind; }

  build() {
    const p = this.params;
    this.clearChildren();
    this.bounce = null; this.ownLight = null;
    const g = new THREE.Group(); this.root.add(g);
    const M = (c = p.color, o = {}) => mat(c, { roughness: p.roughness ?? 0.8, ...o });
    const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); g.add(o); return o; };
    const cyl = (rt, rb, h, m, x = 0, y = 0, z = 0, seg = 20) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); o.position.set(x, y, z); g.add(o); return o; };
    const metal = mat('#8a9096', { metalness: 0.7, roughness: 0.35 });

    switch (p.kind) {
      case 'backdrop': {
        // 背景架 + 無縫紙（含落地弧形）
        const paper = M(p.color, { side: THREE.DoubleSide, roughness: 0.95 });
        const R = 0.6, H = p.h, Dd = p.d;
        // 側剖面曲線（z: 0 → 前方 d，y: 0 → H）
        const curve = [];
        curve.push([Dd, 0]);
        for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI / 2; curve.push([R - Math.sin(a) * R, R - Math.cos(a) * R]); }
        curve.push([0, H]);
        const geo = new THREE.BufferGeometry();
        const v = [], uv = [], idx = [];
        let acc = 0; const lens = [0];
        for (let i = 1; i < curve.length; i++) { acc += Math.hypot(curve[i][0] - curve[i - 1][0], curve[i][1] - curve[i - 1][1]); lens.push(acc); }
        curve.forEach(([z, y], i) => { v.push(-p.w / 2, y, z, p.w / 2, y, z); uv.push(0, lens[i] / acc, 1, lens[i] / acc); });
        for (let i = 0; i < curve.length - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
        geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(idx); geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, paper); m.position.y = 0.002; g.add(m);
        cyl(0.04, 0.04, p.w + 0.2, M('#cfcfcf'), 0, H + 0.04, 0).rotation.z = Math.PI / 2;
        [-1, 1].forEach(s => { cyl(0.02, 0.02, H + 0.1, metal, s * (p.w / 2 + 0.12), (H + 0.1) / 2, -0.05); });
        break;
      }
      case 'vflat': {
        const surf = REFLECT_SURF[p.side] || REFLECT_SURF.white;
        const back = p.side === 'white' ? REFLECT_SURF.black : REFLECT_SURF.white;
        const half = THREE.MathUtils.degToRad((p.open ?? 90) / 2);
        [-1, 1].forEach(s => {
          const pivot = new THREE.Group(); pivot.rotation.y = s * (Math.PI / 2 - half); g.add(pivot);
          const front = new THREE.Mesh(new THREE.BoxGeometry(p.w / 2, p.h, 0.05), [M(back.color), M(back.color), M(back.color), M(back.color), M(surf.color, { roughness: 0.95 }), M(back.color)]);
          front.position.set(s * p.w / 4, p.h / 2, 0); pivot.add(front);
        });
        this.bounce = { area: p.w * p.h * 0.9, rho: surf.rho, color: surf.color, local: new THREE.Vector3(0, p.h / 2, 0.3), normal: new THREE.Vector3(0, 0, 1), beam: 150 };
        break;
      }
      case 'reflector': {
        const surf = REFLECT_SURF[p.surface] || REFLECT_SURF.white;
        const geo = p.shape === 'round' ? new THREE.CircleGeometry(p.w / 2, 40) : new THREE.PlaneGeometry(p.w, p.h);
        const disc = new THREE.Mesh(geo, mat(surf.color, { roughness: surf.rough, metalness: surf.metal, side: THREE.DoubleSide }));
        disc.position.y = 0; g.add(disc);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(p.w / 2, 0.006, 6, 40), mat('#222'));
        if (p.shape === 'round') g.add(ring);
        this.bounce = { area: p.shape === 'round' ? Math.PI * (p.w / 2) ** 2 : p.w * p.h, rho: surf.rho, color: surf.color, local: new THREE.Vector3(0, 0, 0.02), normal: new THREE.Vector3(0, 0, 1), beam: p.surface === 'white' ? 160 : 70 };
        if (!this.root.position.y) this.root.position.y = 1.0;
        // 支架
        const stand = cyl(0.01, 0.01, 1, metal); stand.userData.reflStand = true;
        break;
      }
      case 'flag':
      case 'blackcloth': {
        const cloth = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.h), mat(p.color, { roughness: 1, side: THREE.DoubleSide }));
        cloth.position.y = p.kind === 'blackcloth' ? p.h / 2 : 0; g.add(cloth);
        if (p.kind === 'flag' && !this.root.position.y) this.root.position.y = 1.6;
        if (p.kind === 'flag') { const s = cyl(0.01, 0.01, 1, metal); s.userData.reflStand = true; }
        break;
      }
      case 'applebox': {
        const [w, d, h] = APPLE[p.size] || APPLE.full;
        let dims = [w, h, d];
        if (p.orient === 'side') dims = [w, d, h]; else if (p.orient === 'up') dims = [h, w, d];
        const wood = M(p.color, { roughness: 0.75 });
        box(dims[0], dims[1], dims[2], wood, 0, dims[1] / 2, 0);
        const hole = box(0.12, 0.035, 0.002, mat('#3a2a1a'), 0, dims[1] / 2 + dims[1] * 0.2, dims[2] / 2 + 0.001);
        hole.visible = dims[1] > 0.08;
        break;
      }
      case 'cstand': {
        cyl(0.016, 0.02, p.h, metal, 0, p.h / 2, 0, 8);
        for (let i = 0; i < 3; i++) { const l = box(0.4, 0.025, 0.025, metal, 0, 0.1 + i * 0.06, 0); l.rotation.y = i * 2.1; l.position.x = Math.cos(i * 2.1) * 0.18; l.position.z = -Math.sin(i * 2.1) * 0.18; }
        box(1.0, 0.02, 0.02, metal, 0.4, p.h, 0);
        break;
      }
      case 'chair': {
        const wood = M(p.color, { roughness: 0.6 });
        box(p.w, 0.04, p.d, wood, 0, p.h - 0.02, 0);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => box(0.035, p.h - 0.04, 0.035, wood, x * (p.w / 2 - 0.03), (p.h - 0.04) / 2, z * (p.d / 2 - 0.03)));
        box(p.w, 0.42, 0.03, wood, 0, p.h + 0.25, -p.d / 2 + 0.02);
        break;
      }
      case 'stool': {
        const m = M(p.color, { roughness: 0.5 });
        cyl(p.w / 2, p.w / 2, 0.05, M('#5a3a24', { roughness: 0.6 }), 0, p.h - 0.025, 0, 24);
        cyl(0.025, 0.03, p.h - 0.05, m, 0, (p.h - 0.05) / 2, 0, 10);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(p.w / 2 * 0.8, 0.01, 6, 20), m); ring.rotation.x = Math.PI / 2; ring.position.y = 0.25; g.add(ring);
        cyl(p.w / 2 * 0.9, p.w / 2, 0.02, m, 0, 0.01, 0, 24);
        break;
      }
      case 'table': {
        const wood = M(p.color, { roughness: 0.55 });
        box(p.w, 0.04, p.d, wood, 0, p.h - 0.02, 0);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z]) => box(0.05, p.h - 0.04, 0.05, wood, x * (p.w / 2 - 0.06), (p.h - 0.04) / 2, z * (p.d / 2 - 0.06)));
        break;
      }
      case 'sofa': {
        const fab = M(p.color, { roughness: 0.95 });
        box(p.w, 0.42, p.d, fab, 0, 0.21, 0);
        box(p.w, p.h - 0.42, 0.2, fab, 0, 0.42 + (p.h - 0.42) / 2, -p.d / 2 + 0.1);
        [-1, 1].forEach(s => box(0.18, 0.62, p.d, fab, s * (p.w / 2 - 0.09), 0.31, 0));
        box(p.w - 0.36, 0.12, p.d - 0.22, M(p.color, { roughness: 1 }), 0, 0.48, 0.1);
        break;
      }
      case 'shelf': {
        const wood = M(p.color, { roughness: 0.6 });
        [-1, 1].forEach(s => box(0.03, p.h, p.d, wood, s * (p.w / 2 - 0.015), p.h / 2, 0));
        box(p.w, p.h, 0.01, wood, 0, p.h / 2, -p.d / 2 + 0.005);
        const n = Math.max(2, Math.round(p.h / 0.38));
        for (let i = 0; i <= n; i++) {
          const y = i * (p.h - 0.02) / n + 0.01; box(p.w - 0.06, 0.02, p.d, wood, 0, y, 0);
          if (i < n) for (let k = 0; k < 6; k++) { const bw = 0.03 + ((k * 37 + i * 11) % 5) * 0.008, bh = 0.2 + ((k * 13 + i) % 4) * 0.03; box(bw, bh, p.d * 0.7, mat(['#7a2e2e', '#2e4a7a', '#c9b48a', '#3c5a3c', '#5a3c5a', '#d0d0c8'][(k + i) % 6]), -p.w / 2 + 0.1 + k * 0.07, y + bh / 2 + 0.01, 0.02); }
        }
        break;
      }
      case 'plant': {
        cyl(p.w * 0.32, p.w * 0.25, 0.32, mat('#c8c2b8', { roughness: 0.9 }), 0, 0.16, 0);
        cyl(0.015, 0.02, p.h * 0.6, mat('#4a3a2a'), 0, 0.32 + p.h * 0.3, 0, 6);
        const leaf = M(p.color, { roughness: 0.7 });
        for (let i = 0; i < 9; i++) {
          const s = new THREE.Mesh(new THREE.IcosahedronGeometry(p.w * 0.28, 0), leaf);
          const a = i * 2.4, r = p.w * 0.18 * (i % 3);
          s.position.set(Math.cos(a) * r, 0.45 + p.h * 0.55 + (i % 4) * 0.12 - 0.15, Math.sin(a) * r); s.scale.set(1, 0.8, 1); g.add(s);
        }
        break;
      }
      case 'rug': box(p.w, 0.01, p.d, M(p.color, { roughness: 1 }), 0, 0.005, 0); break;
      case 'floorlamp': {
        cyl(0.15, 0.17, 0.03, mat('#222'), 0, 0.015, 0);
        cyl(0.012, 0.012, p.h - 0.2, mat('#333', { metalness: 0.6, roughness: 0.4 }), 0, (p.h - 0.2) / 2, 0, 8);
        const shadeM = new THREE.MeshStandardMaterial({ color: p.color, roughness: 1, side: THREE.DoubleSide, emissive: new THREE.Color('#ffcc88'), emissiveIntensity: p.lampOn ? 0.6 : 0 });
        const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.26, 24, 1, true), shadeM); shade.position.y = p.h - 0.13; g.add(shade);
        shadeM.userData.glow = shadeM.emissiveIntensity; this.emissiveMat = shadeM;
        const L = new THREE.PointLight(0xffffff, p.lampLux, 0, 2);
        L.position.y = p.h - 0.13; L.castShadow = true; L.userData.wantShadow = true; L.shadow.mapSize.set(512, 512); L.shadow.bias = -0.002; L.shadow.radius = 4;
        g.add(L); this.ownLight = L;
        break;
      }
      case 'window': {
        // 窗框貼牆；窗光 = 等效面光源
        const frame = M('#f5f5f5', { roughness: 0.5 });
        const t = 0.05;
        box(p.w, t, 0.08, frame, 0, -p.h / 2, 0); box(p.w, t, 0.08, frame, 0, p.h / 2, 0);
        box(t, p.h, 0.08, frame, -p.w / 2, 0, 0); box(t, p.h, 0.08, frame, p.w / 2, 0, 0);
        box(p.w, t * 0.6, 0.06, frame, 0, 0, 0); box(t * 0.6, p.h, 0.06, frame, 0, 0, 0);
        const glassM = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: new THREE.Color('#dfeeff'), emissiveIntensity: 2.5, roughness: 1 });
        glassM.userData.glow = 2.5; this.emissiveMat = glassM;
        const glass = new THREE.Mesh(new THREE.PlaneGeometry(p.w - t, p.h - t), glassM); glass.position.z = -0.01; g.add(glass);
        const L = new PhysicalSpotLight(0xffffff, 1, 0, THREE.MathUtils.degToRad(80), 1, 2);
        L.position.set(0, 0, 0.06); L.target.position.set(0, -0.5, 1); g.add(L, L.target);
        L.castShadow = true; L.userData.wantShadow = true; L.shadow.mapSize.set(2048, 2048); L.shadow.bias = -0.0004; L.shadow.normalBias = 0.02; L.shadow.radius = 8; L.shadow.camera.near = 0.05; L.shadow.focus = THREE.MathUtils.degToRad(50) / L.angle;
        L.radius = Math.min(p.w, p.h) / 2;
        this.ownLight = L;
        if (!this.root.position.y) this.root.position.y = p.sill + p.h / 2;
        break;
      }
      case 'door': {
        box(p.w, p.h, 0.04, M(p.color, { roughness: 0.6 }), 0, p.h / 2, 0);
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), mat('#c0a060', { metalness: 0.9, roughness: 0.3 })); knob.position.set(p.w / 2 - 0.08, 1.0, 0.04); g.add(knob);
        break;
      }
      case 'box': box(p.w, p.h, p.d, M(), 0, p.h / 2, 0); break;
      case 'cylinder': cyl(p.w / 2, p.w / 2, p.h, M(), 0, p.h / 2, 0, 32); break;
      case 'sphere': { const s = new THREE.Mesh(new THREE.SphereGeometry(p.w / 2, 32, 20), M()); s.position.y = p.w / 2; g.add(s); break; }
      case 'image': {
        if (p.image) {
          const tex = new THREE.TextureLoader().load(p.image, t => {
            const ar = t.image.width / t.image.height; plane.scale.set(p.h * ar, p.h, 1); this.params.w = +(p.h * ar).toFixed(2);
          });
          tex.colorSpace = THREE.SRGBColorSpace;
          var plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, side: THREE.DoubleSide, alphaTest: 0.3 }));
          plane.scale.set(p.w, p.h, 1); plane.position.y = p.h / 2 + (p.elevation || 0); g.add(plane);
        } else {
          box(p.w, p.h, 0.02, mat('#777'), 0, p.h / 2, 0);
        }
        break;
      }
      case 'model': {
        if (p.model) {
          new GLTFLoader().load(p.model, gltf => {
            const obj = gltf.scene;
            obj.traverse(o => {
              if (o.isMesh) {
                o.castShadow = o.receiveShadow = true;
                if (!o.material?.isMeshStandardMaterial) o.material = mat(o.material?.color || '#aaa');
              }
            });
            const bb = new THREE.Box3().setFromObject(obj); const size = bb.getSize(new THREE.Vector3());
            obj.position.y -= bb.min.y; obj.position.x -= (bb.min.x + bb.max.x) / 2; obj.position.z -= (bb.min.z + bb.max.z) / 2;
            const wrap = new THREE.Group(); wrap.add(obj); wrap.scale.setScalar(p.scale || 1);
            g.add(wrap);
            app.markDirty();
          }, undefined, err => console.error(err));
        } else box(0.4, 0.4, 0.4, mat('#666'), 0, 0.2, 0);
        break;
      }
      default: box(p.w || 0.5, p.h || 0.5, p.d || 0.5, M(), 0, (p.h || 0.5) / 2, 0);
    }
    g.traverse(o => { if (o.isMesh) { o.castShadow = !['rug'].includes(p.kind); o.receiveShadow = true; } });

    // 反光板：用面光源近似反彈光（編輯器即時預覽用；物理渲染會用真正的光線反彈）
    if (this.bounce) {
      const L = new PhysicalSpotLight(0xffffff, 0, 0, THREE.MathUtils.degToRad(this.bounce.beam / 2), 1, 2);
      L.position.copy(this.bounce.local);
      L.target.position.copy(this.bounce.local).add(this.bounce.normal);
      L.castShadow = true; L.userData.wantShadow = true; L.shadow.mapSize.set(1024, 1024); L.shadow.radius = 8; L.shadow.bias = -0.0006; L.shadow.normalBias = 0.02; L.shadow.camera.near = 0.1; L.shadow.focus = Math.min(1, THREE.MathUtils.degToRad(50) / L.angle);
      L.userData.fakeGI = true;
      g.add(L, L.target);
      this.bounceLight = L;
    }
    this.updateStandPole();
    this.updateOwnLight();
  }

  /** 反光板/旗板的支架隨高度 */
  updateStandPole() {
    this.root.traverse(o => {
      if (o.userData.reflStand) {
        const h = Math.max(0.05, this.root.position.y);
        o.scale.y = h; o.position.y = -h / 2 - (this.kind === 'reflector' ? this.params.w / 2 : this.params.h / 2) * 0;
        o.position.y = -h / 2;
        // 抵銷根節點旋轉（簡化：只在無旋轉時正確）
      }
    });
  }

  updateOwnLight() {
    const p = this.params, L = this.ownLight;
    if (!L) return;
    if (p.kind === 'floorlamp') {
      L.color.copy(lightColor({ cct: p.lampCct }, app.cameraWB));
      L.intensity = p.lampOn ? p.lampLux : 0; L.visible = p.lampOn;
      if (this.emissiveMat) { this.emissiveMat.emissiveIntensity = p.lampOn ? 0.8 : 0; this.emissiveMat.userData.glow = this.emissiveMat.emissiveIntensity; }
    } else if (p.kind === 'window') {
      // 朗伯面光源：I = E·τ·A/π
      const A = p.w * p.h;
      L.intensity = p.outdoorLux * 0.8 * A / Math.PI;
      L.color.copy(lightColor({ cct: p.cct }, app.cameraWB));
      L.visible = p.outdoorLux > 0;
    }
  }

  /** 計算反光板入射照度 → 反彈光強 */
  updateBounce(lights, occluded) {
    if (!this.bounce || !this.bounceLight) return;
    this.root.updateMatrixWorld(true);
    const pos = this.bounceLight.getWorldPosition(new THREE.Vector3());
    const n = this.bounce.normal.clone().transformDirection(this.root.matrixWorld);
    let E = 0;
    const col = new THREE.Color(0, 0, 0);
    for (const l of lights) {
      let e = l.illuminanceAt(pos, n);
      if (e > 0 && occluded && occluded(l, pos)) e *= 0.05;
      E += e; col.add(l.light.color.clone().multiplyScalar(e));
    }
    // 反射板兩面都可反射：若光從背面來，則從背面反彈
    let E2 = 0;
    if (this.kind === 'reflector') for (const l of lights) E2 += l.illuminanceAt(pos, n.clone().negate());
    const I = (Math.max(E, E2) * this.bounce.rho * this.bounce.area) / Math.PI;
    this.bounceLight.intensity = I;
    if (E > 0) col.multiplyScalar(1 / E); else col.setRGB(1, 1, 1);
    this.bounceLight.color.copy(col).multiply(new THREE.Color(this.bounce.color));
    if (E2 > E) { // 反向
      this.bounceLight.target.position.copy(this.bounce.local).sub(this.bounce.normal);
      this.bounceLight.position.copy(this.bounce.local).setZ(-this.bounce.local.z);
    } else {
      this.bounceLight.target.position.copy(this.bounce.local).add(this.bounce.normal);
      this.bounceLight.position.copy(this.bounce.local);
    }
    this.bounceE = Math.max(E, E2);
  }

  update() { this.updateStandPole(); }

  getSchema() {
    const p = this.params;
    const s = [{ key: 'name', label: '名稱', type: 'text' }];
    const dims = (labels = ['寬', '深', '高']) => {
      s.push({ key: 'w', label: labels[0], type: 'range', min: 0.05, max: 8, step: 0.01, unit: 'm' });
      if (labels[1]) s.push({ key: 'd', label: labels[1], type: 'range', min: 0.01, max: 6, step: 0.01, unit: 'm' });
      if (labels[2]) s.push({ key: 'h', label: labels[2], type: 'range', min: 0.01, max: 5, step: 0.01, unit: 'm' });
    };
    switch (p.kind) {
      case 'applebox':
        s.push({ key: 'size', label: '尺寸', type: 'select', options: [{ value: 'full', label: 'Full 全箱 (8")' }, { value: 'half', label: 'Half 半箱 (4")' }, { value: 'quarter', label: 'Quarter (2")' }, { value: 'pancake', label: 'Pancake (1")' }] });
        s.push({ key: 'orient', label: '擺放', type: 'select', options: [{ value: 'flat', label: '平放' }, { value: 'side', label: '側立' }, { value: 'up', label: '直立' }] });
        break;
      case 'reflector':
        s.push({ key: 'surface', label: '反光面', type: 'select', options: [{ value: 'white', label: '白（柔）' }, { value: 'silver', label: '銀（強、硬）' }, { value: 'gold', label: '金（暖）' }, { value: 'black', label: '黑（吸光）' }] });
        s.push({ key: 'shape', label: '形狀', type: 'select', options: [{ value: 'round', label: '圓形' }, { value: 'rect', label: '方形' }] });
        s.push({ key: 'w', label: '直徑/寬', type: 'range', min: 0.3, max: 2.5, step: 0.01, unit: 'm' });
        if (p.shape === 'rect') s.push({ key: 'h', label: '高', type: 'range', min: 0.3, max: 2.5, step: 0.01, unit: 'm' });
        s.push({ key: '__height', label: '中心高度', type: 'range', min: 0.1, max: 3, step: 0.01, unit: 'm' });
        s.push({ type: 'buttons', buttons: [{ id: 'aim-subject', label: '🎯 面向人物' }] });
        s.push({ type: 'info', label: '反彈', text: this.bounceE ? `入射約 ${Math.round(this.bounceE)} lux → 反彈光強 ${Math.round(this.bounceLight.intensity)} cd` : '尚無光線打到反光板' });
        break;
      case 'vflat':
        s.push({ key: 'side', label: '朝內面', type: 'select', options: [{ value: 'white', label: '白面（補光）' }, { value: 'black', label: '黑面（負補光）' }] });
        s.push({ key: 'open', label: '開合角度', type: 'range', min: 20, max: 180, step: 1, unit: '°' });
        s.push({ key: 'h', label: '高', type: 'range', min: 1, max: 3, step: 0.01, unit: 'm' });
        s.push({ type: 'buttons', buttons: [{ id: 'aim-subject', label: '🎯 面向人物' }] });
        break;
      case 'flag': case 'blackcloth':
        s.push({ key: 'w', label: '寬', type: 'range', min: 0.2, max: 4, step: 0.01, unit: 'm' });
        s.push({ key: 'h', label: '高', type: 'range', min: 0.2, max: 4, step: 0.01, unit: 'm' });
        if (p.kind === 'flag') s.push({ key: '__height', label: '中心高度', type: 'range', min: 0.1, max: 3.5, step: 0.01, unit: 'm' });
        break;
      case 'floorlamp':
        s.push({ key: 'lampOn', label: '開燈', type: 'checkbox' });
        s.push({ key: 'lampLux', label: '燈泡亮度', type: 'range', min: 5, max: 300, step: 1, unit: ' cd' });
        s.push({ key: 'lampCct', label: '燈泡色溫', type: 'range', min: 2000, max: 6500, step: 50, unit: 'K', gradient: 'kelvin' });
        s.push({ key: 'color', label: '燈罩顏色', type: 'color' });
        break;
      case 'window':
        s.push({ key: 'w', label: '寬', type: 'range', min: 0.3, max: 6, step: 0.01, unit: 'm' });
        s.push({ key: 'h', label: '高', type: 'range', min: 0.3, max: 3.5, step: 0.01, unit: 'm' });
        s.push({ key: 'outdoorLux', label: '窗外照度', type: 'range', min: 0, max: 40000, step: 100, unit: 'lux', hint: '陰天約 1,000–10,000；晴天散射光約 10,000–25,000' });
        s.push({ key: 'cct', label: '窗光色溫', type: 'range', min: 4000, max: 9000, step: 100, unit: 'K', gradient: 'kelvin' });
        s.push({ key: '__height', label: '中心高度', type: 'range', min: 0.3, max: 3, step: 0.01, unit: 'm' });
        s.push({ type: 'info', label: '提示', text: '把窗戶貼到牆面上、正面朝向室內。' });
        break;
      case 'image':
        s.push({ key: 'image', label: '圖片', type: 'image' });
        s.push({ key: 'h', label: '高', type: 'range', min: 0.1, max: 5, step: 0.01, unit: 'm' });
        s.push({ key: 'elevation', label: '離地', type: 'range', min: 0, max: 3, step: 0.01, unit: 'm' });
        break;
      case 'model':
        s.push({ key: 'model', label: 'GLB/GLTF 檔', type: 'file', accept: '.glb,.gltf' });
        s.push({ key: 'scale', label: '縮放', type: 'range', min: 0.01, max: 10, step: 0.01 });
        s.push({ type: 'info', label: '提示', text: '可從 Sketchfab、Poly Haven 下載免費 GLB 家具模型' });
        break;
      case 'backdrop':
        s.push({ key: 'w', label: '紙寬', type: 'range', min: 1, max: 4, step: 0.01, unit: 'm' });
        s.push({ key: 'h', label: '高度', type: 'range', min: 1.5, max: 4, step: 0.01, unit: 'm' });
        s.push({ key: 'd', label: '鋪地長度', type: 'range', min: 0.6, max: 5, step: 0.01, unit: 'm' });
        break;
      case 'sphere':
        s.push({ key: 'w', label: '直徑', type: 'range', min: 0.05, max: 3, step: 0.01, unit: 'm' });
        break;
      case 'cylinder':
        s.push({ key: 'w', label: '直徑', type: 'range', min: 0.05, max: 3, step: 0.01, unit: 'm' });
        s.push({ key: 'h', label: '高', type: 'range', min: 0.05, max: 5, step: 0.01, unit: 'm' });
        break;
      case 'cstand': break;
      default: dims();
    }
    if (!['reflector', 'flag', 'blackcloth', 'floorlamp', 'image', 'model', 'vflat', 'cstand'].includes(p.kind)) {
      s.push({ key: 'color', label: '顏色', type: 'color' });
      s.push({ key: 'roughness', label: '粗糙度（0 亮面 → 1 霧面）', type: 'range', min: 0, max: 1, step: 0.01 });
    }
    s.push({ type: 'buttons', buttons: [{ id: 'drop-floor', label: '⬇️ 貼齊地面' }] });
    return s;
  }

  describe() {
    const p = this.params;
    const names = { backdrop: `${p.color} seamless paper backdrop`, vflat: `${p.side} V-flat`, reflector: `${p.surface} reflector`, flag: 'black flag', blackcloth: 'black negative-fill cloth', applebox: 'apple box', chair: `${p.color} wooden chair`, stool: 'bar stool', table: `${p.color} table`, sofa: `${p.color} sofa`, shelf: 'bookshelf', plant: 'potted plant', rug: `${p.color} rug`, floorlamp: 'floor lamp (practical, on)', window: `window with soft daylight`, door: 'door', box: `${p.color} box`, cylinder: `${p.color} cylinder`, sphere: `${p.color} sphere`, image: 'picture board', model: 'prop', cstand: 'C-stand' };
    return names[p.kind] || this.name;
  }
}
