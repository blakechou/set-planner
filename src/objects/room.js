import * as THREE from 'three';
import { mat, markHelper, disposeObject } from '../core/entity.js';
import { app } from '../core/app.js';

export const ROOM_DEFAULTS = {
  width: 6, depth: 7, height: 3.2,
  wallColor: '#e9e6e1',
  floorType: 'concrete',
  floorColor: '#8c8a86',
  ceiling: true,
  ceilingColor: '#f2f2f2',
  cyc: false,
  cycColor: '#f4f4f4',
  photos: {},           // { back, front, left, right, floor } dataURL
  photoBrightness: 0.85,
  envPhotos: []          // 原始環境照片（給 AI 參考）
};

export const FLOOR_TYPES = { concrete: '水泥/環氧地坪', wood: '木地板', tile: '磁磚', carpet: '地毯', white: '白色地坪（攝影棚）', black: '黑色地坪', custom: '純色' };
export const WALL_NAMES = { back: '後牆（正對相機）', front: '前牆', left: '左牆', right: '右牆', floor: '地板' };

function canvasTex(draw, size = 512, repeat = [1, 1]) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function rand(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function floorTexture(type, color, w, d) {
  const base = new THREE.Color(color);
  const css = (c) => `#${c.getHexString()}`;
  if (type === 'wood') return canvasTex((g, S) => {
    const r = rand(7);
    const rows = 8;
    for (let i = 0; i < rows; i++) {
      let x = -r() * 200;
      while (x < S) {
        const len = 180 + r() * 220;
        const c = new THREE.Color(0x8b6440).offsetHSL((r() - 0.5) * 0.02, (r() - 0.5) * 0.1, (r() - 0.5) * 0.08);
        g.fillStyle = css(c); g.fillRect(x, i * S / rows, len, S / rows);
        g.strokeStyle = 'rgba(0,0,0,0.25)'; g.strokeRect(x, i * S / rows, len, S / rows);
        for (let k = 0; k < 6; k++) { g.strokeStyle = `rgba(40,20,0,${0.05 + r() * 0.08})`; g.beginPath(); const yy = i * S / rows + r() * S / rows; g.moveTo(x, yy); g.bezierCurveTo(x + len / 3, yy + 3, x + len * 2 / 3, yy - 3, x + len, yy); g.stroke(); }
        x += len;
      }
    }
  }, 1024, [w / 3, d / 3]);
  if (type === 'tile') return canvasTex((g, S) => {
    g.fillStyle = css(base); g.fillRect(0, 0, S, S);
    const r = rand(3);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = css(base.clone().offsetHSL(0, 0, (r() - 0.5) * 0.04)); g.fillRect(i * S / 4 + 2, j * S / 4 + 2, S / 4 - 4, S / 4 - 4); }
  }, 512, [w / 2.4, d / 2.4]);
  if (type === 'concrete' || type === 'carpet') return canvasTex((g, S) => {
    g.fillStyle = css(base); g.fillRect(0, 0, S, S);
    const r = rand(11);
    const n = type === 'carpet' ? 30000 : 9000;
    for (let i = 0; i < n; i++) { const l = (r() - 0.5) * (type === 'carpet' ? 0.12 : 0.08); g.fillStyle = css(base.clone().offsetHSL(0, 0, l)); g.fillRect(r() * S, r() * S, 2 + r() * (type === 'carpet' ? 2 : 6), 2 + r() * 3); }
  }, 512, [w / 2, d / 2]);
  return null;
}

export class Room {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group(); this.group.name = 'Room';
    scene.add(this.group);
    this.params = JSON.parse(JSON.stringify(ROOM_DEFAULTS));
    this.walls = {};
    this.build();
  }

  setParams(p) { Object.assign(this.params, p); this.build(); }

  build() {
    const p = this.params;
    for (const c of [...this.group.children]) { this.group.remove(c); disposeObject(c); }
    this.walls = {};
    app.markDirty?.();
    const { width: W, depth: D, height: H } = p;

    const photoMat = (key, fallback) => {
      const src = p.photos?.[key];
      if (!src) return fallback;
      const t = new THREE.TextureLoader().load(src);
      t.colorSpace = THREE.SRGBColorSpace;
      const v = p.photoBrightness;
      return mat(new THREE.Color(v, v, v), { map: t, roughness: 0.9 });
    };

    // 地板
    let floorM;
    const fcol = p.floorType === 'white' ? '#ececec' : p.floorType === 'black' ? '#141414' : p.floorType === 'wood' ? '#ffffff' : p.floorColor;
    const ftex = floorTexture(p.floorType, fcol, W, D);
    floorM = mat(ftex ? '#ffffff' : fcol, { map: ftex, roughness: p.floorType === 'wood' ? 0.55 : p.floorType === 'tile' ? 0.3 : p.floorType === 'white' ? 0.6 : 0.85 });
    floorM = photoMat('floor', floorM);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorM);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.name = 'floor';
    floor.userData.roomPart = 'floor';
    this.group.add(floor); this.floor = floor;

    const wallM = () => mat(p.wallColor, { roughness: 0.92 });
    const mk = (key, w, h, pos, rotY, normal) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), photoMat(key, wallM()));
      m.position.copy(pos); m.rotation.y = rotY; m.receiveShadow = true; m.castShadow = false;
      m.userData.roomPart = key; m.userData.inward = normal;
      m.name = key;
      this.group.add(m); this.walls[key] = m;
      return m;
    };
    mk('back', W, H, new THREE.Vector3(0, H / 2, -D / 2), 0, new THREE.Vector3(0, 0, 1));
    mk('front', W, H, new THREE.Vector3(0, H / 2, D / 2), Math.PI, new THREE.Vector3(0, 0, -1));
    mk('left', D, H, new THREE.Vector3(-W / 2, H / 2, 0), Math.PI / 2, new THREE.Vector3(1, 0, 0));
    mk('right', D, H, new THREE.Vector3(W / 2, H / 2, 0), -Math.PI / 2, new THREE.Vector3(-1, 0, 0));
    if (p.ceiling) {
      const c = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat(p.ceilingColor, { roughness: 0.95 }));
      c.rotation.x = Math.PI / 2; c.position.y = H; c.userData.roomPart = 'ceiling'; c.userData.inward = new THREE.Vector3(0, -1, 0);
      c.receiveShadow = true;
      this.group.add(c); this.walls.ceiling = c;
    }
    // 無影牆（後牆弧形）
    if (p.cyc) {
      const R = 1.0, seg = 16;
      const v = [], idx = [];
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI / 2;
        const y = R - R * Math.cos(a) + 0.002, z = -D / 2 + R - R * Math.sin(a) + 0.002;
        v.push(-W / 2, y, z, W / 2, y, z);
        if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      const cyc = new THREE.Mesh(geo, mat(p.cycColor, { roughness: 0.9, side: THREE.DoubleSide }));
      cyc.receiveShadow = true; cyc.userData.roomPart = 'cyc';
      this.group.add(cyc);
      this.walls.back.material.color.set(p.cycColor);
      if (!p.photos?.floor) { floorM.map = null; floorM.color.set(p.cycColor); floorM.roughness = 0.9; }
    }

    // 地面格線（輔助）
    const grid = new THREE.GridHelper(Math.max(W, D), Math.round(Math.max(W, D) * 2), 0x6b7380, 0x3d434c);
    grid.position.y = 0.003;
    grid.material.transparent = true; grid.material.opacity = 0.35;
    markHelper(grid);
    this.group.add(grid); this.grid = grid;
  }

  /** 房間平均反射率（自動估算環境反彈用） */
  get reflectance() {
    const p = this.params;
    const lum = c => { const k = new THREE.Color(c); return 0.2126 * k.r + 0.7152 * k.g + 0.0722 * k.b; };
    const wallR = p.cyc ? lum(p.cycColor) : lum(p.wallColor) * (Object.keys(p.photos || {}).length ? 0.6 : 1);
    const floorR = p.floorType === 'white' ? 0.7 : p.floorType === 'black' ? 0.04 : p.floorType === 'wood' ? 0.25 : lum(p.floorColor);
    const ceilR = p.ceiling ? lum(p.ceilingColor) : 0;
    const { width: W, depth: D, height: H } = p;
    const aw = 2 * (W + D) * H, af = W * D;
    return { rho: (wallR * aw + floorR * af + ceilR * af) / (aw + af * 2), area: aw + af * 2 };
  }

  /** 依相機位置隱藏擋住視線的牆（剖面視圖） */
  autoHide(camPos, enable) {
    for (const [k, w] of Object.entries(this.walls)) {
      if (!enable) { w.visible = true; continue; }
      const n = w.userData.inward;
      const toCam = camPos.clone().sub(w.position);
      w.visible = toCam.dot(n) > 0; // 相機在牆內側才顯示
    }
  }
  showAll() { Object.values(this.walls).forEach(w => (w.visible = true)); }

  serialize() { return JSON.parse(JSON.stringify(this.params)); }
}
