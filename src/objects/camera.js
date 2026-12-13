import * as THREE from 'three';
import { PhysicalCamera } from 'three-gpu-pathtracer';
import { Entity, mat, markHelper } from '../core/entity.js';
import { app } from '../core/app.js';
import { CAMERA_BODIES, LENSES, F_STOPS, SHUTTERS, ISOS, ASPECTS, shutterLabel } from '../data/gear.js';
import { lensFovV, depthOfField, EV100, round, fStopLabel } from '../utils/photo.js';

const DEFAULTS = {
  __name: '相機',
  body: 'sony-a7s3',
  lens: 'tamron-35-150',
  focal: 85,
  aperture: 2.8,
  shutter: 1 / 125,
  iso: 100,
  wb: 5600,
  nd: 0,
  aspect: '16:9',
  focusMode: 'subject',
  focusDist: 2.5,
  tilt: 0,
  roll: 0,
  showFrustum: true
};

export class CameraEntity extends Entity {
  constructor(data = {}) {
    super('camera', DEFAULTS, data);
    if (!data.transform) this.root.position.set(0, 1.5, 3.2), this.root.rotation.set(0, Math.PI, 0);
    this.head = new THREE.Group(); this.head.userData.keep = true;
    this.tripod = new THREE.Group(); this.tripod.userData.keep = true;
    this.root.add(this.head, this.tripod);
    this.cam = new PhysicalCamera(40, 1.5, 0.03, 100);
    this.cam.rotation.y = Math.PI; // 讓相機朝 +Z
    this.cam.userData.keep = true;
    this.head.add(this.cam);
    this._lastH = -1;
    this.build();
  }

  get bodyData() { return CAMERA_BODIES[this.params.body] || CAMERA_BODIES['sony-a7s3']; }
  get lensData() { return LENSES[this.params.lens] || LENSES['tamron-35-150']; }
  get aspectValue() { return ASPECTS[this.params.aspect] || 1.5; }
  get maxAperture() { return this.lensData.maxF(this.params.focal); }
  get coc() { const [w, h] = this.bodyData.sensor; return Math.hypot(w, h) / 1442; }

  build() {
    const p = this.params, L = this.lensData;
    p.focal = Math.max(L.zoom[0], Math.min(L.zoom[1], p.focal));
    p.aperture = Math.max(this.maxAperture, Math.min(L.minF, p.aperture));
    this.clearChildren(this.head);
    this.head.rotation.set(THREE.MathUtils.degToRad(p.tilt), 0, THREE.MathUtils.degToRad(p.roll));

    // 機身
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.075), mat(0x15161a, { roughness: 0.55 }));
    body.position.set(0, 0.005, -0.06);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, 0.04), mat(0x101012, { roughness: 0.7 }));
    grip.position.set(-0.055, 0, -0.025);
    const lensLen = 0.06 + Math.min(0.17, p.focal / 900);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.033, lensLen, 24), mat(0x0d0d0f, { roughness: 0.4 }));
    lens.rotation.x = Math.PI / 2; lens.position.z = lensLen / 2 - 0.02;
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.028, 24), mat(0x223355, { roughness: 0.05, metalness: 0.6 }));
    glass.position.z = lensLen - 0.019;
    const red = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 6), new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xff0000, emissiveIntensity: 2 }));
    red.position.set(0.05, 0.05, -0.03);
    [body, grip, lens, glass, red].forEach(m => { m.userData.cameraGear = true; m.castShadow = true; this.head.add(m); });

    // 鏡頭光學設定
    const { fov, w, h } = lensFovV(p.focal, ...this.bodyData.sensor, this.aspectValue);
    this.cam.fov = fov;
    this.cam.aspect = this.aspectValue;
    this.cam.filmGauge = Math.max(w, h);
    this.cam.fStop = p.aperture;
    this.cam.apertureBlades = 9;
    this.cam.updateProjectionMatrix();
    this.sensorCrop = { w, h };

    // 視野框（輔助）
    if (p.showFrustum) {
      const d = 1.6;
      const hh = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * d, ww = hh * this.aspectValue;
      const pts = [];
      const c = [[-ww, -hh], [ww, -hh], [ww, hh], [-ww, hh]];
      c.forEach(([x, y]) => pts.push(0, 0, 0.02, x, y, d));
      for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; pts.push(a[0], a[1], d, b[0], b[1], d); }
      // 上方指示三角
      pts.push(-ww * 0.3, hh * 1.05, d, 0, hh * 1.3, d, 0, hh * 1.3, d, ww * 0.3, hh * 1.05, d);
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const isActive = app.activeCamera === this;
      const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: isActive ? 0x4dd0ff : 0x8899aa, transparent: true, opacity: 0.85 }));
      markHelper(lines);
      this.head.add(lines);
      this.frustum = lines;
    }
    this._lastH = -1;
    this.updateTripod();
  }

  updateTripod() {
    const h = this.root.position.y;
    if (Math.abs(h - this._lastH) < 1e-4) return;
    this._lastH = h;
    this.clearChildren(this.tripod);
    if (h < 0.25) return;
    const m = mat(0x222428, { roughness: 0.5, metalness: 0.4 });
    const headM = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.08, 12), m);
    headM.position.y = -0.09;
    this.tripod.add(headM);
    const legLen = Math.hypot(h - 0.13, 0.35);
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3 + Math.PI / 6;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, legLen, 6), m);
      const foot = new THREE.Vector3(Math.cos(a) * 0.35, -h, Math.sin(a) * 0.35);
      const top = new THREE.Vector3(0, -0.13, 0);
      leg.position.copy(top).add(foot).multiplyScalar(0.5);
      leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(foot).normalize());
      this.tripod.add(leg);
    }
    this.tripod.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  }

  update() {
    this.updateTripod();
    // 自動對焦主體眼睛
    const p = this.params;
    if (p.focusMode === 'subject' && app.subject) {
      const eye = app.subject.getEyePosition();
      const pos = new THREE.Vector3(); this.cam.getWorldPosition(pos);
      p.focusDist = round(Math.max(0.1, pos.distanceTo(eye)), 2);
    }
    this.cam.focusDistance = p.focusDist;
    this.cam.fStop = p.aperture;
  }

  aimAt(target) {
    const pos = this.root.position.clone();
    const v = target.clone().sub(pos);
    this.root.rotation.set(0, Math.atan2(v.x, v.z), 0);
    const t = Math.atan2(-v.y, Math.hypot(v.x, v.z));
    this.params.tilt = round(THREE.MathUtils.radToDeg(t), 1);
    this.head.rotation.x = t;
  }

  exposureInfo() {
    const p = this.params;
    return { ev: EV100(p.aperture, p.shutter, p.iso) + p.nd, N: p.aperture, t: p.shutter, iso: p.iso };
  }

  dofInfo() {
    const p = this.params;
    return depthOfField(p.focal, p.aperture, p.focusDist, this.coc);
  }

  getSchema() {
    const p = this.params, B = this.bodyData, L = this.lensData;
    const maxF = this.maxAperture;
    const fstops = F_STOPS.filter(f => f >= maxF - 1e-3 && f <= L.minF);
    if (!fstops.includes(maxF)) fstops.unshift(maxF);
    const dof = this.dofInfo();
    const hfov = 2 * THREE.MathUtils.radToDeg(Math.atan(this.sensorCrop.w / 2 / p.focal));
    const warnings = [];
    if (p.shutter > 1 / (p.focal * B.crop) * 1.01) warnings.push(`手持安全快門建議 ≥ 1/${Math.round(p.focal * B.crop)}`);
    const flashes = app.entities.filter(e => e.type === 'light' && e.params.on && e.fixture.flash);
    if (flashes.length && p.shutter < B.sync - 1e-6) warnings.push(`使用閃燈：快門 ${shutterLabel(p.shutter)} 超過同步速度 ${shutterLabel(B.sync)}，需 HSS（出力會大幅下降）`);
    if (p.iso > 6400) warnings.push('ISO 偏高，畫面雜訊會明顯');
    if (p.focusDist < L.mfd) warnings.push(`對焦距離小於鏡頭最近對焦 ${L.mfd}m`);
    const s = [
      { key: 'name', label: '名稱', type: 'text' },
      { type: 'buttons', buttons: [{ id: 'set-active', label: app.activeCamera === this ? '✅ 目前預覽相機' : '設為預覽相機' }, { id: 'from-view', label: '📍 移到目前視角' }, { id: 'aim-subject', label: '🎯 對準人物' }] },
      { type: 'section', label: '機身與鏡頭' },
      { key: 'body', label: '機身', type: 'select', options: Object.entries(CAMERA_BODIES).map(([k, v]) => ({ value: k, label: (v.inRental ? '★ ' : '') + v.name })) },
      { key: 'lens', label: '鏡頭', type: 'select', options: Object.entries(LENSES).map(([k, v]) => ({ value: k, label: (v.inRental ? '★ ' : '') + v.name })) },
    ];
    if (L.zoom[0] !== L.zoom[1]) s.push({ key: 'focal', label: '焦段', type: 'range', min: L.zoom[0], max: L.zoom[1], step: 1, unit: 'mm' });
    else s.push({ type: 'info', label: '焦段', text: `${L.zoom[0]}mm 定焦` });
    s.push(
      { type: 'info', label: '視角', text: `水平 ${round(hfov, 1)}°｜等效全幅 ${Math.round(p.focal * B.crop)}mm` },
      { key: 'aspect', label: '畫面比例', type: 'select', options: Object.keys(ASPECTS).map(k => ({ value: k, label: k })) },
      { type: 'section', label: '曝光' },
      { key: 'aperture', label: '光圈', type: 'select', options: fstops.map(f => ({ value: f, label: fStopLabel(f) })), num: true },
      { key: 'shutter', label: '快門', type: 'select', options: SHUTTERS.map(t => ({ value: t, label: shutterLabel(t) })), num: true },
      { key: 'iso', label: 'ISO', type: 'select', options: ISOS.filter(i => i >= B.iso[0] && i <= B.iso[1]).map(i => ({ value: i, label: String(i) })), num: true },
      { key: 'nd', label: 'ND 減光', type: 'range', min: 0, max: 10, step: 1, unit: ' 檔' },
      { key: 'wb', label: '白平衡', type: 'range', min: 2500, max: 10000, step: 50, unit: 'K', gradient: 'kelvin' },
      { type: 'section', label: '對焦與景深' },
      { key: 'focusMode', label: '對焦', type: 'select', options: [{ value: 'subject', label: '自動：人物眼睛' }, { value: 'manual', label: '手動距離' }] },
      { key: 'focusDist', label: '對焦距離', type: 'range', min: 0.2, max: 15, step: 0.01, unit: 'm', disabled: p.focusMode === 'subject' },
      { type: 'info', label: '景深', text: `${round(dof.near, 2)}m – ${dof.far === Infinity ? '∞' : round(dof.far, 2) + 'm'}（共 ${dof.far === Infinity ? '∞' : round((dof.far - dof.near) * 100, 0) + 'cm'}）` },
      { type: 'section', label: '機位' },
      { key: '__height', label: '鏡頭高度', type: 'range', min: 0.05, max: 3.5, step: 0.01, unit: 'm' },
      { key: 'tilt', label: '俯仰（正值朝下）', type: 'range', min: -90, max: 90, step: 0.5, unit: '°' },
      { key: '__yaw', label: '水平方向', type: 'range', min: -180, max: 180, step: 1, unit: '°' },
      { key: 'roll', label: '荷蘭角（傾斜）', type: 'range', min: -45, max: 45, step: 0.5, unit: '°' },
      { key: 'showFrustum', label: '顯示視野框', type: 'checkbox' },
    );
    if (warnings.length) s.push({ type: 'warn', text: warnings.join('\n') });
    return s;
  }

  describe() {
    const p = this.params;
    return `${this.bodyData.name} + ${this.lensData.name} at ${p.focal}mm, ${fStopLabel(p.aperture)}, ${shutterLabel(p.shutter)}, ISO ${p.iso}, WB ${p.wb}K, aspect ${p.aspect}`;
  }
}
