import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import './style.css';
import { app } from './core/app.js';
import { Room } from './objects/room.js';
import { LightEntity } from './objects/light.js';
import { CameraEntity } from './objects/camera.js';
import { PersonEntity } from './objects/person.js';
import { PropEntity } from './objects/props.js';
import { Preview } from './preview.js';
import { estimateAmbient, makeOcclusionTest } from './meter.js';
import { exposureScale } from './utils/photo.js';
import { idbGet, idbSet } from './utils/files.js';
import { initUI, refreshInspector, refreshOutliner, refreshMeter, toast } from './ui.js';
import { PRESETS } from './presets.js';

const FACTORY = { light: LightEntity, camera: CameraEntity, person: PersonEntity, prop: PropEntity };

// ---------- 渲染器 ----------
const viewport = document.getElementById('viewport');
const canvas = document.getElementById('main-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.NeutralToneMapping;
app.renderer = renderer;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x15171b);
app.scene = scene;

const ambient = new THREE.HemisphereLight(0xffffff, 0xffffff, 10);
ambient.userData.fakeGI = true;
scene.add(ambient);
app.ambientLight = ambient;
// 編輯器工作燈：只在 3D 編輯視窗出現，讓暗場景也看得到擺設（預覽與渲染不受影響）
const workLight = new THREE.HemisphereLight(0xdde6ff, 0x554433, 1);
workLight.userData.helper = true;
scene.add(workLight);
app.settings.workLight ??= true;

const persp = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
persp.position.set(5.5, 4.2, 6.5);
const ortho = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
ortho.position.set(0, 30, 0); ortho.up.set(0, 0, -1); ortho.lookAt(0, 0, 0);
app.orbitCamera = persp;
app.viewMode = 'persp'; // persp | top | camera

const controls = new OrbitControls(persp, canvas);
controls.target.set(0, 1, 0);
controls.enableDamping = true; controls.dampingFactor = 0.12;
controls.maxPolarAngle = Math.PI * 0.95;
app.controls = controls;

const orthoControls = new OrbitControls(ortho, canvas);
orthoControls.enableRotate = false; orthoControls.enabled = false;
orthoControls.screenSpacePanning = true;
app.orthoControls = orthoControls;

const tc = new TransformControls(persp, canvas);
tc.setSize(0.85);
const tcHelper = tc.getHelper();
tcHelper.userData.helper = true;
scene.add(tcHelper);
app.transform = tc;
tc.addEventListener('dragging-changed', e => { controls.enabled = !e.value && app.viewMode === 'persp'; orthoControls.enabled = !e.value && app.viewMode === 'top'; if (!e.value) commit(); });
tc.addEventListener('objectChange', () => {
  const ent = app.selected; if (!ent) return;
  if (ent.type === 'person' || (ent.type === 'prop' && !ent.gizmo.translate.y)) ent.root.position.y = Math.max(0, ent.root.position.y);
  if (ent.type === 'light' || ent.type === 'camera') ent.root.position.y = Math.max(0.02, ent.root.position.y);
  app.markDirty();
  app.emit('transform');
});

const room = new Room(scene);
app.room = room;

const preview = new Preview(document.getElementById('preview-canvas'));
app.preview = preview;

// ---------- 實體管理 ----------
export function addEntity(type, data = {}, { select = true, silent = false } = {}) {
  const E = FACTORY[type];
  const ent = new E(data);
  app.entities.push(ent);
  scene.add(ent.root);
  if (type === 'camera' && !app.activeCameraId) app.activeCameraId = ent.id;
  if (select) selectEntity(ent);
  if (!silent) { commit(); refreshOutliner(); }
  app.dirtyMeter = true; app.markDirty();
  return ent;
}

export function removeEntity(ent) {
  if (!ent) return;
  if (app.selected === ent) selectEntity(null);
  scene.remove(ent.root);
  ent.dispose();
  app.entities = app.entities.filter(e => e !== ent);
  if (app.activeCameraId === ent.id) app.activeCameraId = app.entities.find(e => e.type === 'camera')?.id || null;
  commit(); refreshOutliner(); app.dirtyMeter = true; app.markDirty();
}

export function duplicateEntity(ent) {
  if (!ent) return;
  const d = ent.serialize(); delete d.id;
  d.name = ent.name + ' 複本';
  d.transform.p[0] += 0.4; d.transform.p[2] += 0.4;
  return addEntity(ent.type, d);
}

export function selectEntity(ent) {
  app.selected = ent;
  if (ent) {
    tc.attach(ent.root);
    applyGizmoMode();
  } else tc.detach();
  refreshInspector(); refreshOutliner();
  app.dirtyMeter = true;
}

app.gizmoMode = 'translate';
export function applyGizmoMode(mode) {
  if (mode) app.gizmoMode = mode;
  tc.setMode(app.gizmoMode);
  const ent = app.selected;
  if (!ent) return;
  const g = ent.gizmo[app.gizmoMode === 'rotate' ? 'rotate' : 'translate'];
  tc.showX = g.x; tc.showY = app.viewMode === 'top' && app.gizmoMode === 'translate' ? false : g.y; tc.showZ = g.z;
  tc.setSpace(app.gizmoMode === 'rotate' ? 'local' : 'world');
  tc.translationSnap = app.settings.snap ? 0.1 : null;
  tc.rotationSnap = app.settings.snap ? THREE.MathUtils.degToRad(15) : null;
  document.querySelectorAll('[data-gizmo]').forEach(b => b.classList.toggle('active', b.dataset.gizmo === app.gizmoMode));
}

/** 參數變更（由 UI 呼叫） */
export function setParam(ent, key, value, { rebuild = true } = {}) {
  app.markDirty();
  if (key === 'name') { ent.name = value; ent.root.name = value; refreshOutliner(); return; }
  if (key === '__height') { ent.root.position.y = value; ent.update?.(); app.dirtyMeter = true; return; }
  if (key === '__yaw') { ent.root.rotation.y = THREE.MathUtils.degToRad(value); app.dirtyMeter = true; return; }
  if (ent.type === 'light' && ['tilt'].includes(key)) { ent.params.tilt = value; ent.head.rotation.x = THREE.MathUtils.degToRad(value); app.dirtyMeter = true; return; }
  if (ent.type === 'camera' && ['tilt', 'roll'].includes(key)) { ent.params[key] = value; ent.head.rotation.set(THREE.MathUtils.degToRad(ent.params.tilt), 0, THREE.MathUtils.degToRad(ent.params.roll)); return; }
  if (ent.type === 'light' && ['dimmer', 'cct', 'tint', 'hue', 'sat', 'flashStop', 'sunLux', 'on', 'castShadow', 'zoom'].includes(key)) {
    ent.params[key] = value; ent.updateLight(); if (key === 'zoom' || key === 'on') ent.build(); app.dirtyMeter = true; return;
  }
  if (ent.type === 'camera' && ['shutter', 'wb'].includes(key)) {
    ent.params[key] = value; if (ent === app.activeCamera) refreshAllLights(); app.dirtyMeter = true; return;
  }
  if (ent.type === 'camera' && ['aperture', 'iso', 'nd', 'focusDist', 'focusMode'].includes(key)) { ent.params[key] = value; app.dirtyMeter = true; return; }
  if (ent.type === 'prop' && ['lampOn', 'lampLux', 'lampCct', 'outdoorLux', 'cct'].includes(key) && ent.params.kind !== 'box') { ent.params[key] = value; ent.updateOwnLight(); app.dirtyMeter = true; return; }
  if (rebuild) ent.set(key, value, app);
  else ent.params[key] = value;
  app.dirtyMeter = true;
}

export function refreshAllLights() {
  app.entities.forEach(e => { if (e.type === 'light') e.updateLight(); if (e.type === 'prop') e.updateOwnLight(); });
}

// ---------- 專案序列化 / 復原 ----------
export function serializeProject() {
  return {
    app: 'set-planner', version: 1,
    room: room.serialize(),
    entities: app.entities.map(e => e.serialize()),
    activeCameraId: app.activeCameraId,
    settings: { ...app.settings },
    view: { pos: persp.position.toArray(), target: controls.target.toArray() }
  };
}

export function loadProject(data, { keepView = false } = {}) {
  selectEntity(null);
  for (const e of app.entities) { scene.remove(e.root); e.dispose(); }
  app.entities = [];
  room.setParams({ ...JSON.parse(JSON.stringify(roomDefaults)), ...(data.room || {}) });
  app.activeCameraId = data.activeCameraId || null;
  if (data.settings) Object.assign(app.settings, data.settings);
  // 相機先建，讓燈光拿到正確快門/白平衡
  const ordered = [...(data.entities || [])].sort((a, b) => (a.type === 'camera' ? -1 : 0) - (b.type === 'camera' ? -1 : 0));
  for (const d of ordered) {
    if (!FACTORY[d.type]) continue;
    addEntity(d.type, d, { select: false, silent: true });
  }
  if (!app.getEntity(app.activeCameraId)) app.activeCameraId = app.entities.find(e => e.type === 'camera')?.id || null;
  refreshAllLights();
  if (data.view && !keepView) { persp.position.fromArray(data.view.pos); controls.target.fromArray(data.view.target); }
  refreshOutliner(); refreshInspector(); app.markDirty();
  app.emit('project-loaded');
}
const roomDefaults = room.serialize();

const history = { stack: [], index: -1, lock: false };
let saveTimer = null;
export function commit() {
  app.markDirty();
  if (history.lock) return;
  const snap = JSON.stringify(serializeProject());
  if (history.stack[history.index] === snap) return;
  history.stack = history.stack.slice(0, history.index + 1);
  history.stack.push(snap);
  if (history.stack.length > 40) history.stack.shift();
  history.index = history.stack.length - 1;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => idbSet('autosave', snap).catch(err => console.warn('autosave', err)), 600);
  app.emit('history');
}
export function undo() {
  if (history.index <= 0) return toast('沒有可復原的步驟');
  history.index--; restoreHistory();
}
export function redo() {
  if (history.index >= history.stack.length - 1) return toast('沒有可重做的步驟');
  history.index++; restoreHistory();
}
function restoreHistory() {
  history.lock = true;
  const selId = app.selected?.id;
  loadProject(JSON.parse(history.stack[history.index]), { keepView: true });
  history.lock = false;
  const s = app.getEntity(selId); if (s) selectEntity(s);
  idbSet('autosave', history.stack[history.index]).catch(() => {});
}

// ---------- 視圖 ----------
export function setViewMode(mode) {
  app.viewMode = mode;
  controls.enabled = mode === 'persp';
  orthoControls.enabled = mode === 'top';
  const cam = mode === 'top' ? ortho : persp;
  tc.camera = cam;
  tc.enabled = mode !== 'camera';
  tcHelper.visible = mode !== 'camera';
  applyGizmoMode();
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === mode));
  resize();
}

export function focusSelected() {
  const ent = app.selected; if (!ent) return;
  const box = new THREE.Box3().setFromObject(ent.root);
  const c = box.getCenter(new THREE.Vector3());
  const size = Math.max(1, box.getSize(new THREE.Vector3()).length());
  const dir = persp.position.clone().sub(controls.target).normalize();
  controls.target.copy(c); persp.position.copy(c).add(dir.multiplyScalar(size * 1.8));
}

export function cameraFromView(camEnt) {
  camEnt.root.position.copy(persp.position);
  const dir = controls.target.clone().sub(persp.position).normalize();
  camEnt.root.rotation.set(0, Math.atan2(dir.x, dir.z), 0);
  camEnt.params.tilt = +THREE.MathUtils.radToDeg(Math.asin(-dir.y)).toFixed(1);
  camEnt.params.roll = 0;
  camEnt.build();
  commit();
}

// ---------- 渲染狀態切換（隱藏輔助物件） ----------
export function hideHelpers({ forPathTrace = false } = {}) {
  const hidden = [];
  scene.traverse(o => {
    if (o.userData.helper && o.visible) { hidden.push([o, 'visible', true]); o.visible = false; }
    if (forPathTrace && o.isLight && o.userData.fakeGI && o.visible) { hidden.push([o, 'visible', true]); o.visible = false; }
    if (forPathTrace && o.material?.userData?.glow !== undefined) { hidden.push([o.material, 'emissiveIntensity', o.material.emissiveIntensity]); o.material.emissiveIntensity = 0; }
  });
  if (tcHelper.visible) { hidden.push([tcHelper, 'visible', true]); tcHelper.visible = false; }
  for (const w of Object.values(room.walls)) if (!w.visible) { hidden.push([w, 'visible', false]); w.visible = true; }
  return hidden;
}
export function restoreHelpers(hidden) {
  if (!hidden) return;
  for (let i = hidden.length - 1; i >= 0; i--) { const [o, k, v] = hidden[i]; o[k] = v; }
}

// ---------- 迴圈 ----------
function resize() {
  const w = viewport.clientWidth, h = viewport.clientHeight;
  renderer.setSize(w, h, false);
  persp.aspect = w / h; persp.updateProjectionMatrix();
  const span = Math.max(room.params.width, room.params.depth) * 0.65;
  ortho.left = -span * w / h; ortho.right = span * w / h; ortho.top = span; ortho.bottom = -span; ortho.updateProjectionMatrix();
  app.emit('resize');
}
new ResizeObserver(resize).observe(viewport);

let lastMeter = 0, lastBounce = 0;
const clock = new THREE.Clock();
function updateBounces() {
  const lights = app.entities.filter(e => e.type === 'light' && e.params.on);
  // 窗光 / 實用燈也能打到反光板（V-Flat 補窗光是最常見的用法）
  for (const pr of app.entities) {
    const L = pr.type === 'prop' && !pr.bounce && pr.ownLight;
    if (!L || !L.visible || L.intensity <= 0) continue;
    const src = {
      light: L, root: pr.root, fixture: {},
      getEmitter() { const pos = L.getWorldPosition(new THREE.Vector3()); const dir = L.isSpotLight ? L.target.getWorldPosition(new THREE.Vector3()).sub(pos).normalize() : new THREE.Vector3(0, -1, 0); return { pos, dir }; },
      illuminanceAt(point, normal) {
        const { pos, dir } = this.getEmitter();
        const v = point.clone().sub(pos); const d = Math.max(0.05, v.length()); v.normalize();
        let att = 1;
        if (L.isSpotLight) att = THREE.MathUtils.smoothstep(v.dot(dir), Math.cos(L.angle), Math.cos(L.angle * (1 - L.penumbra)));
        const ndl = normal ? Math.max(0, -v.dot(normal)) : 1;
        return L.intensity / (d * d) * att * ndl;
      },
    };
    lights.push(src);
  }
  const occ = makeOcclusionTest([]);
  for (const e of app.entities) if (e.type === 'prop' && e.bounce) e.updateBounce(lights, occ);
}

/** 陰影預算：WebGL 每個材質最多 16 個貼圖單元，陰影太多會讓著色器失敗。
 *  依照對主體的影響力排序，只讓最重要的燈產生陰影。 */
const _v = new THREE.Vector3();
function applyShadowBudget() {
  const max = Math.max(4, renderer.capabilities.maxTextures - 6);
  const subj = app.subject;
  const target = subj ? subj.getEyePosition() : controls.target;
  const list = [];
  scene.traverse(o => {
    if (!o.isLight || o.userData.wantShadow === undefined) return;
    let vis = o.visible; let p = o.parent; while (p && vis) { vis = p.visible; p = p.parent; }
    if (!o.userData.wantShadow || !vis || o.intensity <= 0) { o.castShadow = false; o.userData.budgetOff = false; return; }
    const d2 = o.isDirectionalLight ? 1 : Math.max(0.05, o.getWorldPosition(_v).distanceToSquared(target));
    list.push([o, o.intensity / d2]);
  });
  list.sort((a, b) => b[1] - a[1]);
  list.forEach(([o], i) => { const on = i < max; if (o.castShadow !== on) { o.castShadow = on; app.markDirty(); } o.userData.budgetOff = !on; });
  app.shadowBudget = { used: Math.min(max, list.length), wanted: list.length, max };
}

function editorExposure() {
  const cam = app.activeCamera;
  if (app.settings.editorExposure === 'camera' && cam) return exposureScale(cam.params.aperture, cam.params.shutter, cam.params.iso, cam.params.nd);
  // 自動：以 400 lux 為正確曝光
  return Math.PI / 400;
}

function loop() {
  requestAnimationFrame(loop);
  if (app.paused) return;
  clock.getDelta();
  if (app.viewMode === 'persp') controls.update();
  if (app.viewMode === 'top') orthoControls.update();
  for (const e of app.entities) e.update?.();

  const now = performance.now();
  if (app.bounceDirty && now - lastBounce > 100) { app.bounceDirty = false; updateBounces(); lastBounce = now; app.shadowDirty = Math.max(app.shadowDirty, 1); }
  const amb = estimateAmbient();
  ambient.intensity = amb;
  ambient.color.set(room.params.cyc ? room.params.cycColor : room.params.wallColor).lerp(new THREE.Color(1, 1, 1), 0.6);
  ambient.groundColor.copy(ambient.color);
  if (now - lastMeter > 250 && (app.dirtyMeter || now - lastMeter > 5000)) { refreshMeter(); app.dirtyMeter = false; lastMeter = now; }

  applyShadowBudget();
  const updShadows = app.shadowDirty > 0;
  if (updShadows) app.shadowDirty--;
  renderer.shadowMap.needsUpdate = updShadows;
  preview.renderer.shadowMap.needsUpdate = updShadows;
  // 主視窗
  const tm = { neutral: THREE.NeutralToneMapping, agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping, linear: THREE.LinearToneMapping }[app.settings.toneMapping] ?? THREE.NeutralToneMapping;
  renderer.toneMapping = tm;
  const ex = editorExposure();
  renderer.toneMappingExposure = ex;
  workLight.visible = app.settings.workLight && app.viewMode !== 'camera';
  workLight.intensity = 0.12 * Math.PI / ex;
  room.grid.visible = app.settings.showGrid;
  const w = viewport.clientWidth, h = viewport.clientHeight;
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, w, h);
  if (app.viewMode === 'camera' && app.activeCamera) {
    renderer.setClearColor(0x000000); renderer.clear();
    const ce = app.activeCamera; const a = ce.aspectValue;
    let vw = w, vh = w / a; if (vh > h) { vh = h; vw = h * a; }
    const x = (w - vw) / 2, y = (h - vh) / 2;
    renderer.setViewport(x, y, vw, vh); renderer.setScissor(x, y, vw, vh); renderer.setScissorTest(true);
    const hs = hideHelpers();
    renderer.render(scene, ce.cam);
    restoreHelpers(hs);
    renderer.setScissorTest(false);
  } else {
    const cam = app.viewMode === 'top' ? ortho : persp;
    if (app.viewMode === 'top') room.walls.ceiling && (room.walls.ceiling.visible = false);
    room.autoHide(app.viewMode === 'top' ? new THREE.Vector3(0, 100, 0) : persp.position, app.settings.autoHideWalls || app.viewMode === 'top');
    renderer.render(scene, cam);
  }

  // 相機預覽
  if (app.previewVisible !== false && app.activeCamera) {
    let hs = null;
    preview.render(scene, app.activeCamera, () => { hs = hideHelpers(); }, () => restoreHelpers(hs));
  }
}

// ---------- 鍵盤 / 選取 ----------
const ray = new THREE.Raycaster();
const down = new THREE.Vector2();
canvas.addEventListener('pointerdown', e => { down.set(e.clientX, e.clientY); });
canvas.addEventListener('pointerup', e => {
  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
  if (tc.dragging || tc.axis) return;
  if (app.viewMode === 'camera') return;
  const r = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, app.viewMode === 'top' ? ortho : persp);
  const roots = app.entities.map(en => en.root);
  const hits = ray.intersectObjects(roots, true).filter(h => h.object.visible && !h.object.userData.helper && h.object.isMesh);
  for (const h of hits) {
    let o = h.object;
    while (o && !o.userData.entity) o = o.parent;
    if (o) { selectEntity(o.userData.entity); return; }
  }
  selectEntity(null);
});

window.addEventListener('keydown', e => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateEntity(app.selected); return; }
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); app.emit('save'); return; }
  switch (e.key) {
    case 'w': case 'W': applyGizmoMode('translate'); break;
    case 'e': case 'E': case 'r': case 'R': applyGizmoMode('rotate'); break;
    case 'f': case 'F': focusSelected(); break;
    case 'Delete': case 'Backspace': if (app.selected) removeEntity(app.selected); break;
    case 'Escape': selectEntity(null); break;
    case '1': setViewMode('persp'); break;
    case '2': setViewMode('top'); break;
    case '3': setViewMode('camera'); break;
  }
});

// ---------- 啟動 ----------
async function boot() {
  initUI({ addEntity, removeEntity, duplicateEntity, selectEntity, setParam, applyGizmoMode, setViewMode, undo, redo, commit, serializeProject, loadProject, cameraFromView, focusSelected, refreshAllLights, hideHelpers, restoreHelpers, ortho, persp, controls });
  let loaded = false;
  try {
    const saved = await idbGet('autosave');
    if (saved) { loadProject(JSON.parse(saved)); loaded = true; toast('已載入上次自動儲存的場景'); }
  } catch (err) { console.warn(err); }
  if (!loaded) loadProject(PRESETS[0].build());
  history.stack = []; history.index = -1; commit();
  resize();
  loop();
}
boot();

// debug
window.__app = app;
