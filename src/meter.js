import * as THREE from 'three';
import { app } from './core/app.js';
import { incidentFStop, fStopLabel, solidAngle } from './utils/photo.js';
import { shutterLabel } from './data/gear.js';

const ray = new THREE.Raycaster();

/** 收集可遮擋物件 */
function occluders(exclude) {
  const list = [];
  app.scene.traverse(o => {
    if (!o.isMesh || !o.visible || o.userData.helper || o.userData.lightGear) return;
    if (o.material?.transparent && o.material.opacity < 0.5) return;
    let p = o, skip = false;
    while (p) { if (exclude.includes(p)) { skip = true; break; } p = p.parent; }
    if (!skip) list.push(o);
  });
  return list;
}

/** 光線是否被擋 */
export function makeOcclusionTest(excludeRoots = []) {
  let cache = null;
  return (light, point) => {
    cache ||= occluders(excludeRoots);
    const { pos, dir } = light.getEmitter();
    let from = pos, to = point;
    if (light.fixture.sun) from = point.clone().sub(dir.clone().multiplyScalar(30));
    const v = to.clone().sub(from); const dist = v.length(); v.normalize();
    ray.set(from, v); ray.near = 0.05; ray.far = dist - 0.08;
    const lightRoot = light.root;
    const hits = ray.intersectObjects(cache, false).filter(h => { let p = h.object; while (p) { if (p === lightRoot) return false; p = p.parent; } return true; });
    return hits.length > 0;
  };
}

/** 估算房間內反彈光（積分球公式） */
export function estimateAmbient() {
  if (app.settings.ambientMode === 'manual') return app.settings.ambientLux;
  const room = app.room;
  let flux = 0;
  for (const e of app.entities) {
    if (e.type === 'light' && e.params.on) {
      const o = e.output;
      if (e.fixture.sun) flux += o.lux * 3; // 假設約 3m² 陽光照進
      else flux += o.cd * solidAngle(Math.min(359, o.beam)) * 0.85;
    }
    if (e.type === 'prop' && e.ownLight?.visible) flux += e.ownLight.intensity * (e.params.kind === 'window' ? Math.PI : 4 * Math.PI) * 0.8;
  }
  const { rho, area } = room.reflectance;
  const r = Math.min(0.9, rho);
  return (flux * r / (area * (1 - r))) * 0.7;
}

/** 測光表：主體眼睛位置 */
export function meterReading() {
  const subj = app.subject;
  const cam = app.activeCamera;
  if (!subj || !cam) return null;
  const eye = subj.getEyePosition();
  const camPos = cam.cam.getWorldPosition(new THREE.Vector3());
  const domeDir = camPos.clone().sub(eye).normalize(); // 測光球朝向相機
  const occ = makeOcclusionTest([subj.bones.head || subj.root]);
  const rows = [];
  for (const l of app.entities.filter(e => e.type === 'light')) {
    if (!l.params.on) continue;
    let e = l.illuminanceAt(eye, null);
    if (e <= 0.01) { rows.push({ light: l, lux: 0, blocked: false }); continue; }
    const { pos, dir } = l.getEmitter();
    const toLight = l.fixture.sun ? dir.clone().negate() : pos.clone().sub(eye).normalize();
    const cos = toLight.dot(domeDir);
    const dome = cos > -0.5 ? (1 + cos) / 2 * Math.min(1, (cos + 0.5) * 2) : 0; // 半球測光球響應
    const blocked = occ(l, eye);
    e = e * dome * (blocked ? 0.04 : 1);
    rows.push({ light: l, lux: e, blocked, angle: THREE.MathUtils.radToDeg(Math.acos(Math.max(-1, Math.min(1, cos)))) });
  }
  // 道具上的光源：反光板反彈、窗光、實用燈
  const occProps = makeOcclusionTest([subj.bones.head || subj.root]);
  for (const p of app.entities.filter(e => e.type === 'prop')) {
    for (const L of [p.bounceLight, p.ownLight]) {
      if (!L || !L.visible || L.intensity <= 0) continue;
      const pos = L.getWorldPosition(new THREE.Vector3());
      const v = eye.clone().sub(pos); const d = Math.max(0.05, v.length()); v.normalize();
      let att = 1;
      if (L.isSpotLight) {
        const dir = L.target.getWorldPosition(new THREE.Vector3()).sub(pos).normalize();
        att = THREE.MathUtils.smoothstep(v.dot(dir), Math.cos(L.angle), Math.cos(L.angle * (1 - L.penumbra)));
      }
      const cos = v.clone().negate().dot(domeDir);
      const dome = cos > -0.5 ? (1 + cos) / 2 * Math.min(1, (cos + 0.5) * 2) : 0;
      const blocked = occProps({ getEmitter: () => ({ pos, dir: v }), fixture: {}, root: p.root }, eye);
      rows.push({ bounce: p, kind: L === p.bounceLight ? 'bounce' : 'own', lux: L.intensity / (d * d) * att * dome * (blocked ? 0.04 : 1), blocked });
    }
  }
  const ambient = estimateAmbient();
  const total = rows.reduce((a, r) => a + r.lux, 0) + ambient;
  const cp = cam.params;
  const N = incidentFStop(total, cp.shutter, cp.iso) * Math.pow(2, -cp.nd / 2);
  const diff = 2 * Math.log2(N / cp.aperture); // 正：過曝檔數
  const sorted = rows.filter(r => r.lux > 0).sort((a, b) => b.lux - a.lux);
  const key = sorted[0]?.lux || 0;
  const fill = (sorted[1]?.lux || 0) + ambient;
  // 主光在臉的哪一側：計算主光相對於相機-主體軸的角度
  let keySide = '';
  if (sorted[0]) {
    const pos = sorted[0].light ? sorted[0].light.getEmitter().pos : sorted[0].bounce.root.getWorldPosition(new THREE.Vector3());
    const toCam = camPos.clone().sub(eye).setY(0).normalize();
    const toKey = pos.clone().sub(eye).setY(0).normalize();
    const ang = THREE.MathUtils.radToDeg(Math.atan2(toCam.clone().cross(toKey).y, toCam.dot(toKey)));
    const elev = THREE.MathUtils.radToDeg(Math.atan2(pos.y - eye.y, Math.hypot(pos.x - eye.x, pos.z - eye.z)));
    keySide = `主光位於鏡頭${ang > 0 ? '右' : '左'}側 ${Math.abs(Math.round(ang))}°、仰角 ${Math.round(elev)}°`;
    sorted[0].azimuth = ang; sorted[0].elev = elev;
  }
  return {
    rows, ambient, total, N, diff, key, fill,
    ratio: fill > 0 ? (key + fill) / fill : Infinity,
    keySide,
    settings: `ISO ${cp.iso}・${shutterLabel(cp.shutter)}${cp.nd ? `・ND ${cp.nd} 檔` : ''}`,
    label: fStopLabel(N)
  };
}

/** 每顆燈相對主體的位置描述（AI 提示詞/燈位圖用） */
export function lightGeometry(light) {
  const subj = app.subject, cam = app.activeCamera;
  if (!subj || !cam) return null;
  const eye = subj.getEyePosition();
  const camPos = cam.cam.getWorldPosition(new THREE.Vector3());
  const { pos } = light.getEmitter ? light.getEmitter() : { pos: light.root.getWorldPosition(new THREE.Vector3()) };
  const toCam = camPos.clone().sub(eye).setY(0).normalize();
  const toL = pos.clone().sub(eye).setY(0);
  const dist = pos.distanceTo(eye);
  toL.normalize();
  const az = THREE.MathUtils.radToDeg(Math.atan2(toCam.clone().cross(toL).y, toCam.dot(toL)));
  const elev = THREE.MathUtils.radToDeg(Math.atan2(pos.y - eye.y, Math.hypot(pos.x - eye.x, pos.z - eye.z)));
  return { az, elev, dist };
}
