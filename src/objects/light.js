import * as THREE from 'three';
import { PhysicalSpotLight } from 'three-gpu-pathtracer';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Entity, mat, markHelper } from '../core/entity.js';
import { app } from '../core/app.js';
import { FIXTURES, MODIFIERS, modifiersFor, STANDS, DIFFUSION } from '../data/gear.js';
import { computeLightOutput, lightColor, round, kelvinCss } from '../utils/photo.js';

const DEFAULTS = {
  __name: '燈光',
  fixture: 'aputure-300c',
  modifier: 'dome-l',
  on: true,
  dimmer: 60,
  cct: 5600,
  tint: 0,
  rgbMode: false,
  hue: 20,
  sat: 1,
  beam: 30,
  grid: false,
  flashStop: 3,
  zoom: 50,
  sunLux: 30000,
  castShadow: true,
  tilt: 15,
  diffusion: 'double',
  stand: 'light',
  boom: false,
  boomLen: 1.0,
  tubeOrient: 'v'
};

const FLASH_POWERS = ['1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64', '1/128'];

const darkMetal = () => mat(0x26282c, { roughness: 0.5, metalness: 0.2 });

export class LightEntity extends Entity {
  constructor(data = {}) {
    super('light', DEFAULTS, data);
    const fx = FIXTURES[this.params.fixture];
    if (!data.name) this.name = fx?.name || '燈光';
    if (!data.transform) this.root.position.set(1.5, 1.8, 1.5);
    this.stand = new THREE.Group(); this.stand.userData.keep = true;
    this.head = new THREE.Group(); this.head.userData.keep = true;
    this.yoke = new THREE.Group(); this.yoke.userData.keep = true;
    this.root.add(this.stand, this.yoke, this.head);
    this._yokeDrop = 0.05;
    this._lastH = -1;
    this.output = { cd: 0, beam: 55, size: 0.1 };
    this.build();
  }

  get fixture() { return FIXTURES[this.params.fixture] || FIXTURES['aputure-300c']; }
  get modifier() {
    const allowed = modifiersFor(this.params.fixture);
    if (!allowed.includes(this.params.modifier)) this.params.modifier = allowed[0];
    return MODIFIERS[this.params.modifier];
  }

  build() {
    const p = this.params;
    const fx = this.fixture;
    const mod = this.modifier;
    // 色溫範圍限制
    p.cct = Math.max(fx.cct[0], Math.min(fx.cct[1], p.cct));
    if (!fx.rgb) p.rgbMode = false;
    if (mod.beamRange) p.beam = Math.max(mod.beamRange[0], Math.min(mod.beamRange[1], p.beam));
    if (mod.beamOptions && !mod.beamOptions.includes(+p.beam)) p.beam = mod.beam;

    this.clearChildren(this.head);
    this.clearChildren(this.yoke);
    this.yoke.userData.keep = true;
    this._yokeDrop = 0.05;
    if (this.light) { this.light.dispose?.(); }
    this.head.rotation.set(THREE.MathUtils.degToRad(p.tilt), 0, 0);

    const g = this.head;
    const front = this._buildFixtureVisual(g, fx, mod);

    // 光源
    let light;
    if (fx.sun) {
      light = new THREE.DirectionalLight(0xffffff, 1);
      light.shadow.camera.left = light.shadow.camera.bottom = -8;
      light.shadow.camera.right = light.shadow.camera.top = 8;
      light.shadow.camera.far = 40;
      light.shadow.mapSize.set(2048, 2048);
      light.shadow.bias = -0.0004;
      light.shadow.normalBias = 0.02;
    } else if (fx.omni || mod.shape === 'lantern') {
      light = new THREE.PointLight(0xffffff, 1, 0, 2);
      light.shadow.mapSize.set(512, 512);
      light.shadow.bias = -0.002;
      light.shadow.normalBias = 0.03;
      light.shadow.camera.near = 0.05;
    } else {
      light = new PhysicalSpotLight(0xffffff, 1, 0, Math.PI / 4, 0.5, 2);
      const ms = fx.watts > 50 || fx.flash ? 2048 : 1024;
      light.shadow.mapSize.set(ms, ms);
      light.shadow.bias = -0.0003;
      light.shadow.normalBias = 0.012;
      light.shadow.camera.near = 0.05;
    }
    light.position.set(0, 0, front + 0.03);
    if (light.target) {
      light.target.position.set(0, 0, front + 1.03);
      g.add(light.target);
    }
    g.add(light);
    this.light = light;

    // 光束示意
    this.beamHelper = null;
    if (!fx.sun && !fx.omni && mod.shape !== 'lantern') {
      const len = 1.6;
      const out = computeLightOutput(fx, p, app.cameraShutter);
      const half = THREE.MathUtils.degToRad(Math.min(170, out.beam) / 2);
      const r = Math.tan(Math.min(half, 1.35)) * len;
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(r, len, 32, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide })
      );
      cone.rotation.x = -Math.PI / 2;
      cone.position.z = front + len / 2;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.ConeGeometry(r, len, 8, 1, true)), new THREE.LineBasicMaterial({ color: 0xffc04d, transparent: true, opacity: 0.35 }));
      edges.rotation.copy(cone.rotation); edges.position.copy(cone.position);
      const bh = new THREE.Group(); bh.add(cone, edges);
      markHelper(bh);
      bh.visible = app.settings.showBeams;
      g.add(bh);
      this.beamHelper = bh;
    } else if (fx.sun) {
      const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 1.5, 0xffcc33, 0.3, 0.15);
      markHelper(arrow); g.add(arrow); this.beamHelper = arrow;
    }

    this._lastH = -1;
    this.updateStand();
    this.updateLight();
  }

  _buildFixtureVisual(g, fx, mod) {
    const scale = fx.kind === 'cob' ? Math.max(0.6, Math.min(1.3, Math.pow(fx.watts / 300, 0.3))) : 1;
    const em = this.emissiveMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1, roughness: 1, side: THREE.DoubleSide });
    const add = (geo, m, pos, rot) => { const o = new THREE.Mesh(geo, m); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); o.userData.lightGear = true; g.add(o); return o; };
    let front = 0.02;

    if (fx.sun) {
      add(new THREE.SphereGeometry(0.18, 24, 12), em);
      return 0.2;
    }
    if (fx.kind === 'bulb') {
      add(new THREE.SphereGeometry(0.04, 20, 12), em);
      add(new THREE.CylinderGeometry(0.015, 0.015, 0.04), darkMetal(), [0, 0, -0.05], [Math.PI / 2, 0, 0]);
      return 0.0;
    }
    if (fx.kind === 'panel') {
      add(new THREE.BoxGeometry(0.075, 0.075, 0.02), darkMetal(), [0, 0, -0.01]);
      add(new THREE.PlaneGeometry(0.06, 0.06), em, [0, 0, 0.001]);
      return 0.002;
    }
    if (fx.kind === 'tube') {
      const L = fx.tubeLen;
      const rot = this.params.tubeOrient === 'h' ? [0, 0, Math.PI / 2] : null;
      add(new THREE.CylinderGeometry(0.018, 0.018, L, 16), em, null, rot);
      const cap = darkMetal();
      [-1, 1].forEach(s => add(new THREE.CylinderGeometry(0.021, 0.021, 0.04, 12), cap, this.params.tubeOrient === 'h' ? [s * L / 2, 0, 0] : [0, s * L / 2, 0], rot));
      return 0.0;
    }
    if (fx.kind === 'flash' && !fx.studio) {
      add(new THREE.BoxGeometry(0.075, 0.045, 0.07), darkMetal(), [0, 0, -0.035]);
      add(new THREE.PlaneGeometry(0.065, 0.035), em, [0, 0, 0.001]);
      add(new THREE.BoxGeometry(0.07, 0.12, 0.05), darkMetal(), [0, -0.09, -0.04]);
      return 0.002;
    }
    // COB / 棚燈本體：方形機身＋散熱鰭片＋Bowens 卡口＋U 型支架
    const sc = scale;
    const body = mat(0x45484e, { roughness: 0.5, metalness: 0.15 });
    const trim = mat(0x1e2024, { roughness: 0.6, metalness: 0.1 });
    const silver = mat(0xc9ced4, { roughness: 0.35, metalness: 0.35 });
    const W = 0.19 * sc, H = 0.2 * sc, D = 0.2 * sc;
    const zc = -0.035 * sc - D / 2;
    if (fx.kind === 'flash') {
      // 棚燈：圓筒機身
      add(new THREE.CylinderGeometry(0.085 * sc, 0.085 * sc, D * 1.2, 28), body, [0, 0, zc - D * 0.1], [Math.PI / 2, 0, 0]);
      add(new THREE.CylinderGeometry(0.087 * sc, 0.087 * sc, 0.012, 28), trim, [0, 0, zc - D * 0.7], [Math.PI / 2, 0, 0]);
    } else {
      add(new RoundedBoxGeometry(W, H, D, 3, 0.022 * sc), body, [0, 0, zc]);
      // 後方散熱鰭片
      const finD = 0.035 * sc, zf = zc - D / 2 - finD / 2 + 0.004;
      for (let k = 0; k < 7; k++) {
        const y = (-0.5 + (k + 0.5) / 7) * H * 0.82;
        add(new THREE.BoxGeometry(W * 0.86, 0.008 * sc, finD), trim, [0, y, zf]);
      }
      add(new THREE.BoxGeometry(W * 0.9, H * 0.86, 0.006), trim, [0, 0, zc - D / 2 - finD + 0.004]);
      // 側面通風條
      [-1, 1].forEach(sx => {
        for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.004, H * 0.55, 0.008 * sc), trim, [sx * (W / 2 + 0.001), 0, zc + D * 0.18 - k * 0.022 * sc]);
      });
      // 上方提把
      add(new THREE.BoxGeometry(0.018 * sc, 0.018 * sc, D * 0.7), trim, [0, H / 2 + 0.028 * sc, zc]);
      [-1, 1].forEach(sz => add(new THREE.BoxGeometry(0.016 * sc, 0.03 * sc, 0.016 * sc), trim, [0, H / 2 + 0.012 * sc, zc + sz * D * 0.33]));
    }
    // 前方 Bowens 卡口
    add(new THREE.CylinderGeometry(0.078 * sc, 0.082 * sc, 0.035 * sc, 32), trim, [0, 0, -0.0175 * sc], [Math.PI / 2, 0, 0]);
    add(new THREE.TorusGeometry(0.074 * sc, 0.006 * sc, 8, 32), silver, [0, 0, 0]);
    add(new THREE.CircleGeometry(0.072 * sc, 32), mat(0x0c0d0f, { roughness: 0.9 }), [0, 0, -0.002]);
    if (fx.kind !== 'flash') add(new THREE.CircleGeometry(0.03 * sc, 24), em, [0, 0, 0.001]);
    // U 型支架（只跟著水平轉，不跟燈頭俯仰）
    {
      const yk = this.yoke;
      const ym = mat(0x2a2c31, { roughness: 0.5, metalness: 0.15 });
      const half = (fx.kind === 'flash' ? 0.085 * sc : W / 2) + 0.022;
      const drop = (fx.kind === 'flash' ? 0.085 * sc : H / 2) + 0.055;
      const dir = this.params.boom ? 1 : -1; // 有延伸桿時燈是吊掛的，支架朝上
      const put = (geo, m2, pos, rot) => { const o = new THREE.Mesh(geo, m2); o.position.set(...pos); if (rot) o.rotation.set(...rot); o.userData.lightGear = true; o.castShadow = true; yk.add(o); };
      [-1, 1].forEach(sx => {
        put(new THREE.BoxGeometry(0.012, drop, 0.035), ym, [sx * half, dir * drop / 2, zc * 0.25]);
        put(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 20), trim, [sx * (half + 0.012), 0, zc * 0.25], [0, 0, Math.PI / 2]);
        put(new THREE.CylinderGeometry(0.01, 0.01, 0.02, 12), silver, [sx * (half + 0.028), 0, zc * 0.25], [0, 0, Math.PI / 2]);
      });
      put(new THREE.BoxGeometry(half * 2 + 0.012, 0.012, 0.035), ym, [0, dir * drop, zc * 0.25]);
      put(new THREE.CylinderGeometry(0.016, 0.016, 0.045, 16), trim, [0, dir * (drop + 0.025), zc * 0.25]);
      this._yokeDrop = drop + 0.045;
      this._yokeZ = zc * 0.25;
    }

    const s = mod.size;
    switch (mod.shape) {
      case 'reflector':
      case 'barndoor': {
        add(new THREE.CylinderGeometry(s / 2, 0.075, 0.13, 32, 1, true), mat(0xbfc3c8, { metalness: 0.6, roughness: 0.3, side: THREE.DoubleSide }), [0, 0, 0.065], [Math.PI / 2, 0, 0]);
        add(new THREE.CircleGeometry(0.05, 20), em, [0, 0, 0.01]);
        front = 0.13;
        if (mod.shape === 'barndoor') {
          const dm = darkMetal(); dm.side = THREE.DoubleSide;
          // 上下葉片
          [1, -1].forEach(y => {
            const pivot = new THREE.Group(); pivot.position.set(0, y * s / 2, 0.13); pivot.rotation.x = -y * 0.45; g.add(pivot);
            const leaf = new THREE.Mesh(new THREE.PlaneGeometry(s, 0.14), dm); leaf.position.set(0, 0, 0.07); leaf.rotation.x = Math.PI / 2; pivot.add(leaf);
          });
          // 左右葉片
          [1, -1].forEach(x => {
            const pivot = new THREE.Group(); pivot.position.set(x * s / 2, 0, 0.13); pivot.rotation.y = x * 0.45; g.add(pivot);
            const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.1, s), dm); leaf.position.set(0, 0, 0.05); leaf.rotation.y = Math.PI / 2; pivot.add(leaf);
          });
        }
        break;
      }
      case 'bare':
        add(new THREE.CircleGeometry(0.04, 20), em, [0, 0, 0.005]);
        front = 0.01; break;
      case 'spotlight':
        add(new THREE.CylinderGeometry(0.06, 0.07, 0.36, 20), darkMetal(), [0, 0, 0.18], [Math.PI / 2, 0, 0]);
        add(new THREE.CircleGeometry(0.05, 20), em, [0, 0, 0.361]);
        front = 0.37; break;
      case 'fresnel':
        add(new THREE.CylinderGeometry(0.1, 0.09, 0.12, 24), darkMetal(), [0, 0, 0.06], [Math.PI / 2, 0, 0]);
        add(new THREE.CircleGeometry(0.085, 24), em, [0, 0, 0.121]);
        front = 0.125; break;
      case 'dome': {
        // Lightdome：16 根傘骨撐出的深拋物面，外黑內銀，前方柔光布
        const d = mod.depth || 0.5, R = s / 2, r0 = 0.085;
        const diff = this.params.diffusion || 'double';
        const prof = (k) => { const pts = []; for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push(new THREE.Vector2(r0 + (R * k - r0) * Math.pow(t, 0.62), d * t)); } return pts; };
        const lathe = (k, m2) => { const o = add(new THREE.LatheGeometry(prof(k), 16, Math.PI / 16), m2, [0, 0, 0.004], [Math.PI / 2, 0, 0]); return o; };
        lathe(1, mat(0x34363b, { roughness: 0.75, flatShading: true, side: THREE.DoubleSide }));
        lathe(0.985, mat(0xc8ccd2, { roughness: 0.35, metalness: 0.5, flatShading: true, side: THREE.DoubleSide }));
        // 傘骨
        const rib = mat(0x121316, { roughness: 0.5 });
        for (let k = 0; k < 16; k++) {
          const ang = (k / 16) * Math.PI * 2 + Math.PI / 16;
          const pts = prof(1.004).map(v => new THREE.Vector3(Math.sin(ang) * v.x, Math.cos(ang) * v.x, v.y + 0.004));
          const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.0035, 5), rib);
          tube.userData.lightGear = true; g.add(tube);
        }
        // 前框與後方 speedring
        add(new THREE.TorusGeometry(R * 1.0, 0.007, 6, 48), mat(0x111214, { roughness: 0.7 }), [0, 0, d + 0.004]);
        add(new THREE.CylinderGeometry(0.095, 0.095, 0.03, 24), mat(0x2a2c30, { roughness: 0.5 }), [0, 0, 0.02], [Math.PI / 2, 0, 0]);
        if (diff === 'none') {
          add(new THREE.CircleGeometry(0.05, 20), em, [0, 0, 0.03]);
        } else {
          add(new THREE.CircleGeometry(R * 0.985, 48), em, [0, 0, d + 0.002]);
        }
        if (this.params.grid) {
          // 蜂巢：正面看得到透光，側面看較暗
          const gridM = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false });
          add(new THREE.CircleGeometry(R, 48), gridM, [0, 0, d + 0.012]);
          add(new THREE.CylinderGeometry(R, R, 0.04, 48, 1, true), mat(0x101113, { roughness: 0.8, side: THREE.DoubleSide }), [0, 0, d + 0.024], [Math.PI / 2, 0, 0]);
        }
        front = d + 0.02; break;
      }
      case 'strip':
        add(new THREE.BoxGeometry(0.3, 1.2, 0.3), mat(0x111111), [0, 0, 0.15]);
        add(new THREE.PlaneGeometry(0.28, 1.18), em, [0, 0, 0.301]);
        front = 0.31; break;
      case 'lantern':
        add(new THREE.SphereGeometry(s / 2, 24, 16), em, [0, 0, s / 2 + 0.05]);
        front = s / 2 + 0.05 - 0.03; break; // 點光源在燈籠中心
      case 'umbrella':
        add(new THREE.CylinderGeometry(s / 2, 0.01, 0.35, 16, 1, true), em, [0, 0, 0.45], [-Math.PI / 2, 0, 0]);
        add(new THREE.CylinderGeometry(0.004, 0.004, 0.7), mat(0x333333), [0, 0, 0.3], [Math.PI / 2, 0, 0]);
        front = 0.65; break;
      default: break;
    }
    return front;
  }

  updateStand() {
    const p = this.params;
    const h = this.root.position.y;
    const key = `${h.toFixed(4)}|${p.stand}|${p.boom}|${p.boomLen}|${this._yokeDrop}`;
    if (key === this._lastH) return;
    this._lastH = key;
    this.clearChildren(this.stand);
    this.stand.userData.keep = true;
    const fx = this.fixture;
    if (fx.sun || p.stand === 'none' || h < 0.12) return;
    const m = darkMetal();
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const rod = (a, b, r, mm = m) => {
      const dir = b.clone().sub(a); const len = dir.length(); if (len < 1e-3) return;
      const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mm);
      o.position.copy(a).add(b).multiplyScalar(0.5);
      o.quaternion.setFromUnitVectors(V(0, 1, 0), dir.normalize());
      o.userData.lightGear = true;
      this.stand.add(o);
    };
    const bz = p.boom ? -Math.max(0.3, p.boomLen) : 0; // 有延伸桿時燈架退到燈後方
    const yd = this._yokeDrop ?? 0.05;
    const topY = p.boom ? Math.max(0.1, yd + 0.04) : -yd;
    // 立柱
    rod(V(0, -h, bz), V(0, topY, bz), p.stand === 'cstand' ? 0.017 : 0.014);
    // 腳
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3 + (p.boom ? Math.PI / 6 : 0);
      if (p.stand === 'cstand') {
        // C-Stand 烏龜腳：三支高低錯開、近乎水平的腳
        const y0 = -h + 0.07 + i * 0.06;
        rod(V(0, y0, bz), V(Math.cos(a) * 0.5, -h + 0.015 + i * 0.01, bz + Math.sin(a) * 0.5), 0.011);
      } else if (p.stand === 'low') {
        rod(V(0, -h + 0.12, bz), V(Math.cos(a) * 0.26, -h + 0.01, bz + Math.sin(a) * 0.26), 0.01);
      } else {
        rod(V(0, -h + Math.min(0.55, h * 0.5), bz), V(Math.cos(a) * 0.42, -h + 0.01, bz + Math.sin(a) * 0.42), 0.01);
      }
    }
    if (p.stand === 'cstand') {
      const knob = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), m); knob.position.set(0, topY, bz); this.stand.add(knob);
    }
    // 延伸桿＋配重沙袋
    if (p.boom) {
      rod(V(0, topY, bz - 0.55), V(0, topY, 0), 0.012);
      rod(V(0, topY, 0), V(0, yd, 0), 0.01);
      const bag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.26), mat(0x7a6a4f, { roughness: 1 }));
      bag.position.set(0, topY - 0.08, bz - 0.55); this.stand.add(bag);
    }
    // 地上沙袋（大燈 / C-Stand / 延伸桿）
    if (p.boom || p.stand === 'cstand' || fx.watts >= 300) {
      const bag = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.18), mat(0x7a6a4f, { roughness: 1 }));
      bag.position.set(0.25, -h + 0.05, bz); this.stand.add(bag);
    }
    this.stand.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }

  /** 每次參數或相機（WB/快門）改變時重算 */
  updateLight() {
    const p = this.params, fx = this.fixture, mod = this.modifier;
    const out = computeLightOutput(fx, p, app.cameraShutter);
    this.output = out;
    const col = lightColor(p, app.cameraWB);
    const L = this.light;
    L.color.copy(col);
    L.visible = p.on;
    L.userData.wantShadow = p.castShadow && p.on;
    L.castShadow = L.userData.wantShadow && !L.userData.budgetOff;
    if (fx.sun) {
      L.intensity = out.lux;
      L.target.position.set(0, 0, 1.2);
    } else if (L.isPointLight) {
      L.intensity = out.cd;
      if (mod.shape === 'lantern') L.shadow.radius = 6;
    } else {
      L.intensity = out.cd;
      const half = THREE.MathUtils.degToRad(Math.min(170, out.beam) / 2);
      const size = out.size ?? mod.size;
      const soft = size > 0.3;
      L.angle = Math.min(Math.PI / 2 - 0.01, half * (soft ? 1.35 : 1.18));
      L.penumbra = soft ? 0.9 : mod.shape === 'spotlight' ? 0.08 : mod.shape === 'fresnel' ? 0.35 : 0.5;
      L.radius = size / 2; // PathTracer 真實面光源半徑 → 軟陰影
      // 陰影貼圖視角上限約 70°（燈通常瞄準主體），換取臉部細節陰影解析度
      L.shadow.focus = Math.min(1, THREE.MathUtils.degToRad(35) / L.angle);
      L.shadow.radius = Math.max(1.5, Math.min(12, size * 10));
      L.shadow.blurSamples = 16;
    }
    // 燈面亮度（顯示用，對數壓縮）
    if (this.emissiveMat) {
      const glow = p.on ? Math.min(6, 0.6 + Math.log10(1 + (out.cd || out.lux || 0)) * 0.9) : 0;
      this.emissiveMat.emissive.copy(col).multiplyScalar(1);
      this.emissiveMat.emissiveIntensity = glow;
      this.emissiveMat.color.set(p.on ? 0xffffff : 0x555555);
      this.emissiveMat.userData.glow = glow;
    }
    if (this.beamHelper) this.beamHelper.visible = app.settings.showBeams && p.on;
  }

  update() { this.updateStand(); }

  /** 光源世界座標與方向 */
  getEmitter() {
    const pos = new THREE.Vector3(); this.light.getWorldPosition(pos);
    const dir = new THREE.Vector3(0, 0, 1).transformDirection(this.head.matrixWorld).normalize();
    return { pos, dir };
  }

  /** 計算某點（法線）上的照度 lux（不含遮擋） */
  illuminanceAt(point, normal = null) {
    if (!this.params.on) return 0;
    const fx = this.fixture, out = this.output;
    this.root.updateMatrixWorld(true);
    const { pos, dir } = this.getEmitter();
    if (fx.sun) {
      const ndl = normal ? Math.max(0, -dir.dot(normal)) : 1;
      return out.lux * ndl;
    }
    const v = point.clone().sub(pos);
    const d = Math.max(0.05, v.length());
    v.normalize();
    let att = 1;
    if (!(fx.omni || this.modifier.shape === 'lantern')) {
      const L = this.light;
      const cosA = v.dot(dir);
      const cosOuter = Math.cos(L.angle), cosInner = Math.cos(L.angle * (1 - L.penumbra));
      att = THREE.MathUtils.smoothstep(cosA, cosOuter, cosInner);
    }
    const ndl = normal ? Math.max(0, -v.dot(normal)) : 1;
    return (out.cd / (d * d)) * att * ndl;
  }

  aimAt(target) {
    this.root.updateMatrixWorld(true);
    const pos = this.root.position.clone();
    const v = target.clone().sub(pos);
    const yaw = Math.atan2(v.x, v.z);
    const horiz = Math.hypot(v.x, v.z);
    const tilt = Math.atan2(-v.y, horiz);
    this.root.rotation.set(0, yaw, 0);
    this.params.tilt = round(THREE.MathUtils.radToDeg(tilt), 1);
    this.head.rotation.x = tilt;
  }

  getSchema() {
    const p = this.params, fx = this.fixture, mod = this.modifier;
    const fixtureOpts = Object.entries(FIXTURES).map(([k, v]) => ({ value: k, label: (v.inRental ? '★ ' : '') + v.name }));
    const s = [
      { key: 'name', label: '名稱', type: 'text' },
      { type: 'section', label: '燈具與控光' },
      { key: 'fixture', label: '燈具', type: 'select', options: fixtureOpts, hint: fx.note },
    ];
    if (!fx.sun) s.push({ key: 'modifier', label: '控光配件', type: 'select', options: modifiersFor(p.fixture).map(k => ({ value: k, label: (MODIFIERS[k].inRental ? '★ ' : '') + MODIFIERS[k].name })) });
    if (mod.beamOptions) s.push({ key: 'beam', label: '投影鏡角度', type: 'select', options: mod.beamOptions.map(b => ({ value: b, label: b + '°' })), num: true });
    if (mod.beamRange) s.push({ key: 'beam', label: '菲涅耳聚散', type: 'range', min: mod.beamRange[0], max: mod.beamRange[1], step: 1, unit: '°' });
    if (mod.shape === 'dome') s.push({ key: 'diffusion', label: '柔光布', type: 'select', options: Object.entries(DIFFUSION).map(([k, v]) => ({ value: k, label: v.name })) });
    if (mod.grid) s.push({ key: 'grid', label: '加蜂巢網格（40°）', type: 'checkbox' });
    if (fx.kind === 'tube') s.push({ key: 'tubeOrient', label: '燈棒方向', type: 'select', options: [{ value: 'v', label: '直立' }, { value: 'h', label: '橫放' }] });
    s.push({ type: 'section', label: '亮度與色溫' }, { key: 'on', label: '開燈', type: 'checkbox' });
    if (fx.flash) {
      s.push({ key: 'flashStop', label: '閃燈出力', type: 'range', min: 0, max: 7, step: 1 / 3, format: v => { const i = Math.floor(v + 1e-6); const r = Math.round((v - i) * 3); return FLASH_POWERS[Math.min(7, i)] + (r ? ` −${r}/3` : ''); } });
      if (!fx.studio) s.push({ key: 'zoom', label: '燈頭變焦', type: 'range', min: 24, max: 200, step: 1, unit: 'mm' });
    } else if (fx.sun) {
      s.push({ key: 'sunLux', label: '日光照度', type: 'range', min: 1000, max: 110000, step: 500, unit: 'lux' });
    } else {
      s.push({ key: 'dimmer', label: '亮度', type: 'range', min: 1, max: 100, step: 1, unit: '%' });
    }
    if (p.rgbMode) {
      s.push({ key: 'hue', label: '色相 (HSI)', type: 'range', min: 0, max: 360, step: 1, unit: '°', gradient: 'hue' });
      s.push({ key: 'sat', label: '飽和度', type: 'range', min: 0, max: 1, step: 0.01 });
    } else if (fx.cct[0] !== fx.cct[1]) {
      s.push({ key: 'cct', label: '色溫', type: 'range', min: fx.cct[0], max: fx.cct[1], step: 50, unit: 'K', gradient: 'kelvin' });
    } else {
      s.push({ type: 'info', label: '色溫', text: `${fx.cct[0]}K（固定）` });
    }
    if (!p.rgbMode && !fx.flash && !fx.sun) s.push({ key: 'tint', label: '綠/洋紅 (G/M)', type: 'range', min: -1, max: 1, step: 0.05 });
    if (fx.rgb) s.push({ key: 'rgbMode', label: 'RGB 彩色模式', type: 'checkbox' });
    if (!fx.sun) {
      s.push({ type: 'section', label: '燈架' },
        { key: 'stand', label: '燈架', type: 'select', options: Object.entries(STANDS).map(([k, v]) => ({ value: k, label: (v.inRental ? '★ ' : '') + v.name })) },
        { key: 'boom', label: '★ 加延伸桿（燈頭伸出去）', type: 'checkbox' });
      if (p.boom) s.push({ key: 'boomLen', label: '延伸長度', type: 'range', min: 0.3, max: 2.0, step: 0.05, unit: 'm' });
      const maxH = STANDS[p.stand]?.maxH ?? 99;
      if (this.root.position.y > maxH + 0.15) s.push({ type: 'warn', text: `燈高超過${STANDS[p.stand].name}的最高高度（約 ${maxH} m），請換燈架或降低。` });
    }
    s.push(
      { type: 'section', label: '位置與方向' },
      { key: '__height', label: '燈高', type: 'range', min: 0.1, max: fx.sun ? 15 : 4.5, step: 0.01, unit: 'm' },
      { key: 'tilt', label: '俯仰角（正值朝下）', type: 'range', min: -90, max: 90, step: 1, unit: '°' },
      { key: '__yaw', label: '水平方向', type: 'range', min: -180, max: 180, step: 1, unit: '°' },
      { key: 'castShadow', label: '產生陰影', type: 'checkbox' },
      ...(this.light?.userData.budgetOff ? [{ type: 'warn', text: '場景燈數過多，即時預覽暫時關閉這顆燈的陰影（物理光追渲染仍會計算完整陰影）。' }] : []),
      { type: 'buttons', buttons: [{ id: 'aim-subject', label: '🎯 對準人物臉部' }, { id: 'aim-camera', label: '對準鏡頭前方' }] },
      { type: 'info', label: '輸出', text: this.outputText() }
    );
    return s;
  }

  outputText() {
    const o = this.output, fx = this.fixture;
    if (fx.sun) return `${Math.round(o.lux).toLocaleString()} lux（平行光）`;
    const lux1 = Math.round(o.cd);
    const lux2 = Math.round(o.cd / 4);
    let t = `中心 1m ≈ ${lux1.toLocaleString()} lux｜2m ≈ ${lux2.toLocaleString()} lux｜光束 ${Math.round(o.beam)}°｜發光面 ${Math.round(o.size * 100)}cm`;
    if (fx.flash) t += '（閃燈：已依目前快門換算等效連續光）';
    return t;
  }

  describe() {
    const p = this.params, fx = this.fixture, mod = this.modifier;
    const col = p.rgbMode ? `RGB hue ${p.hue}° sat ${Math.round(p.sat * 100)}%` : `${p.cct}K`;
    const pw = fx.flash ? `power 1/${Math.round(Math.pow(2, p.flashStop))}` : fx.sun ? `${p.sunLux} lux` : `${p.dimmer}%`;
    return `${fx.name} with ${fx.sun ? 'direct sun' : mod.name}, ${pw}, ${col}`;
  }

  colorCss() {
    const p = this.params;
    return p.rgbMode ? `hsl(${p.hue},${p.sat * 100}%,55%)` : kelvinCss(p.cct);
  }
}
