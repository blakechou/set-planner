import * as THREE from 'three';
import { app } from './core/app.js';
import { FIXTURES, CAMERA_BODIES, PROP_TYPES, MODIFIERS, STANDS, DIFFUSION, modifiersFor, shutterLabel } from './data/gear.js';
import { FLOOR_TYPES, WALL_NAMES } from './objects/room.js';
import { POSES } from './objects/person.js';
import { meterReading } from './meter.js';
import { readImage, readFileAsDataURL, readText, download, pickFile } from './utils/files.js';
import { kelvinCss, fStopLabel, round, EV100 } from './utils/photo.js';
import { PRESETS } from './presets.js';
import { icon, hydrateIcons } from './icons.js';
import { initGuide, openStart, loadPreset, renderGuide, syncGuide, plain } from './guide.js';
import { openPathTrace } from './render/pathtrace.js';
import { openAIRender, estimateRoomFromPhotos, getSettings, openSettings } from './render/ai.js';
import { openDiagram, openGearList, exportGLB } from './export.js';

let A = null; // actions from main
const $ = (s, el = document) => el.querySelector(s);
const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
};
export { h };

// 滑桿左側填色：用 CSS 變數 --p 表示目前位置
const fillRange = r => { const min = +r.min || 0, max = r.max === '' ? 100 : +r.max; r.style.setProperty('--p', ((+r.value - min) / ((max - min) || 1) * 100) + '%'); };
export function syncRanges(root = document) { root.querySelectorAll('input[type=range]').forEach(fillRange); }
document.addEventListener('input', e => { if (e.target?.type === 'range') fillRange(e.target); }, true);
let rangeRaf = 0;
new MutationObserver(() => { if (!rangeRaf) rangeRaf = requestAnimationFrame(() => { rangeRaf = 0; syncRanges(); }); }).observe(document.documentElement, { childList: true, subtree: true });

export function toast(msg, ms = 2400, action) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  t.classList.toggle('act', !!action);
  if (action) t.append(h('button', { onclick: () => { t.classList.remove('show', 'act'); action.fn(); } }, action.label));
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show', 'act'), ms);
}

export function modal(title, body, { foot, small, onClose } = {}) {
  const root = $('#modal-root');
  const close = () => { bg.remove(); onClose?.(); };
  const bg = h('div', { class: 'modal-bg', onmousedown: e => { if (e.target === bg) close(); } },
    h('div', { class: 'modal' + (small ? ' small' : '') },
      h('header', {}, h('h2', {}, title), h('button', { onclick: close, 'aria-label': '關閉' }, icon('x', 18))),
      h('div', { class: 'body' }, body),
      foot ? h('div', { class: 'foot' }, foot) : null));
  bg._close = close;
  root.append(bg);
  return { close, el: bg };
}

// ---------- 初始化 ----------
export function initUI(actions) {
  A = actions;
  hydrateIcons();
  initGuide({ ...actions, openDiagram: () => openDiagram(A), openFile: () => doAction('open') });
  // 操作提示：第一次操作畫面後縮成小圖示（滑過去再展開）
  document.getElementById('main-canvas')?.addEventListener('pointerdown', () => setTimeout(() => document.querySelectorAll('.vp-hint').forEach(el => el.classList.add('mini')), 1500), { once: true });
  // 範本
  const pm = $('#preset-menu');
  [...PRESETS].sort((a, b) => (b.id === 'empty') - (a.id === 'empty')).forEach(p => pm.append(h('button', { onclick: () => loadPreset(p) }, p.name, h('small', {}, p.desc))));

  document.querySelectorAll('[data-action]').forEach(b => b.addEventListener('click', () => doAction(b.dataset.action)));
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => A.setViewMode(b.dataset.view)));
  document.querySelectorAll('[data-gizmo]').forEach(b => b.addEventListener('click', () => A.applyGizmoMode(b.dataset.gizmo)));
  document.querySelectorAll('[data-toggle]').forEach(b => {
    const k = b.dataset.toggle;
    b.classList.toggle('active', !!app.settings[k]);
    b.addEventListener('click', () => {
      app.settings[k] = !app.settings[k]; b.classList.toggle('active', app.settings[k]);
      if (k === 'showBeams') app.entities.forEach(e => e.type === 'light' && e.updateLight());
      if (k === 'snap') A.applyGizmoMode();
    });
  });
  app.on('project-loaded', () => document.querySelectorAll('[data-toggle]').forEach(b => b.classList.toggle('active', !!app.settings[b.dataset.toggle])));

  const vo = document.querySelector('.view-opts');
  const setOpts = on => { vo.classList.toggle('open', on); $('#view-opts-btn').setAttribute('aria-expanded', on); };
  $('#view-opts-btn').addEventListener('click', () => setOpts(!vo.classList.contains('open')));
  document.addEventListener('pointerdown', e => { if (!vo.contains(e.target)) setOpts(false); }, true);

  // 左側分頁
  document.querySelectorAll('#lib-tabs button').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('#lib-tabs button').forEach(x => x.classList.toggle('active', x === b));
    renderLibrary(b.dataset.tab);
  }));
  renderLibrary('room');
  app.on('project-loaded', () => { if (currentTab === 'room') renderLibrary('room'); });

  initPreviewUI();
  app.on('save', () => doAction('save'));
  app.on('transform', () => { clearTimeout(insTimer); insTimer = setTimeout(refreshInspectorValues, 60); });
}
let insTimer;

async function doAction(a) {
  switch (a) {
    case 'new':
      openStart();
      break;
    case 'open': {
      const f = await pickFile('.json,application/json'); if (!f) return;
      try { A.loadProject(JSON.parse(await readText(f))); A.commit(); toast('已開啟 ' + f.name); } catch (e) { alert('檔案格式錯誤：' + e.message); }
      break;
    }
    case 'save': {
      const blob = new Blob([JSON.stringify(A.serializeProject())], { type: 'application/json' });
      download(blob, `場佈-${new Date().toISOString().slice(0, 10)}.json`); toast('專案已下載');
      break;
    }
    case 'export-glb': exportGLB(A); break;
    case 'undo': A.undo(); break;
    case 'redo': A.redo(); break;
    case 'diagram': openDiagram(A); break;
    case 'gearlist': openGearList(); break;
    case 'pathtrace': openPathTrace(A); break;
    case 'ai-render': openAIRender(A); break;
    case 'settings': openSettings(); break;
    case 'help': openHelp(); break;
  }
}

// ---------- 物件庫 ----------
let currentTab = 'room';
function renderLibrary(tab) {
  currentTab = tab;
  const body = $('#lib-body'); body.innerHTML = '';
  if (tab === 'room') return renderRoomPanel(body);
  if (tab === 'props' || tab === 'lights') body.append(librarySearch(body, tab));
  if (tab === 'props') {
    const groups = {};
    Object.entries(PROP_TYPES).forEach(([k, v]) => (groups[v.group] ||= []).push([k, v]));
    for (const [g, items] of Object.entries(groups)) {
      body.append(h('div', { class: 'lib-group' }, h('h4', {}, g), h('div', { class: 'lib-grid' },
        items.map(([k, v]) => h('button', { class: 'lib-item', onclick: () => addProp(k) }, h('span', { class: 'ico' }, v.icon), h('span', {}, v.name, v.inRental ? h('span', { class: 'sub star' }, '★ 租借清單') : null))))));
    }
    body.append(h('p', { class: 'note' }, '★ 為 SAT 器材租借系統內有的器材。點一下即放到場景中央，再用箭頭拖曳到位置。'));
  }
  if (tab === 'lights') {
    const rent = Object.entries(FIXTURES).filter(([, v]) => v.inRental);
    const gen = Object.entries(FIXTURES).filter(([, v]) => !v.inRental);
    const item = ([k, v]) => h('button', { class: 'lib-item wide', onclick: () => addLight(k) }, h('span', { class: 'ico' }, icon(v.flash ? 'zap' : v.sun ? 'sun' : v.kind === 'bulb' ? 'lightbulb' : v.kind === 'panel' ? 'square' : v.kind === 'tube' ? 'minus' : 'flashlight', 17)),
      h('span', {}, v.name, h('span', { class: 'sub' }, v.flash ? `閃燈 GN${v.gn}` : v.sun ? '平行光' : `${v.kind === 'tube' ? v.tubeLen * 100 + 'cm・' : ''}${v.watts}W・${v.cct[0] === v.cct[1] ? v.cct[0] + 'K' : v.cct[0] + '–' + v.cct[1] + 'K'}${v.rgb ? '・RGB' : ''}・1m ${v.lux1m.toLocaleString()} lux`)));
    const combos = [
      ['flashlight', 'Spotlight 投影燈', '600D＋Aputure Spotlight，硬邊光斑／Gobo', 'aputure-600d', { modifier: 'spotlight', beam: 26 }],
      ['aperture', '大 Lightdome 主光', '300c＋大 Lightdome，可選柔光布／蜂巢', 'aputure-300c', { modifier: 'dome-l' }],
      ['crosshair', '菲涅耳聚光', '120d＋CF4 菲涅耳，可調聚散', 'aputure-120d2', { modifier: 'fresnel', beam: 30 }],
      ['minus', '燈棒（PT4c 120cm）', '全彩燈棒，輪廓光／入鏡造型', 'amaran-pt4c', {}]
    ];
    body.append(h('div', { class: 'lib-group' }, h('h4', {}, '常用組合'), h('div', { class: 'lib-grid' },
      combos.map(([ico, n, sub, fx, pr]) => h('button', { class: 'lib-item wide', onclick: () => addLight(fx, pr) }, h('span', { class: 'ico' }, icon(ico, 17)), h('span', {}, n, h('span', { class: 'sub' }, sub)))))));
    body.append(h('div', { class: 'lib-group' }, h('h4', {}, '★ SAT 租借清單燈具'), h('div', { class: 'lib-grid' }, rent.map(item))));
    body.append(h('div', { class: 'lib-group' }, h('h4', {}, '通用燈具'), h('div', { class: 'lib-grid' }, gen.map(item))));
    body.append(h('div', { class: 'lib-group' }, h('h4', {}, '控光配件（在燈光屬性中切換）'),
      h('p', { class: 'note' }, Object.values(MODIFIERS).filter(m => m.inRental).map(m => '★ ' + m.name).join('、') + '。另有柔光傘、長條罩等通用配件。反光板、旗板、黑布請到「道具」分頁。')));
    body.append(h('p', { class: 'note' }, '光度為依原廠規格的約略值（1m 照度），模擬遵守平方反比、光束角與柔光罩光損，可直接用測光表讀光圈。'));
  }
  if (tab === 'cameras') {
    body.append(h('div', { class: 'lib-group' }, h('h4', {}, '機身'), h('div', { class: 'lib-grid' },
      Object.entries(CAMERA_BODIES).map(([k, v]) => h('button', { class: 'lib-item wide', onclick: () => addCamera(k) }, h('span', { class: 'ico cam' }, icon('camera', 17)), h('span', {}, (v.inRental ? '★ ' : '') + v.name, h('span', { class: 'sub' }, `感光元件 ${v.sensor[0]}×${v.sensor[1]}mm・裁切 ${v.crop}x`)))))));
    body.append(h('p', { class: 'note' }, '新增的相機會放在目前 3D 視角的位置。可放多台相機（A 機 / B 機），在預覽視窗切換。鏡頭與參數在右側屬性面板調整。'));
  }
  if (tab === 'people') {
    const presets = [
      ['女性・站姿', { gender: 'female', pose: 'stand', hair: 'long' }],
      ['男性・站姿', { gender: 'male', pose: 'stand', hair: 'short', top: 'tshirt', topColor: '#3a4a5a', height: 1.76 }],
      ['女性・坐姿', { gender: 'female', pose: 'sitChair', hair: 'bun', top: 'dress', topColor: '#7a2f3a' }],
      ['男性・西裝坐姿', { gender: 'male', pose: 'sitCross', hair: 'short', top: 'suit', topColor: '#22262e', height: 1.78 }],
      ['兒童', { gender: 'female', pose: 'stand', height: 1.15, hair: 'ponytail', top: 'tshirt', topColor: '#f2c94c', bottom: 'shorts' }]
    ];
    body.append(h('div', { class: 'lib-group' }, h('h4', {}, '內建人物'), h('div', { class: 'lib-grid' },
      presets.map(([n, p]) => h('button', { class: 'lib-item', onclick: () => addPerson(p, n) }, h('span', { class: 'ico ppl' }, icon('user', 17)), h('span', {}, n))))));
    body.append(h('div', { class: 'lib-group' }, h('h4', {}, '從照片建立'), h('div', { class: 'lib-grid' },
      h('button', { class: 'lib-item wide', onclick: personFromPhoto }, h('span', { class: 'ico ppl' }, icon('upload', 17)), h('span', {}, '上傳人物照片', h('span', { class: 'sub' }, '正面臉部 → 貼到模型臉上；全身去背 PNG → 人形立牌'))))));
    body.append(h('p', { class: 'note' }, '姿勢：' + Object.values(POSES).join('、') + '。可在屬性面板調整身體轉向、臉部左右/上下、歪頭、手臂，並換衣服顏色與款式。'));
  }
}

/** 依名稱、瓦數等文字即時篩選 */
function librarySearch(body, tab) {
  const none = h('p', { class: 'note hidden' }, '找不到符合的項目，換個關鍵字試試。');
  const run = q => {
    q = q.trim().toLowerCase(); let n = 0;
    body.querySelectorAll('.lib-item').forEach(b => { const ok = b.textContent.toLowerCase().includes(q); b.classList.toggle('hidden', !ok); n += ok; });
    body.querySelectorAll('.lib-group').forEach(g => g.classList.toggle('hidden', !!q && !g.querySelector('.lib-item:not(.hidden)')));
    none.classList.toggle('hidden', n > 0);
  };
  return h('div', { class: 'lib-search' }, icon('search', 14), h('input', { type: 'search', placeholder: tab === 'lights' ? '搜尋燈具，例如 300c、燈棒' : '搜尋道具，例如 椅、反光板', oninput: e => run(e.target.value) }), none);
}

function subjectFloorPos() {
  const s = app.subject; return s ? s.root.position.clone() : new THREE.Vector3(0, 0, 0);
}

function defaultModifier(fx) {
  return fx.flash && !fx.studio ? 'flash-head' : fx.mount === 'none' ? 'none' : fx.watts >= 300 || fx.studio ? 'dome-l' : 'reflector';
}

/** 點選燈具 → 先跳出視窗選控光配件、燈架、延伸桿 */
function addLight(fixtureId, preset = {}) {
  const fx = FIXTURES[fixtureId];
  if (fx.sun) return placeLight(fixtureId, { modifier: 'none' });
  const st = {
    modifier: preset.modifier || defaultModifier(fx), beam: preset.beam, diffusion: 'double', grid: false,
    stand: fx.kind === 'bulb' || fx.kind === 'panel' || (fx.flash && !fx.studio) ? 'none' : fx.watts >= 300 ? 'cstand' : 'light',
    boom: false, boomLen: 1.0, tubeOrient: 'v'
  };
  const body = h('div', { class: 'add-light' });
  const opt = (group, value, label, sub, star) => h('button', { class: 'choice' + (st[group] === value ? ' on' : ''), onclick: () => { st[group] = value; if (group === 'boom' && value && st.stand !== 'cstand') st.stand = 'cstand'; render(); } }, h('b', {}, (star ? '★ ' : '') + label), sub ? h('small', {}, sub) : null);
  const render = () => {
    body.innerHTML = '';
    const mods = modifiersFor(fixtureId);
    if (mods.length > 1) {
      body.append(h('h4', {}, '控光配件'), h('div', { class: 'choices' }, mods.map(k => opt('modifier', k, MODIFIERS[k].name, MODIFIERS[k].note || '', MODIFIERS[k].inRental))));
    }
    const mod = MODIFIERS[st.modifier];
    if (mod?.shape === 'dome') {
      body.append(h('h4', {}, 'Lightdome 配件'),
        h('div', { class: 'choices' }, Object.entries(DIFFUSION).map(([k, v]) => opt('diffusion', k, v.name))),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.grid, onchange: e => { st.grid = e.target.checked; } }), ' 加蜂巢網格（40°，光比較集中、不灑到背景）'));
    }
    if (mod?.beamOptions) body.append(h('h4', {}, '投影鏡角度'), h('div', { class: 'choices' }, mod.beamOptions.map(b => h('button', { class: 'choice' + (+st.beam === b ? ' on' : ''), onclick: () => { st.beam = b; render(); } }, h('b', {}, b + '°')))));
    if (fx.kind === 'tube') body.append(h('h4', {}, '燈棒方向'), h('div', { class: 'choices' }, opt('tubeOrient', 'v', '直立'), opt('tubeOrient', 'h', '橫放')));
    body.append(h('h4', {}, '燈架'), h('div', { class: 'choices' }, Object.entries(STANDS).map(([k, v]) => opt('stand', k, v.name, `最高約 ${v.maxH > 10 ? '—' : v.maxH + ' m'}`, v.inRental))));
    if (st.stand !== 'none') {
      body.append(h('h4', {}, '延伸桿'), h('div', { class: 'choices' }, opt('boom', false, '不用'), opt('boom', true, '加延伸桿', '燈頭伸到人物上方／前方，燈架不入鏡（會自動改用 C-Stand）', true)));
      if (st.boom) {
        const val = h('span', { class: 'val' }, st.boomLen + ' m');
        body.append(h('div', { class: 'field' }, h('label', {}, '延伸長度', val), h('input', { type: 'range', min: 0.3, max: 2, step: 0.05, value: st.boomLen, oninput: e => { st.boomLen = +e.target.value; val.textContent = st.boomLen + ' m'; } })));
      }
    }
  };
  render();
  const m = modal(`💡 新增 ${fx.name}`, body, {
    small: true,
    foot: [h('span', { class: 'grow' }, '之後都能在屬性面板再修改'), h('button', { class: 'btn', onclick: () => m.close() }, '取消'),
      h('button', { class: 'btn primary', onclick: () => { m.close(); placeLight(fixtureId, st); } }, '加入場景')]
  });
}

function placeLight(fixtureId, opts) {
  const fx = FIXTURES[fixtureId];
  const n = app.entities.filter(e => e.type === 'light').length;
  const center = subjectFloorPos();
  const cam = app.activeCamera;
  const camDir = cam ? cam.root.position.clone().sub(center).setY(0).normalize() : new THREE.Vector3(0, 0, 1);
  const angle = [-45, 45, 135, -135, 90, -90][n % 6] * Math.PI / 180;
  const dir = camDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
  const dist = fx.sun ? 6 : fx.kind === 'panel' || fx.kind === 'bulb' ? 1.0 : 2.0;
  const pos = center.clone().add(dir.multiplyScalar(dist)); pos.y = fx.sun ? 6 : fx.kind === 'bulb' || fx.kind === 'panel' ? 1.2 : opts.stand === 'low' ? 0.5 : 2.1;
  if (opts.boom) pos.y = 2.4;
  const params = { fixture: fixtureId, cct: fx.cct[1] >= 5600 && fx.cct[0] <= 5600 ? 5600 : fx.cct[0], dimmer: 50, ...opts };
  if (params.beam === undefined) delete params.beam;
  const ent = A.addEntity('light', { name: fx.name, params, transform: { p: pos.toArray(), r: [0, 0, 0] } }, { record: false });
  const s = app.subject; if (s) { ent.aimAt(s.getEyePosition()); }
  ent.build(); A.clampToRoom?.(ent); A.commit(); refreshInspector();
}

function addProp(kind) {
  const c = app.controls.target.clone(); c.y = 0;
  const s = app.subject;
  let pos = s ? s.root.position.clone().add(new THREE.Vector3(1, 0, 0.6)) : c;
  if (kind === 'backdrop') pos = new THREE.Vector3(0, 0, -app.room.params.depth / 2 + 0.4);
  if (kind === 'window') pos = new THREE.Vector3(0, 0, -app.room.params.depth / 2 + 0.05);
  if (kind === 'image' || kind === 'model') return uploadProp(kind, pos);
  const ent = A.addEntity('prop', { kind, params: { kind }, transform: { p: pos.toArray(), r: [0, 0, 0] } }, { record: false });
  if (['reflector', 'vflat', 'flag'].includes(kind) && s) aimProp(ent, s.getEyePosition());
  A.commit();
}

async function uploadProp(kind, pos) {
  const f = await pickFile(kind === 'image' ? 'image/*' : '.glb,.gltf');
  if (!f) return;
  const data = kind === 'image' ? await readImage(f, { maxSize: 2048 }) : await readFileAsDataURL(f);
  A.addEntity('prop', { kind, name: f.name.replace(/\.[^.]+$/, ''), params: { kind, [kind === 'image' ? 'image' : 'model']: data }, transform: { p: pos.toArray(), r: [0, 0, 0] } });
}

function aimProp(ent, target) {
  const v = target.clone().sub(ent.root.position);
  ent.root.rotation.set(0, Math.atan2(v.x, v.z), 0);
  if (ent.params.kind === 'reflector') ent.root.rotation.x = -Math.atan2(v.y - 0, Math.hypot(v.x, v.z)) * 0.5;
}

function addCamera(body) {
  const n = app.entities.filter(e => e.type === 'camera').length;
  const ent = A.addEntity('camera', { name: n ? `${String.fromCharCode(65 + n)} 機` : 'A 機', params: { body, lens: body === 'sony-a6400' ? 'sony-18-105' : 'tamron-35-150', focal: 50 } }, { record: false });
  A.cameraFromView(ent);
  if (!app.getEntity(app.activeCameraId)) app.activeCameraId = ent.id;
  refreshPreviewCams(); refreshInspector();
}

function addPerson(params, name) {
  const c = app.controls.target.clone(); c.y = 0;
  const ent = A.addEntity('person', { name, params, transform: { p: c.toArray(), r: [0, 0, 0] } }, { record: false });
  faceCamera(ent);
}

async function personFromPhoto() {
  const files = await pickFile('image/*', true);
  if (!files?.length) return;
  const imgs = await Promise.all(files.slice(0, 2).map(f => readImage(f, { maxSize: 1400 })));
  const isPng = files[0].type === 'image/png';
  const c = app.controls.target.clone(); c.y = 0;
  const params = isPng ? { bodyImage: imgs[0], standee: true, faceImage: imgs[1] || null } : { faceImage: imgs[0], bodyImage: imgs[1] || imgs[0] };
  const ent = A.addEntity('person', { name: '照片人物', params, transform: { p: c.toArray(), r: [0, 0, 0] } }, { record: false });
  faceCamera(ent);
  toast(isPng ? '已用去背 PNG 建立人形立牌' : '已將照片貼到人物臉部，可在右側調整外型/服裝');
}

function faceCamera(person) {
  const cam = app.activeCamera; if (!cam) return A.commit();
  const v = cam.root.position.clone().sub(person.root.position);
  person.root.rotation.set(0, Math.atan2(v.x, v.z), 0);
  A.commit();
}

// ---------- 空間面板 ----------
function renderRoomPanel(body) {
  const room = app.room, p = room.params;
  const set = (k, v, rebuild = true) => { room.params[k] = v; app.settings.guideRoom = true; if (rebuild) room.build(); app.dirtyMeter = true; };
  const num = (k, label, min, max, step) => {
    const val = h('span', { class: 'val' }, p[k] + ' m');
    const inp = h('input', { type: 'range', min, max, step, value: p[k], oninput: e => { val.textContent = e.target.value + ' m'; set(k, +e.target.value); }, onchange: () => { A.commit(); app.emit('resize'); } });
    return h('div', { class: 'field' }, h('label', {}, label, val), inp);
  };
  body.append(
    h('div', { class: 'lib-group' }, h('h4', {}, '① 輸入環境尺寸'),
      num('width', '寬（左右）', 2, 30, 0.1), num('depth', '深（前後）', 2, 30, 0.1), num('height', '挑高', 2, 10, 0.1)),
    h('div', { class: 'lib-group' }, h('h4', {}, '② 材質'),
      h('div', { class: 'field inline' }, h('label', {}, '牆面顏色'), h('input', { type: 'color', value: p.wallColor, oninput: e => set('wallColor', e.target.value), onchange: () => A.commit() })),
      h('div', { class: 'field' }, h('label', {}, '地板'), h('select', { onchange: e => { set('floorType', e.target.value); A.commit(); } }, Object.entries(FLOOR_TYPES).map(([k, v]) => h('option', { value: k, selected: p.floorType === k }, v)))),
      h('div', { class: 'field inline' }, h('label', {}, '地板顏色'), h('input', { type: 'color', value: p.floorColor, oninput: e => set('floorColor', e.target.value), onchange: () => A.commit() })),
      h('div', { class: 'field inline' }, h('label', {}, '有天花板'), h('input', { type: 'checkbox', checked: p.ceiling, onchange: e => { set('ceiling', e.target.checked); A.commit(); } })),
      h('div', { class: 'field inline' }, h('label', {}, '無影牆（後牆弧形）'), h('input', { type: 'checkbox', checked: p.cyc, onchange: e => { set('cyc', e.target.checked); A.commit(); } })),
      h('div', { class: 'field inline' }, h('label', {}, '無影牆顏色'), h('input', { type: 'color', value: p.cycColor, oninput: e => set('cycColor', e.target.value), onchange: () => A.commit() }))),
  );
  // 照片
  const grid = h('div', { class: 'photo-grid' });
  const renderPhotos = () => {
    grid.innerHTML = '';
    (p.envPhotos || []).forEach((src, i) => {
      const assigned = Object.entries(p.photos || {}).find(([, v]) => v === src)?.[0] || '';
      grid.append(h('div', { class: 'ph' }, h('img', { src }),
        h('button', { class: 'x', title: '移除', onclick: () => { p.envPhotos.splice(i, 1); for (const [k, v] of Object.entries(p.photos)) if (v === src) delete p.photos[k]; room.build(); renderPhotos(); A.commit(); } }, '✕'),
        h('select', { onchange: e => { for (const [k, v] of Object.entries(p.photos)) if (v === src) delete p.photos[k]; if (e.target.value) p.photos[e.target.value] = src; room.build(); A.commit(); renderPhotos(); } },
          h('option', { value: '' }, '僅參考'), Object.entries(WALL_NAMES).map(([k, v]) => h('option', { value: k, selected: assigned === k }, '貼到' + v.replace(/（.*）/, ''))))));
    });
  };
  renderPhotos();
  const status = h('div', { class: 'note' });
  body.append(h('div', { class: 'lib-group' }, h('h4', {}, '③ 上傳環境照片'),
    h('p', { class: 'note' }, '上傳現場照片：可貼到對應牆面當材質，也會當作 AI 渲染的環境參考；設定 API 金鑰後可用 AI 從照片估算空間尺寸與材質。'),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: async () => { const fs = await pickFile('image/*', true); if (!fs?.length) return; p.envPhotos ||= []; for (const f of fs) p.envPhotos.push(await readImage(f, { maxSize: 1600 })); renderPhotos(); A.commit(); } }, '上傳照片'),
      h('button', { class: 'btn', onclick: async () => {
        if (!p.envPhotos?.length) return toast('請先上傳環境照片');
        status.textContent = '🤖 AI 分析中…（約 10–30 秒）';
        try {
          const r = await estimateRoomFromPhotos(p.envPhotos);
          Object.assign(room.params, { width: r.width ?? p.width, depth: r.depth ?? p.depth, height: r.height ?? p.height, wallColor: r.wallColor || p.wallColor, floorType: FLOOR_TYPES[r.floorType] ? r.floorType : p.floorType, floorColor: r.floorColor || p.floorColor });
          room.build(); A.commit(); renderLibrary('room');
          toast('已依照片估算空間');
          $('#lib-body .note:last-child') && ($('#lib-body').append(h('div', { class: 'field info' }, h('b', {}, 'AI 判讀'), r.notes || '')));
        } catch (e) { status.textContent = '❌ ' + e.message; }
      } }, 'AI 估算尺寸')),
    grid, status));
  body.append(h('div', { class: 'lib-group' }, h('h4', {}, '環境反彈光'),
    h('div', { class: 'field' }, h('label', {}, '模式'), h('select', { onchange: e => { app.settings.ambientMode = e.target.value; renderLibrary('room'); A.commit(); } },
      h('option', { value: 'auto', selected: app.settings.ambientMode === 'auto' }, '自動估算（依燈光總量與牆面反射率）'),
      h('option', { value: 'manual', selected: app.settings.ambientMode === 'manual' }, '手動指定'))),
    app.settings.ambientMode === 'manual' ? h('div', { class: 'field' }, h('label', {}, '環境光', h('span', { class: 'val' }, app.settings.ambientLux + ' lux')),
      h('input', { type: 'range', min: 0, max: 500, step: 1, value: app.settings.ambientLux, oninput: e => { app.settings.ambientLux = +e.target.value; e.target.previousSibling.lastChild.textContent = e.target.value + ' lux'; app.dirtyMeter = true; }, onchange: () => A.commit() })) : null,
    h('p', { class: 'note' }, '即時預覽用「環境光」近似牆面反彈；按「物理光追渲染」會計算真正的多次反彈（GI）。深色牆/黑布會讓反彈光變少、對比變高。'),
    h('div', { class: 'field' }, h('label', {}, '色調映射（畫面顯示曲線）'), h('select', { onchange: e => { app.settings.toneMapping = e.target.value; A.commit(); } },
      [['neutral', 'Neutral（接近相機 Rec.709）'], ['agx', 'AgX（寬容度高、柔和）'], ['aces', 'ACES Filmic（電影感、高對比）'], ['linear', '線性（無曲線）']].map(([v, l]) => h('option', { value: v, selected: app.settings.toneMapping === v }, l)))),
    h('div', { class: 'field' }, h('label', {}, '3D 編輯視窗曝光'), h('select', { onchange: e => { app.settings.editorExposure = e.target.value; } },
      h('option', { value: 'camera', selected: app.settings.editorExposure === 'camera' }, '跟隨預覽相機設定'), h('option', { value: 'auto', selected: app.settings.editorExposure === 'auto' }, '固定（方便看清場景）')))));
}

// ---------- 場景物件清單 ----------
const ICON = { light: '💡', camera: '📷', person: '🧍', prop: '🪑' };
const TYPE_IC = { light: 'lightbulb', camera: 'camera', person: 'user', prop: 'armchair' };
export function refreshOutliner() {
  const el = $('#outliner'); if (!el) return;
  el.innerHTML = '';
  const order = { camera: 0, person: 1, light: 2, prop: 3 };
  [...app.entities].sort((a, b) => order[a.type] - order[b.type]).forEach(e => {
    const off = e.type === 'light' && !e.params.on;
    const row = h('div', { class: 'ol-item' + (app.selected === e ? ' sel' : '') + (off ? ' off' : ''), onclick: () => A.selectEntity(e), ondblclick: () => { A.selectEntity(e); A.showInspector(); } },
      h('span', { class: 'ty ty-' + e.type }, icon(TYPE_IC[e.type], 14)),
      e.type === 'light' ? h('span', { class: 'dot', style: { background: e.colorCss() } }) : null,
      h('span', { class: 'nm' }, e.name),
      e.type === 'camera' && app.activeCamera === e ? h('span', { class: 'badge' }, '使用中') : null,
      e.type === 'light' ? h('button', { class: 'btn' + (e.params.on ? '' : ' dim'), title: e.params.on ? '關燈' : '開燈', onclick: ev => { ev.stopPropagation(); A.setParam(e, 'on', !e.params.on); A.commit(); refreshOutliner(); refreshInspector(); } }, icon(e.params.on ? 'eye' : 'eye-off', 14)) : null,
      h('button', { class: 'btn lock' + (e.locked ? ' on' : ''), title: e.locked ? '已鎖定位置（點一下解鎖）' : '鎖定位置，避免誤點拖動', onclick: ev => { ev.stopPropagation(); A.setLocked(e, !e.locked); } }, icon(e.locked ? 'lock' : 'lock-open', 14)),
      h('button', { class: 'btn del', title: '刪除', onclick: ev => { ev.stopPropagation(); A.removeEntity(e); } }, icon('trash-2', 14)));
    el.append(row);
  });
  if (!app.entities.length) el.append(h('div', { class: 'empty' }, '場景是空的，從「加入」面板放第一個物件。'));
  refreshPreviewCams();
}

// ---------- 屬性面板 ----------
export function refreshInspector() {
  app.emit('inspector');
  const el = $('#inspector'); if (!el) return;
  const ent = app.selected;
  el.innerHTML = '';
  $('#inspector-title').textContent = ent ? ent.name : '屬性';
  if (!ent) {
    $('#inspector-title').textContent = '下一步';
    renderGuide(el);
    return;
  }
  el.append(h('div', { class: 'inspector-actions' },
    h('button', { class: 'btn' + (ent.locked ? ' primary' : ''), title: '快捷鍵 L', onclick: () => A.setLocked(ent, !ent.locked) }, icon(ent.locked ? 'lock' : 'lock-open', 14), ent.locked ? '已鎖定' : '鎖定'),
    h('button', { class: 'btn', title: '⌘D', onclick: () => A.duplicateEntity(ent) }, icon('copy', 14), '複製'),
    h('button', { class: 'btn', title: '快捷鍵 F', onclick: () => A.focusSelected() }, icon('focus', 14), '聚焦'),
    h('button', { class: 'btn danger', title: 'Delete', onclick: () => A.removeEntity(ent) }, icon('trash-2', 14), '刪除')));
  if (ent.locked) el.append(h('div', { class: 'field info' }, '🔒 位置已鎖定：場景中單擊會略過它（雙擊仍可選取看數值），參數仍可調整。'));
  let host = el;
  for (const f of ent.getSchema()) {
    if (f.type === 'section') {
      const key = ent.type + ':' + f.label;
      const sec = h('div', { class: 'sec' + (collapsedSecs.has(key) ? ' collapsed' : '') });
      const head = h('button', { class: 'section-title', onclick: () => { sec.classList.toggle('collapsed'); sec.classList.contains('collapsed') ? collapsedSecs.add(key) : collapsedSecs.delete(key); } }, h('span', {}, f.label), icon('chevron-down', 14));
      host = h('div', { class: 'sec-body' });
      sec.append(head, host); el.append(sec);
      continue;
    }
    host.append(renderField(ent, f));
  }
}

const collapsedSecs = new Set();
function currentValue(ent, key) {
  if (key === 'name') return ent.name;
  if (key === '__height') return round(ent.root.position.y, 2);
  if (key === '__yaw') return Math.round(THREE.MathUtils.radToDeg(ent.root.rotation.y));
  return ent.params[key];
}

/** 拖曳後只更新數值，不重繪整個面板 */
function refreshInspectorValues() {
  const ent = app.selected; if (!ent) return;
  document.querySelectorAll('#inspector [data-key]').forEach(inp => {
    const k = inp.dataset.key; if (!['__height', '__yaw', 'tilt'].includes(k)) return;
    const v = currentValue(ent, k);
    inp.value = v; fillRange(inp);
    const lab = inp.parentElement.querySelector('.val'); if (lab) lab.textContent = inp._fmt ? inp._fmt(v) : v;
  });
}

const STRUCTURAL = new Set(['fixture', 'modifier', 'rgbMode', 'lens', 'body', 'focusMode', 'pose', 'top', 'shape', 'standee', 'kind', 'grid', 'surface', 'on', 'stand', 'boom', 'diffusion', 'tubeOrient']);

function renderField(ent, f) {
  const commitAndMaybeRefresh = (key) => { A.commit(); if (STRUCTURAL.has(key) || ent.type === 'camera') refreshInspector(); refreshOutliner(); };
  const value = f.key ? currentValue(ent, f.key) : null;
  switch (f.type) {
    case 'section': return h('div', { class: 'section-title' }, f.label);
    case 'info': return h('div', { class: 'field info' }, h('b', {}, f.label), f.text);
    case 'warn': return h('div', { class: 'field warn' }, '⚠️ ' + f.text);
    case 'buttons': return h('div', { class: 'btn-row' }, f.buttons.map(b => h('button', { class: 'btn', onclick: () => entityButton(ent, b.id) }, plain(b.label))));
    case 'text': return h('div', { class: 'field' }, h('label', {}, f.label), h('input', { type: 'text', value: value ?? '', oninput: e => A.setParam(ent, f.key, e.target.value), onchange: () => { A.commit(); refreshInspector(); } }));
    case 'textarea': return h('div', { class: 'field' }, h('label', {}, f.label), h('textarea', { placeholder: f.placeholder || '', oninput: e => A.setParam(ent, f.key, e.target.value, { rebuild: false }), onchange: () => A.commit() }, value || ''));
    case 'checkbox': return h('div', { class: 'field inline' }, h('label', {}, f.label), h('input', { type: 'checkbox', checked: !!value, disabled: f.disabled, onchange: e => { A.setParam(ent, f.key, e.target.checked); commitAndMaybeRefresh(f.key); } }));
    case 'color': return h('div', { class: 'field inline' }, h('label', {}, f.label), h('input', { type: 'color', value: value || '#ffffff', oninput: e => A.setParam(ent, f.key, e.target.value), onchange: () => A.commit() }));
    case 'swatches': return h('div', { class: 'field' }, h('label', {}, f.label), h('div', { class: 'swatches' }, f.options.map(o => h('button', { class: value === o.value ? 'on' : '', title: o.label, style: { background: o.value }, onclick: () => { A.setParam(ent, f.key, o.value); A.commit(); refreshInspector(); } }))));
    case 'select': {
      const sel = h('select', { onchange: e => { const v = f.num ? +e.target.value : e.target.value; A.setParam(ent, f.key, v); commitAndMaybeRefresh(f.key); } },
        f.options.map(o => h('option', { value: o.value, selected: (f.num ? Math.abs(+o.value - value) < 1e-9 : o.value === value) }, o.label)));
      return h('div', { class: 'field' }, h('label', {}, f.label), sel, f.hint ? h('div', { class: 'hint' }, f.hint) : null);
    }
    case 'range': {
      const fmt = f.format || (v => `${f.step < 1 && !f.unit ? (+v).toFixed(2) : (+v).toLocaleString()}${f.unit || ''}`);
      const val = h('span', { class: 'val' }, fmt(value ?? 0));
      const inp = h('input', { type: 'range', min: f.min, max: f.max, step: f.step, value: value ?? 0, disabled: f.disabled, 'data-key': f.key,
        oninput: e => { const v = +e.target.value; val.textContent = fmt(v); A.setParam(ent, f.key, v); if (ent.type === 'light') refreshOutlinerDots(); },
        onchange: () => { A.commit(); if (STRUCTURAL.has(f.key)) refreshInspector(); else updateInfoFields(ent); } });
      inp._fmt = fmt;
      // 點數值可以直接輸入
      val.classList.add('editable'); val.title = '點一下直接輸入數值';
      val.addEventListener('click', ev => {
        ev.preventDefault();
        const ni = h('input', { type: 'number', class: 'val-input', value: inp.value, step: f.step, min: f.min, max: f.max });
        let finished = false;
        const done = ok => {
          if (finished) return; finished = true;
          if (ok && ni.value !== '' && !isNaN(+ni.value)) {
            const v = Math.min(+f.max, Math.max(+f.min, +ni.value));
            inp.value = v; inp.dispatchEvent(new Event('input')); inp.dispatchEvent(new Event('change'));
          }
          ni.replaceWith(val);
        };
        ni.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
        ni.addEventListener('blur', () => done(true));
        val.replaceWith(ni); ni.focus(); ni.select();
      });
      const grad = f.gradient === 'kelvin' ? h('div', { class: 'range-grad', style: { background: `linear-gradient(90deg, ${[0, .25, .5, .75, 1].map(t => kelvinCss(f.min + (f.max - f.min) * t)).join(',')})` } })
        : f.gradient === 'hue' ? h('div', { class: 'range-grad', style: { background: 'linear-gradient(90deg, red, yellow, lime, cyan, blue, magenta, red)' } }) : null;
      return h('div', { class: 'field' }, h('label', {}, f.label, val), inp, grad, f.hint ? h('div', { class: 'hint' }, f.hint) : null);
    }
    case 'image': {
      const img = value ? h('img', { src: value }) : null;
      return h('div', { class: 'field' }, h('label', {}, f.label), h('div', { class: 'img-field' }, img,
        h('button', { class: 'btn', onclick: async () => { const file = await pickFile('image/*'); if (!file) return; const d = await readImage(file, { maxSize: 1400 }); A.setParam(ent, f.key, d); A.commit(); refreshInspector(); } }, value ? '更換' : '上傳'),
        value ? h('button', { class: 'btn danger', onclick: () => { A.setParam(ent, f.key, null); if (f.key === 'bodyImage') A.setParam(ent, 'standee', false); A.commit(); refreshInspector(); } }, '移除') : null));
    }
    case 'file': return h('div', { class: 'field' }, h('label', {}, f.label), h('button', { class: 'btn', onclick: async () => { const file = await pickFile(f.accept); if (!file) return; A.setParam(ent, f.key, await readFileAsDataURL(file)); A.commit(); } }, value ? '更換檔案' : '選擇檔案'));
    default: return h('div');
  }
}

function updateInfoFields(ent) {
  // 重新產生 schema 中 info/warn 欄位的文字
  const schema = ent.getSchema();
  const infos = schema.filter(f => f.type === 'info' || f.type === 'warn');
  const els = document.querySelectorAll('#inspector .field.info, #inspector .field.warn');
  if (infos.length !== els.length) return refreshInspector();
  infos.forEach((f, i) => { els[i].innerHTML = ''; if (f.type === 'info') els[i].append(h('b', {}, f.label), f.text); else els[i].append('⚠️ ' + f.text); });
}

function refreshOutlinerDots() {
  document.querySelectorAll('#outliner .ol-item').forEach(() => {});
}

export function runEntityButton(ent, id) { entityButton(ent, id); }
function entityButton(ent, id) {
  const s = app.subject;
  switch (id) {
    case 'aim-subject':
      if (!s) return toast('場景中沒有人物');
      if (ent.type === 'prop') aimProp(ent, s.getEyePosition());
      else ent.aimAt(s.getEyePosition());
      if (ent.type === 'light') ent.updateLight();
      A.commit(); refreshInspector(); app.dirtyMeter = true; break;
    case 'aim-camera': {
      const c = app.activeCamera; if (!c) return;
      const t = c.root.position.clone().add(new THREE.Vector3(0, 0, 1).applyQuaternion(c.root.quaternion).multiplyScalar(c.params.focusDist));
      ent.aimAt(t); A.commit(); refreshInspector(); break;
    }
    case 'set-active': app.activeCameraId = ent.id; A.refreshAllLights(); app.entities.forEach(e => e.type === 'camera' && e.build()); refreshPreviewCams(); refreshInspector(); refreshOutliner(); A.commit(); break;
    case 'from-view': A.cameraFromView(ent); refreshInspector(); break;
    case 'face-camera': faceCamera(ent); refreshInspector(); break;
    case 'look-camera': {
      const c = app.activeCamera; if (!c) return;
      const camPos = c.cam.getWorldPosition(new THREE.Vector3());
      const eye = ent.getEyePosition();
      const local = camPos.clone().sub(eye).applyQuaternion(ent.root.quaternion.clone().invert());
      ent.params.headYaw = Math.max(-75, Math.min(75, Math.round(THREE.MathUtils.radToDeg(Math.atan2(local.x, local.z)) - ent.params.torsoYaw)));
      ent.params.headPitch = Math.max(-35, Math.min(35, Math.round(-THREE.MathUtils.radToDeg(Math.atan2(local.y, Math.hypot(local.x, local.z))))));
      ent.applyPose(); A.commit(); refreshInspector(); break;
    }
    case 'drop-floor': ent.root.position.y = ['window', 'reflector', 'flag'].includes(ent.params.kind) ? ent.root.position.y : 0; A.commit(); break;
  }
}

// ---------- 測光表 ----------
let meterOpen = !!localStorage.getItem('meterOpen');
export function refreshMeter() {
  const el = $('#meter'); if (!el) return;
  const m = meterReading();
  updatePreviewInfo(m);
  syncGuide();
  if (!m) { el.innerHTML = '<div class="empty">需要至少一台相機與一位人物才能測光。</div>'; return; }
  if (m.total < 1) { el.innerHTML = '<div class="empty">臉上還沒有光。加入一盞燈，這裡就會顯示建議光圈。</div>'; return; }
  const cls = Math.abs(m.diff) <= 0.34 ? 'ok' : m.diff > 0 ? 'over' : 'under';
  const txt = Math.abs(m.diff) <= 0.34 ? '曝光正確' : `${m.diff > 0 ? '過曝' : '欠曝'} ${Math.abs(m.diff).toFixed(1)} 檔`;
  const ratioStops = isFinite(m.ratio) ? Math.log2(m.ratio) : Infinity;
  const max = Math.max(...m.rows.map(r => r.lux), m.ambient, 1);
  el.innerHTML = '';
  const parts = [
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '10px' } }, h('span', { class: 'big' }, m.label), h('span', { class: 'muted' }, m.settings), h('span', { class: 'exp ' + cls, style: { marginLeft: 'auto' } }, txt)),
    h('div', { class: 'muted', style: { margin: '2px 0 6px' } }, `臉部照度 ${Math.round(m.total).toLocaleString()} lux・光比 ${isFinite(m.ratio) ? m.ratio.toFixed(1) + ':1（' + ratioStops.toFixed(1) + ' 檔）' : '∞（無補光）'}`),
    m.keySide ? h('div', { class: 'muted', style: { marginBottom: '6px' } }, m.keySide) : null,
    h('button', { class: 'meter-more' + (meterOpen ? ' open' : ''), onclick: () => { meterOpen = !meterOpen; localStorage.setItem('meterOpen', meterOpen ? '1' : ''); refreshMeter(); } }, '每盞燈的貢獻', icon('chevron-down', 13)),
    ...(meterOpen ? m.rows : []).map(r => h('div', { class: 'row', title: r.blocked ? '被遮擋' : '' },
      h('span', { style: { width: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, (r.light ? r.light.name : (r.kind === 'own' ? '🪟 ' : '↩ ') + r.bounce.name)),
      h('span', { class: 'bar' }, h('i', { style: { width: (r.lux / max * 100) + '%', background: r.light ? r.light.colorCss() : '#bbb' } })),
      h('span', { style: { width: '78px', textAlign: 'right' } }, r.blocked ? '被遮擋' : r.lux < 0.5 ? '照不到' : `${Math.round(r.lux)} lx ${relStop(r.lux, m.key)}`))),
    meterOpen && h('div', { class: 'row' }, h('span', { style: { width: '120px' } }, '環境反彈'), h('span', { class: 'bar' }, h('i', { style: { width: (m.ambient / max * 100) + '%', background: '#667' } })), h('span', { style: { width: '78px', textAlign: 'right' } }, `${Math.round(m.ambient)} lx`)),
    h('div', { class: 'btn-row', style: { marginTop: '8px', marginBottom: 0 } },
      h('button', { class: 'btn' + (cls === 'ok' ? '' : ' primary'), disabled: cls === 'ok', title: '光圈不動，先調 ISO；不夠時才動光圈', onclick: autoExposure }, cls === 'ok' ? '曝光已正確' : '自動曝光'),
      h('button', { class: 'btn', title: '只改光圈', onclick: () => setApertureFromMeter(m) }, '只調光圈'),
      h('button', { class: 'btn', title: '只改 ISO', onclick: () => setIsoFromMeter(m) }, '只調 ISO'))
  ];
  el.append(...parts.filter(Boolean));
}
function relStop(lux, key) { if (!key || lux <= 0) return ''; const s = Math.log2(lux / key); return Math.abs(s) < 0.05 ? '(主)' : `(${s.toFixed(1)})`; }

/** 一鍵曝光：保留光圈（景深），先動 ISO，不夠再動光圈 */
export function autoExposure() {
  const cam = app.activeCamera; let m = meterReading();
  if (!cam || !m || m.total < 1) return toast('臉上還沒有光，先加入一盞燈');
  setIsoFromMeter(m);
  m = meterReading();
  if (Math.abs(m.diff) > 0.34) { setApertureFromMeter(m); m = meterReading(); }
  app.dirtyMeter = true;
  const p = cam.params;
  if (Math.abs(m.diff) <= 0.34) toast(`已調整為 ${fStopLabel(p.aperture)}、ISO ${p.iso}`, 5000, { label: '復原', fn: A.undo });
  else toast(m.diff < 0 ? '相機已調到極限，仍然太暗：把燈調亮或靠近人物' : '相機已調到極限，仍然太亮：把燈調暗或加 ND');
}

function setApertureFromMeter(m) {
  const cam = app.activeCamera; if (!cam) return;
  const sch = cam.getSchema().find(f => f.key === 'aperture');
  const opts = sch.options.map(o => +o.value);
  let best = opts[0]; for (const o of opts) if (Math.abs(Math.log2(o / m.N)) < Math.abs(Math.log2(best / m.N))) best = o;
  A.setParam(cam, 'aperture', best); A.commit(); refreshInspector();
  if (Math.abs(2 * Math.log2(best / m.N)) > 0.5) toast(`鏡頭光圈範圍不足，最接近為 ${fStopLabel(best)}，可調整 ISO/快門/燈光`);
}
function setIsoFromMeter(m) {
  const cam = app.activeCamera; if (!cam) return;
  const p = cam.params;
  const target = p.iso * Math.pow(p.aperture / m.N, 2);
  const sch = cam.getSchema().find(f => f.key === 'iso');
  const opts = sch.options.map(o => +o.value);
  let best = opts[0]; for (const o of opts) if (Math.abs(Math.log2(o / target)) < Math.abs(Math.log2(best / target))) best = o;
  A.setParam(cam, 'iso', best); A.commit(); refreshInspector();
}

// ---------- 預覽視窗 ----------
function initPreviewUI() {
  const pv = app.preview;
  const pip = $('#preview');
  const sizePreview = () => {
    const cam = app.activeCamera;
    const a = cam ? cam.aspectValue : 1.5;
    const w = pip.clientWidth;
    let cw = w, ch = w / a;
    const maxH = pip.classList.contains('big') ? window.innerHeight * (app.isMobile ? 0.45 : 0.6) : (app.isMobile ? Math.min(220, window.innerHeight * 0.26) : 300);
    if (ch > maxH) { ch = maxH; cw = ch * a; }
    pv.resize(Math.round(cw), Math.round(ch));
  };
  app.sizePreview = sizePreview;
  app.on('resize', sizePreview);
  app.on('project-loaded', sizePreview);
  new ResizeObserver(sizePreview).observe(pip);
  $('#preview-cam').addEventListener('change', e => { app.activeCameraId = e.target.value; A.refreshAllLights(); app.entities.forEach(x => x.type === 'camera' && x.build()); sizePreview(); refreshOutliner(); refreshInspector(); app.dirtyMeter = true; });
  const legend = $('#false-legend');
  legend.innerHTML = [['#5a008c', '0'], ['#003fe6', '10'], ['#595959', '20-38'], ['#26bf4d', '42 中灰'], ['#ff8cbf', '55 膚'], ['#ffd900', '75'], ['#ff8000', '93'], ['#ff0000', '99+']].map(([c, t]) => `<span style="background:${c};color:${c === '#5a008c' || c === '#003fe6' || c === '#595959' ? '#fff' : '#000'}">${t}</span>`).join('');
  document.querySelectorAll('[data-pv]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.pv;
    if (k === 'grid') { pv.showGrid = !pv.showGrid; b.classList.toggle('active', pv.showGrid); }
    if (k === 'dof') { pv.dof = !pv.dof; b.classList.toggle('active', pv.dof); }
    if (k === 'false' || k === 'zebra') {
      const m = k === 'false' ? 1 : 2; pv.mode = pv.mode === m ? 0 : m;
      document.querySelectorAll('[data-pv=false],[data-pv=zebra]').forEach(x => x.classList.toggle('active', (x.dataset.pv === 'false' ? 1 : 2) === pv.mode));
      legend.classList.toggle('hidden', pv.mode !== 1);
    }
    if (k === 'shot') download(pv.snapshot(), `預覽-${Date.now()}.png`);
    if (k === 'size') { pip.classList.toggle('big'); b.replaceChildren(icon(pip.classList.contains('big') ? 'minimize-2' : 'maximize-2', 15)); sizePreview(); }
    if (k === 'hide') { pip.classList.add('hidden'); $('#preview-show').classList.remove('hidden'); app.previewVisible = false; }
  }));
  $('#preview-show').addEventListener('click', () => { pip.classList.remove('hidden'); $('#preview-show').classList.add('hidden'); app.previewVisible = true; sizePreview(); app.markDirty(); });
  refreshPreviewCams();
}

export function refreshPreviewCams() {
  const sel = $('#preview-cam'); if (!sel) return;
  const cams = app.entities.filter(e => e.type === 'camera');
  const active = app.activeCamera;
  sel.innerHTML = '';
  if (!cams.length) sel.append(h('option', {}, '（尚無相機，請從左側新增）'));
  cams.forEach(c => sel.append(h('option', { value: c.id, selected: c === active }, c.name)));
  app.sizePreview?.();
}

function updatePreviewInfo(m) {
  const el = $('#pv-info'); if (!el) return;
  const c = app.activeCamera;
  if (!c) { el.textContent = '新增相機後顯示鏡頭畫面'; return; }
  const p = c.params; const dof = c.dofInfo();
  el.innerHTML = `<b>${p.focal}mm</b> ${fStopLabel(p.aperture)} ${shutterLabel(p.shutter)} ISO ${p.iso}${p.nd ? ` ND${p.nd}` : ''} ・ ${p.wb}K<br>` +
    `EV100 ${EV100(p.aperture, p.shutter, p.iso).toFixed(1)}・對焦 ${p.focusDist}m・景深 ${round(dof.near, 2)}–${dof.far === Infinity ? '∞' : round(dof.far, 2)}m` +
    (m ? `<br>測光建議 <b>${m.label}</b>（${Math.abs(m.diff) <= 0.34 ? '正確' : (m.diff > 0 ? '+' : '') + m.diff.toFixed(1) + ' 檔'}）` : '');
}

// ---------- 說明 ----------
function openHelp() {
  modal('使用說明', h('div', { class: 'help' },
    h('h4', {}, '1. 建立空間'), h('p', {}, '左側「空間」輸入寬、深、挑高；上傳現場照片可貼到牆面，或用 AI 估算尺寸（需在 ⚙️ 設定 API 金鑰）。'),
    h('h4', {}, '2. 擺放'), h('p', {}, '從「加入」面板放道具、燈光、相機、人物。點選物件後，畫面上會出現快速操作列，可直接調亮度、對準人物、複製或刪除；拖曳箭頭移動（W）或旋轉（E），雙擊看全部參數。物件碰到地板、牆面會卡住，靠牆 5cm 內自動貼齊。擺好後按鎖頭圖示（或 L）鎖定位置，之後單擊會略過它、不會誤拖。按住空白鍵拖曳可平移畫面。新增燈具時可選控光配件、燈架（黑腳／C-Stand）與延伸桿。'),
    h('h4', {}, '3. 佈光'), h('p', {}, '燈具資料取自 SAT 租借系統（★）。可換控光配件（大/小 Lightdome、Spotlight、菲涅耳、燈籠、四頁…），調亮度、色溫、G/M、RGB，以及閃燈出力/變焦。光線遵守平方反比與光束角；柔光罩越大、陰影越軟。反光板會依照到的光自動計算反彈。'),
    h('h4', {}, '4. 測光與曝光'), h('p', {}, '右上測光表模擬入射式測光表（球面朝向相機），顯示臉部照度、建議光圈與光比；按「自動曝光」會直接設定相機，展開可看每盞燈的貢獻。相機預覽套用你設定的光圈/快門/ISO/ND/白平衡，可開假色、斑馬紋、直方圖檢查曝光，並模擬真實景深。'),
    h('h4', {}, '5. 渲染'), h('p', {}, '✨ 物理光追渲染：在瀏覽器用 GPU 路徑追蹤，計算真實的軟陰影、多次反彈與景深（需支援 WebGPU 的 Chrome/Edge）。🤖 AI 寫實渲染：把預覽畫面＋燈光/相機/人物描述送到 OpenAI 或 Gemini 生成照片級成品（需自備 API 金鑰），也可一鍵複製提示詞到 ChatGPT 免費使用。'),
    h('h4', {}, '6. 交付'), h('p', {}, '🗺️ 燈位圖：自動產生俯視燈位圖（含燈具、配件、亮度、色溫、距離）下載 PNG；📋 器材清單：彙整要借的器材；也可匯出 GLB 到 Blender 繼續精修。'),
    h('h4', {}, '快捷鍵'), h('p', {}, h('span', { class: 'kbd' }, 'W'), ' 移動　', h('span', { class: 'kbd' }, 'E'), ' 旋轉　', h('span', { class: 'kbd' }, 'L'), ' 鎖定　', h('span', { class: 'kbd' }, '空白鍵'), '＋拖曳 平移　', h('span', { class: 'kbd' }, 'F'), ' 聚焦　', h('span', { class: 'kbd' }, 'Del'), ' 刪除　', h('span', { class: 'kbd' }, '⌘D'), ' 複製　', h('span', { class: 'kbd' }, '⌘Z'), ' 復原　', h('span', { class: 'kbd' }, '1/2/3'), ' 3D／俯視／鏡頭'),
    h('p', { class: 'note' }, '所有資料只存在你的瀏覽器（自動儲存）。API 金鑰僅存在本機，直接從瀏覽器呼叫 AI 服務。')
  ), { small: true });
}

export { renderLibrary, getSettings };
