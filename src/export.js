import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { app } from './core/app.js';
import { modal, toast, h } from './ui.js';
import { meterReading, lightGeometry } from './meter.js';
import { download } from './utils/files.js';
import { fStopLabel } from './utils/photo.js';
import { shutterLabel, MODIFIERS, PROP_TYPES } from './data/gear.js';

// ---------- 燈位圖（俯視向量圖） ----------
export function drawDiagram() {
  const room = app.room.params;
  const W = 1800, H = 1200, side = 560;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  const planW = W - side - 80, planH = H - 160;
  const scale = Math.min(planW / room.width, planH / room.depth);
  const ox = 40 + planW / 2, oy = 110 + planH / 2;
  const P = (x, z) => [ox + x * scale, oy + z * scale];

  // 標題
  g.fillStyle = '#111'; g.font = 'bold 34px -apple-system, "PingFang TC", sans-serif';
  g.fillText('燈位圖 Lighting Diagram', 40, 56);
  g.font = '18px -apple-system, "PingFang TC", sans-serif'; g.fillStyle = '#666';
  g.fillText(`空間 ${room.width} × ${room.depth} m・挑高 ${room.height} m・${new Date().toLocaleDateString('zh-TW')}`, 40, 86);

  // 房間 + 網格
  const [rx, ry] = P(-room.width / 2, -room.depth / 2);
  g.fillStyle = '#f6f6f4'; g.fillRect(rx, ry, room.width * scale, room.depth * scale);
  g.strokeStyle = '#e4e4e0'; g.lineWidth = 1;
  for (let x = Math.ceil(-room.width / 2); x <= room.width / 2; x++) { const [a] = P(x, 0); g.beginPath(); g.moveTo(a, ry); g.lineTo(a, ry + room.depth * scale); g.stroke(); }
  for (let z = Math.ceil(-room.depth / 2); z <= room.depth / 2; z++) { const [, b] = P(0, z); g.beginPath(); g.moveTo(rx, b); g.lineTo(rx + room.width * scale, b); g.stroke(); }
  g.strokeStyle = '#222'; g.lineWidth = 6; g.strokeRect(rx, ry, room.width * scale, room.depth * scale);
  // 比例尺
  g.lineWidth = 3; g.beginPath(); const [sx, sy] = [rx, ry + room.depth * scale + 34]; g.moveTo(sx, sy); g.lineTo(sx + scale, sy); g.stroke();
  g.font = '15px sans-serif'; g.fillStyle = '#333'; g.fillText('1 m', sx + scale + 8, sy + 5);

  const label = (text, x, y, color = '#111', bg = 'rgba(255,255,255,.85)') => {
    g.font = '600 15px -apple-system, "PingFang TC", sans-serif';
    const lines = text.split('\n'); const w = Math.max(...lines.map(l => g.measureText(l).width)) + 10;
    g.fillStyle = bg; g.fillRect(x - w / 2, y - 12, w, lines.length * 19 + 6);
    g.fillStyle = color; g.textAlign = 'center'; lines.forEach((l, i) => g.fillText(l, x, y + 4 + i * 19)); g.textAlign = 'left';
  };

  // 道具（輪廓）
  for (const e of app.entities.filter(e => e.type === 'prop')) {
    const box = new THREE.Box3().setFromObject(e.root);
    if (box.isEmpty()) continue;
    const [x1, y1] = P(box.min.x, box.min.z), [x2, y2] = P(box.max.x, box.max.z);
    g.fillStyle = e.bounce ? '#fff8d8' : '#dedbd4'; g.strokeStyle = '#8a8478'; g.lineWidth = 2;
    g.fillRect(x1, y1, x2 - x1, y2 - y1); g.strokeRect(x1, y1, x2 - x1, y2 - y1);
    g.font = '13px sans-serif'; g.fillStyle = '#555'; g.textAlign = 'center'; g.fillText(e.name, (x1 + x2) / 2, Math.max(y1, y2) + 15); g.textAlign = 'left';
  }

  // 相機
  for (const e of app.entities.filter(e => e.type === 'camera')) {
    const pos = e.cam.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(e.cam.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
    const hf = Math.atan(e.sensorCrop.w / 2 / e.params.focal);
    const [x, y] = P(pos.x, pos.z);
    const L = Math.min(4, e.params.focusDist + 1) * scale;
    const a = Math.atan2(dir.z, dir.x);
    g.fillStyle = 'rgba(40,140,255,0.10)'; g.strokeStyle = 'rgba(40,140,255,0.6)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, y); g.arc(x, y, L, a - hf, a + hf); g.closePath(); g.fill(); g.stroke();
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = '#1b1b1b'; g.fillRect(-20, -15, 30, 30); g.fillRect(10, -9, 16, 18); g.restore();
    label(`📷 ${e.name}\n${e.params.focal}mm ${fStopLabel(e.params.aperture)}`, x - Math.cos(a) * 48, y - Math.sin(a) * 48 + 4, '#0b5cad');
  }

  // 人物
  for (const e of app.people) {
    const pos = e.root.position; const fd = e.getFaceDirection().setY(0).normalize();
    const [x, y] = P(pos.x, pos.z);
    g.fillStyle = '#ffd7b8'; g.strokeStyle = '#7a4a2a'; g.lineWidth = 3;
    g.beginPath(); g.ellipse(x, y, 0.25 * scale, 0.14 * scale, Math.atan2(fd.z, fd.x) + Math.PI / 2, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.arc(x, y, 0.1 * scale, 0, Math.PI * 2); g.fillStyle = '#7a4a2a'; g.fill();
    g.beginPath(); g.moveTo(x + fd.x * 0.1 * scale, y + fd.z * 0.1 * scale); g.lineTo(x + fd.x * 0.3 * scale, y + fd.z * 0.3 * scale); g.stroke();
    label(e.name, x, y + 0.36 * scale, '#7a4a2a');
  }

  // 燈
  const lights = app.entities.filter(e => e.type === 'light');
  lights.forEach((e, i) => {
    const { pos, dir } = e.getEmitter();
    const [x, y] = P(pos.x, pos.z);
    const d2 = dir.clone().setY(0); const flat = d2.length(); d2.normalize();
    const a = Math.atan2(d2.z, d2.x);
    const col = e.colorCss();
    if (!e.fixture.sun) {
      const half = THREE.MathUtils.degToRad(Math.min(170, e.output.beam) / 2);
      const L = Math.max(0.6, 2.0 * Math.max(0.3, flat)) * scale;
      const grad = g.createRadialGradient(x, y, 4, x, y, L);
      grad.addColorStop(0, col.replace('rgb', 'rgba').replace(')', ',0.45)').replace('hsl', 'hsla').replace('%)', '%,0.45)')); grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = e.params.on ? grad : 'rgba(0,0,0,0.04)';
      g.beginPath(); g.moveTo(x, y); if (e.output.beam >= 300) g.arc(x, y, L * 0.6, 0, Math.PI * 2); else g.arc(x, y, L, a - half, a + half); g.closePath(); g.fill();
    }
    g.save(); g.translate(x, y); g.rotate(a);
    const sz = Math.max(16, (e.modifier?.size || 0.15) * scale * 0.5);
    g.fillStyle = e.params.on ? col : '#bbb'; g.strokeStyle = '#111'; g.lineWidth = 2.5;
    if (e.modifier?.shape === 'dome' || e.modifier?.shape === 'umbrella') { g.beginPath(); g.moveTo(-12, -6); g.lineTo(10, -sz); g.lineTo(10, sz); g.lineTo(-12, 6); g.closePath(); g.fill(); g.stroke(); }
    else if (e.modifier?.shape === 'lantern' || e.fixture.omni) { g.beginPath(); g.arc(0, 0, sz * 0.7, 0, Math.PI * 2); g.fill(); g.stroke(); }
    else { g.beginPath(); g.moveTo(-14, -9); g.lineTo(12, -13); g.lineTo(12, 13); g.lineTo(-14, 9); g.closePath(); g.fill(); g.stroke(); }
    g.restore();
    g.fillStyle = '#111'; g.beginPath(); g.arc(x, y, 13, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 15px sans-serif'; g.textAlign = 'center'; g.fillText(String(i + 1), x, y + 5); g.textAlign = 'left';
    label(`${e.name}\n高 ${pos.y.toFixed(1)}m`, x - Math.cos(a) * 50, y - Math.sin(a) * 50 + 24);
  });

  // 窗光 / 實用燈（道具自帶光源）
  const practicals = app.entities.filter(e => e.type === 'prop' && e.ownLight?.visible);
  for (const e of practicals) {
    const L = e.ownLight; const pos = L.getWorldPosition(new THREE.Vector3());
    const [x, y] = P(pos.x, pos.z);
    const col = '#' + L.color.getHexString();
    if (L.isSpotLight) {
      const tgt = L.target.getWorldPosition(new THREE.Vector3());
      const d = tgt.sub(pos).setY(0).normalize(); const a = Math.atan2(d.z, d.x);
      const Lr = 2.4 * scale, half = Math.min(L.angle, 1.3);
      const grad = g.createRadialGradient(x, y, 4, x, y, Lr);
      grad.addColorStop(0, 'rgba(255,236,170,0.55)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad; g.beginPath(); g.moveTo(x, y); g.arc(x, y, Lr, a - half, a + half); g.closePath(); g.fill();
      // 光線箭頭
      g.strokeStyle = '#d99a00'; g.lineWidth = 2; g.setLineDash([8, 6]);
      for (const o of [-0.35, 0, 0.35]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a + o) * Lr * 0.55, y + Math.sin(a + o) * Lr * 0.55); g.stroke(); }
      g.setLineDash([]);
    } else {
      g.fillStyle = col; g.strokeStyle = '#d99a00'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 10, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    g.fillStyle = '#ffcc33'; g.strokeStyle = '#8a5a00'; g.lineWidth = 2;
    g.beginPath(); for (let k = 0; k < 10; k++) { const r = k % 2 ? 7 : 15; const t = k * Math.PI / 5 - Math.PI / 2; g.lineTo(x + Math.cos(t) * r, y + Math.sin(t) * r); } g.closePath(); g.fill(); g.stroke();
  }

  // 右側說明
  const lx = W - side, m = meterReading();
  g.fillStyle = '#fafafa'; g.fillRect(lx - 20, 0, side + 20, H);
  g.strokeStyle = '#ddd'; g.beginPath(); g.moveTo(lx - 20, 0); g.lineTo(lx - 20, H); g.stroke();
  let y = 60;
  const T = (t, size = 16, color = '#222', bold = false) => { g.font = `${bold ? 'bold ' : ''}${size}px -apple-system, "PingFang TC", sans-serif`; g.fillStyle = color; const words = [...t]; let line = ''; for (const ch of words) { if (g.measureText(line + ch).width > side - 30) { g.fillText(line, lx, y); y += size * 1.45; line = ch; } else line += ch; } g.fillText(line, lx, y); y += size * 1.45; };
  T('燈光設定', 22, '#111', true); y += 4;
  lights.forEach((e, i) => {
    const p = e.params; const geo = lightGeometry(e); const row = m?.rows.find(r => r.light === e);
    const pw = e.fixture.flash ? `出力 1/${Math.round(Math.pow(2, p.flashStop))}` : e.fixture.sun ? `${p.sunLux} lux` : `亮度 ${p.dimmer}%`;
    const colTxt = p.rgbMode ? `RGB ${p.hue}°/${Math.round(p.sat * 100)}%` : `${p.cct}K${p.tint ? (p.tint > 0 ? ' +G' : ' +M') : ''}`;
    T(`${i + 1}. ${e.name}${p.on ? '' : '（關）'}`, 17, '#111', true);
    T(`${e.fixture.name}＋${e.fixture.sun ? '—' : e.modifier.name}${p.grid ? '＋網格' : ''}`, 14, '#444');
    T(`${pw}・${colTxt}${geo ? `・距臉 ${geo.dist.toFixed(1)}m・${geo.az > 0 ? '鏡右' : '鏡左'} ${Math.abs(Math.round(geo.az))}°・仰 ${Math.round(geo.elev)}°` : ''}${row && row.lux > 0 ? `・臉部 ${Math.round(row.lux)} lux` : ''}`, 14, '#666');
    y += 6;
  });
  if (practicals.length) {
    y += 4; T('自然光 / 實用燈', 18, '#111', true);
    for (const e of practicals) {
      const pp = e.params; const row = m?.rows.find(r => r.bounce === e && r.kind === 'own');
      const geo = lightGeometry({ root: e.root });
      const what = pp.kind === 'window' ? `☀ ${e.name}：窗外 ${pp.outdoorLux} lux・${pp.cct}K・窗 ${pp.w}×${pp.h}m` : `💡 ${e.name}：${pp.lampCct || ''}K 實用燈`;
      T(what, 14, '#444');
      if (geo || row) T(`${geo ? `距臉 ${geo.dist.toFixed(1)}m・${geo.az > 0 ? '鏡右' : '鏡左'} ${Math.abs(Math.round(geo.az))}°` : ''}${row && row.lux > 0 ? `・臉部 ${Math.round(row.lux)} lux` : ''}`, 13, '#666');
    }
    y += 4;
  }
  const cam = app.activeCamera;
  if (cam) {
    y += 8; T('相機'
, 22, '#111', true);
    T(`${cam.name}：${cam.bodyData.name}＋${cam.lensData.name}`, 14, '#444');
    T(`${cam.params.focal}mm・${fStopLabel(cam.params.aperture)}・${shutterLabel(cam.params.shutter)}・ISO ${cam.params.iso}${cam.params.nd ? `・ND${cam.params.nd}` : ''}・WB ${cam.params.wb}K・高 ${cam.root.position.y.toFixed(2)}m`, 14, '#666');
  }
  if (m) {
    y += 8; T('測光', 22, '#111', true);
    T(`臉部 ${Math.round(m.total)} lux → 建議 ${m.label}（${m.settings}）`, 15, '#444');
    T(`光比 ${isFinite(m.ratio) ? m.ratio.toFixed(1) + ':1' : '∞'}・${m.keySide}`, 14, '#666');
  }
  g.font = '12px sans-serif'; g.fillStyle = '#aaa'; g.fillText('場佈神器 Set & Light Planner', lx, H - 24);
  return c.toDataURL('image/png');
}

export function openDiagram() {
  const url = drawDiagram();
  modal('🗺️ 燈位圖', h('div', { class: 'render-out', style: { background: '#fff' } }, h('img', { src: url })), {
    foot: [h('span', { class: 'grow' }, '俯視向量燈位圖：燈號、光束方向、相機視角、人物朝向與所有參數'), h('button', { class: 'btn primary', onclick: () => download(url, `燈位圖-${Date.now()}.png`) }, '⬇︎ 下載 PNG')]
  });
}

// ---------- 器材清單 ----------
export function gearList() {
  const rows = new Map();
  const add = (name, qty, inRental, note = '') => { const r = rows.get(name) || { name, qty: 0, inRental, note }; r.qty += qty; rows.set(name, r); };
  let stands = 0, cstands = 0, power = 0;
  for (const e of app.entities) {
    if (e.type === 'light') {
      const f = e.fixture; add(f.name, 1, f.inRental, f.flash ? '附電池' : '');
      if (!f.sun && e.modifier && !['reflector', 'none', 'flash-head', 'bare'].includes(e.params.modifier)) add(MODIFIERS[e.params.modifier].name.replace('Aputure ', 'Aputure '), 1, !!MODIFIERS[e.params.modifier].inRental);
      const st = e.params.stand || 'light';
      if (!f.sun && st === 'cstand') cstands++; else if (!f.sun && st === 'light') stands++; else if (!f.sun && st === 'low') add('矮腳／地燈座', 1, false);
      if (!f.sun && e.params.boom) { add('延伸桿', 1, true, `伸出約 ${e.params.boomLen} m，尾端要掛沙袋`); add('沙袋 (5kg)', 1, true, '延伸桿配重'); }
      if (e.modifier?.shape === 'dome' && e.params.grid) add(MODIFIERS[e.params.modifier].name.replace(/（.*?）/, '') + ' 蜂巢網格', 1, true);
      if (f.watts >= 120) power++;
    }
    if (e.type === 'camera') { add(e.bodyData.name, 1, e.bodyData.inRental); add(e.lensData.name, 1, !!e.lensData.inRental); add(e.root.position.y > 0.3 ? 'Teris TS-N6CF 油壓腳' : 'Teris TS-1060AL 矮腳', 1, true); }
    if (e.type === 'prop') {
      const k = e.params.kind;
      const map = { reflector: ['反光版', true], flag: ['旗板', true], blackcloth: ['黑布', true], applebox: ['蘋果箱', true], cstand: ['Kupo C-Stand', true], vflat: ['V-Flat（白/黑板）', false], backdrop: ['背景紙＋背景架', false] };
      if (map[k]) add(map[k][0], 1, map[k][1]);
      if (k === 'reflector' || k === 'flag') { cstands++; add('芭樂頭', 1, true); }
      if (k === 'floorlamp') add('B7C 小燈泡', 1, true, '裝在落地燈當實用光');
    }
  }
  if (stands) add('黑腳（燈架）', stands, true);
  if (cstands) add('Kupo C-Stand', cstands, true, '高位/大罩/旗板用');
  if (stands + cstands) add('沙袋 (5kg)', stands + cstands, true, '每支燈架至少 1 個');
  if (power) add('動力延長線', Math.ceil(power / 2), true, '大功率燈具用');
  return [...rows.values()];
}

export function openGearList() {
  const list = gearList();
  const text = list.map(r => `${r.inRental ? '★' : '・'} ${r.name} × ${r.qty}${r.note ? `（${r.note}）` : ''}`).join('\n');
  modal('📋 器材清單', h('div', {},
    h('table', { class: 'gear' }, h('thead', {}, h('tr', {}, h('th', {}, '器材'), h('th', {}, '數量'), h('th', {}, '租借系統'), h('th', {}, '備註'))),
      h('tbody', {}, list.map(r => h('tr', {}, h('td', {}, r.name), h('td', {}, String(r.qty)), h('td', {}, r.inRental ? '★ 有' : '需自備'), h('td', {}, r.note))))),
    h('p', { class: 'note' }, '★ = SAT 影音組器材租借系統中有的品項。可到 sat-equipment-system.vercel.app 預約。')
  ), {
    small: true,
    foot: [h('button', { class: 'btn', onclick: async () => { await navigator.clipboard.writeText(text); toast('已複製器材清單'); } }, '📋 複製文字'), h('a', { class: 'btn primary', href: 'https://sat-equipment-system.vercel.app/', target: '_blank', style: { textDecoration: 'none' } }, '前往租借系統 ↗')]
  });
}

// ---------- GLB ----------
export function exportGLB(A) {
  const hs = A.hideHelpers();
  const exporter = new GLTFExporter();
  const roots = [app.room.group, ...app.entities.map(e => e.root)];
  const grid = app.room.grid; const gv = grid.visible; grid.visible = false;
  exporter.parse(roots, result => {
    A.restoreHelpers(hs); grid.visible = gv;
    download(new Blob([result], { type: 'model/gltf-binary' }), `場佈-${Date.now()}.glb`);
    toast('已匯出 GLB，可在 Blender：File → Import → glTF 2.0 開啟');
  }, err => { A.restoreHelpers(hs); grid.visible = gv; alert('匯出失敗：' + err.message); }, { binary: true, onlyVisible: true });
}
