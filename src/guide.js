// 上手輔助：開始畫面、佈光步驟、選取物件的快速操作列、即時提示文字
import { app } from './core/app.js';
import { h, modal, toast, renderLibrary, runEntityButton, refreshInspector, refreshOutliner, syncRanges, autoExposure } from './ui.js';
import { icon } from './icons.js';
import { PRESETS } from './presets.js';
import { meterReading } from './meter.js';

let A = null;
const $ = s => document.querySelector(s);
/** 去掉按鈕文字開頭的 emoji，介面統一用線條圖示 */
export const plain = s => s.replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u, '');

export function initGuide(actions) {
  A = actions;
  initTooltips();
  const bar = h('div', { id: 'quickbar', class: 'hidden' });
  $('#viewport').append(bar);
  app.on('inspector', refreshQuickbar);
  app.on('history', refreshQuickbar);
}

// ---------- 開始畫面 ----------
function planSVG(data) {
  const W = data.room?.width || 8, D = data.room?.depth || 9;
  const x = v => (v + W / 2).toFixed(2), z = v => (v + D / 2).toFixed(2);
  const ents = data.entities || [];
  const who = ents.find(e => e.type === 'person')?.transform.p || [0, 0, 0];
  const at = e => e.transform?.p || [0, 0, 0];
  const out = [];
  for (const e of ents) if (e.type === 'light') out.push(`<line x1="${x(at(e)[0])}" y1="${z(at(e)[2])}" x2="${x(who[0])}" y2="${z(who[2])}" stroke="#ffb547" stroke-opacity=".45" stroke-width=".07"/>`);
  for (const e of ents) {
    const [px, , pz] = at(e);
    if (e.type === 'prop') out.push(`<rect x="${x(px - 0.35)}" y="${z(pz - 0.12)}" width=".7" height=".24" rx=".06" fill="#6d7583"/>`);
    if (e.type === 'light') out.push(`<circle cx="${x(px)}" cy="${z(pz)}" r=".26" fill="#ffb547"/>`);
    if (e.type === 'person') out.push(`<circle cx="${x(px)}" cy="${z(pz)}" r=".28" fill="#c7a4ff"/>`);
    if (e.type === 'camera') out.push(`<rect x="${x(px - 0.3)}" y="${z(pz - 0.2)}" width=".6" height=".4" rx=".08" fill="#5cc8ff"/>`);
  }
  const el = h('span', { class: 'plan' });
  el.innerHTML = `<svg viewBox="-.2 -.2 ${W + 0.4} ${D + 0.4}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><rect width="${W}" height="${D}" rx=".15" fill="#0e1013" stroke="#3a404a" stroke-width=".07"/>${out.join('')}</svg>`;
  return el;
}

export function loadPreset(p) {
  A.loadProject(p.build());
  // 每次都從同一個視角開始，連續換範本才不會越移越偏
  A.persp.position.set(5.5, 4.2, 6.5); A.controls.target.set(0, 1, 0);
  // 桌機的預覽視窗在右下角，把場景往左上挪，人物才不會被擋住
  if (!app.isMobile) {
    const cam = A.persp, t = A.controls.target;
    cam.lookAt(t); cam.updateMatrixWorld();
    const d = cam.position.distanceTo(t), e = cam.matrixWorld.elements;
    const off = t.clone().set(e[0], e[1], e[2]).multiplyScalar(d * 0.14).add(t.clone().set(e[4], e[5], e[6]).multiplyScalar(-d * 0.1));
    cam.position.add(off); t.add(off);
  }
  app.settings.guideRoom = p.id !== 'empty';
  A.commit(); refreshInspector();
  toast(`已載入「${p.name}」`, 6000, { label: '復原', fn: A.undo });
}

export function openStart({ first = false } = {}) {
  const list = [...PRESETS].sort((a, b) => (b.id === 'empty') - (a.id === 'empty'));
  const m = modal(first ? '歡迎使用場佈神器' : '開始新場景', h('div', { class: 'start' },
    h('p', {}, '選一個佈光當起點，載入後燈、人物、相機都可以再搬動和調整。'),
    h('div', { class: 'start-grid' }, list.map(p => h('button', { class: 'start-card', onclick: () => { m.close(); loadPreset(p); } },
      planSVG(p.build()), h('b', {}, p.id === 'empty' ? '空白白棚' : p.name), h('small', {}, p.desc)))),
    h('div', { class: 'plan-key' }, [['#ffb547', '燈光'], ['#c7a4ff', '人物'], ['#5cc8ff', '相機'], ['#6d7583', '道具']].map(([c, t]) => h('span', {}, h('i', { style: { background: c } }), t)))),
  { foot: [h('span', { class: 'grow' }), h('button', { class: 'btn', onclick: () => { m.close(); A.openFile(); } }, '開啟專案檔'), h('button', { class: 'btn', onclick: () => m.close() }, first ? '先自己看看' : '回到目前場景')] });
}

// ---------- 佈光步驟 ----------
export function openTab(tab) {
  document.querySelector(`#lib-tabs [data-tab="${tab}"]`)?.click();
  app.openSheet?.('left');
  const p = $('#left'); p.classList.remove('flash-card'); void p.offsetWidth; p.classList.add('flash-card');
}

function steps() {
  const m = meterReading();
  const cam = app.activeCamera;
  const lit = !!m && m.rows.some(r => r.light && r.lux > 0.5);
  return [
    { t: '設定空間', d: '輸入寬、深、挑高，或直接用範本', done: !!app.settings.guideRoom || lit, go: '設定空間', fn: () => openTab('room') },
    { t: '放人物', d: '選性別、姿勢，之後可以換服裝', done: app.people.length > 0, go: '加入人物', fn: () => openTab('people') },
    { t: '架相機', d: '先把畫面轉到想要的角度再加入', done: !!cam, go: '加入相機', fn: () => openTab('cameras') },
    { t: '打燈', d: '加一盞燈，會自動對準人物臉部', done: lit, go: '加入燈光', fn: () => openTab('lights') },
    { t: '調整曝光', d: m && m.total >= 1 ? `目前${Math.abs(m.diff) <= 0.34 ? '曝光正確' : (m.diff > 0 ? '過曝' : '欠曝') + ' ' + Math.abs(m.diff).toFixed(1) + ' 檔'}` : '有燈光後就能一鍵完成', done: !!m && m.total >= 1 && Math.abs(m.diff) <= 0.34, go: '自動曝光', fn: autoExposure },
    { t: '輸出燈位圖', d: '給助理和器材組看的俯視圖', done: false, go: '產生燈位圖', fn: () => A.openDiagram() }
  ];
}
let guideKey = '';
export function renderGuide(el) {
  const s = steps(), next = s.findIndex(x => !x.done);
  guideKey = s.map(x => +x.done + x.d).join();
  el.append(h('div', { class: 'guide' }, h('p', {}, '點場景裡的物件可以調整它，或照步驟往下做：'),
    s.map((x, i) => h('div', { class: 'step' + (x.done ? ' done' : i === next ? ' next' : '') },
      h('span', { class: 'n' }, x.done ? icon('check', 13) : String(i + 1)),
      h('div', {}, h('b', {}, x.t), h('small', {}, x.d)),
      x.done ? null : h('button', { class: 'btn' + (i === next ? ' primary' : ''), onclick: x.fn }, x.go)))));
}
/** 測光更新後，步驟狀態有變才重畫 */
export function syncGuide() {
  if (app.selected || !$('#inspector .guide')) return;
  if (steps().map(x => +x.done + x.d).join() !== guideKey) refreshInspector();
}

// ---------- 快速操作列 ----------
const QB_ICON = { 'aim-subject': 'crosshair', 'from-view': 'video', 'face-camera': 'user', 'drop-floor': 'arrow-down-to-line' };
const QB_LABEL = { 'aim-subject': '對準人物', 'from-view': '移到目前視角', 'face-camera': '面向相機', 'drop-floor': '貼齊地面' };
export function refreshQuickbar() {
  const bar = $('#quickbar'); if (!bar) return;
  const ent = app.selected;
  bar.classList.toggle('hidden', !ent);
  $('#viewport').classList.toggle('has-sel', !!ent);
  if (!ent) return;
  bar.innerHTML = '';
  const schema = ent.getSchema();
  const btn = (ic, label, fn, { text = true, cls = '', title } = {}) => h('button', { class: cls, title: title || (text ? null : label), 'aria-label': label, onclick: fn }, icon(ic, 15), text ? h('span', {}, label) : null);
  bar.append(h('b', { class: 'qb-name' }, ent.name));
  if (ent.type === 'light') {
    const on = ent.params.on;
    bar.append(btn(on ? 'eye' : 'eye-off', on ? '關燈' : '開燈', () => { A.setParam(ent, 'on', !on); A.commit(); refreshOutliner(); refreshInspector(); }));
    const f = schema.find(x => x.type === 'range' && ['dimmer', 'sunLux'].includes(x.key));
    if (f) {
      const val = h('span', { class: 'qb-val' }), show = v => { val.textContent = f.key === 'dimmer' ? Math.round(v) + '%' : (+v).toLocaleString() + ' lux'; };
      show(ent.params[f.key]);
      bar.append(h('label', { class: 'qb-range' }, h('span', {}, '亮度'), h('input', { type: 'range', min: f.min, max: f.max, step: f.step, value: ent.params[f.key], 'aria-label': '亮度',
        oninput: e => { show(e.target.value); A.setParam(ent, f.key, +e.target.value); }, onchange: () => { A.commit(); refreshInspector(); } }), val));
    }
  }
  const ids = schema.filter(f => f.type === 'buttons').flatMap(f => f.buttons.map(b => b.id)).filter(id => QB_ICON[id]);
  ids.forEach(id => bar.append(btn(QB_ICON[id], QB_LABEL[id], () => runEntityButton(ent, id))));
  bar.append(h('i', { class: 'qb-sep' }),
    btn('sliders-horizontal', '全部參數', () => A.showInspector(), { cls: 'qb-more' }),
    btn(ent.locked ? 'lock' : 'lock-open', ent.locked ? '解鎖位置' : '鎖定位置', () => A.setLocked(ent, !ent.locked), { text: false, cls: ent.locked ? 'on' : '' }),
    btn('copy', '複製一份', () => A.duplicateEntity(ent), { text: false }),
    btn('trash-2', '刪除', () => A.removeEntity(ent), { text: false, cls: 'del' }),
    btn('x', '取消選取', () => A.selectEntity(null), { text: false }));
  syncRanges(bar);
}

// ---------- 提示文字：滑過就出現，不用等瀏覽器的延遲 ----------
function initTooltips() {
  const tip = h('div', { id: 'tip', role: 'tooltip' });
  document.body.append(tip);
  const hide = () => tip.classList.remove('show');
  document.addEventListener('pointerover', e => {
    const el = e.target.closest?.('button[title], button[data-tip]');
    if (!el || e.pointerType !== 'mouse') return hide();
    if (el.title) { el.dataset.tip = el.title; if (!el.textContent.trim()) el.setAttribute('aria-label', el.title); el.removeAttribute('title'); }
    tip.textContent = el.dataset.tip; tip.classList.add('show');
    const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
    tip.style.left = Math.max(6, Math.min(innerWidth - t.width - 6, r.left + r.width / 2 - t.width / 2)) + 'px';
    tip.style.top = (r.bottom + t.height + 12 > innerHeight ? r.top - t.height - 7 : r.bottom + 7) + 'px';
  });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('scroll', hide, true);
}
