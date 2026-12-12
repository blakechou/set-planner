import * as THREE from 'three';
import { app } from '../core/app.js';
import { modal, toast, h } from '../ui.js';
import { lightGeometry, meterReading } from '../meter.js';
import { download } from '../utils/files.js';
import { fStopLabel, depthOfField } from '../utils/photo.js';
import { shutterLabel, MODIFIERS } from '../data/gear.js';

const KEY = 'set-planner-ai';
const DEFAULT_SETTINGS = {
  provider: 'openai',
  openaiKey: '', openaiImageModel: 'gpt-image-1', openaiVisionModel: 'gpt-4o-mini',
  geminiKey: '', geminiImageModel: 'gemini-2.5-flash-image', geminiVisionModel: 'gemini-2.5-flash'
};
export function getSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULT_SETTINGS }; }
}
function saveSettings(s) { localStorage.setItem(KEY, JSON.stringify(s)); }

export function openSettings() {
  const s = getSettings();
  const inp = (k, ph, type = 'text') => h('input', { type, value: s[k] || '', placeholder: ph, style: { width: '100%' }, oninput: e => (s[k] = e.target.value.trim()) });
  const m = modal('⚙️ AI 服務設定', h('div', {},
    h('p', { class: 'note' }, '金鑰只儲存在這台電腦的瀏覽器（localStorage），由瀏覽器直接呼叫 OpenAI / Google，不會經過其他伺服器。'),
    h('div', { class: 'field' }, h('label', {}, '預設服務'), h('select', { onchange: e => (s.provider = e.target.value) },
      h('option', { value: 'openai', selected: s.provider === 'openai' }, 'OpenAI（gpt-image）'), h('option', { value: 'gemini', selected: s.provider === 'gemini' }, 'Google Gemini（Nano Banana，有免費額度）'))),
    h('div', { class: 'section-title' }, 'OpenAI'),
    h('div', { class: 'field' }, h('label', {}, 'API Key（platform.openai.com → API keys）'), inp('openaiKey', 'sk-...', 'password')),
    h('div', { class: 'two-col' }, h('div', { class: 'field' }, h('label', {}, '圖像模型'), inp('openaiImageModel', 'gpt-image-1')), h('div', { class: 'field' }, h('label', {}, '視覺分析模型'), inp('openaiVisionModel', 'gpt-4o-mini'))),
    h('div', { class: 'section-title' }, 'Google Gemini'),
    h('div', { class: 'field' }, h('label', {}, 'API Key（aistudio.google.com → Get API key）'), inp('geminiKey', 'AIza...', 'password')),
    h('div', { class: 'two-col' }, h('div', { class: 'field' }, h('label', {}, '圖像模型'), inp('geminiImageModel', 'gemini-2.5-flash-image')), h('div', { class: 'field' }, h('label', {}, '視覺分析模型'), inp('geminiVisionModel', 'gemini-2.5-flash'))),
    h('p', { class: 'note' }, '模型名稱可依服務商最新型號修改。沒有金鑰也能用「複製提示詞＋下載參考圖」貼到 ChatGPT / Gemini 網頁版產圖。')
  ), { small: true, foot: [h('button', { class: 'btn primary', onclick: () => { saveSettings(s); m.close(); toast('已儲存設定'); } }, '儲存')] });
}

// ---------- 共用 API ----------
const b64 = dataUrl => dataUrl.split(',')[1];
const mime = dataUrl => dataUrl.slice(5, dataUrl.indexOf(';'));
async function dataUrlToBlob(u) { return (await fetch(u)).blob(); }

async function callVisionJSON(prompt, images) {
  const s = getSettings();
  const provider = s.provider === 'gemini' && s.geminiKey ? 'gemini' : s.openaiKey ? 'openai' : s.geminiKey ? 'gemini' : null;
  if (!provider) throw new Error('請先在 ⚙️ 設定填入 OpenAI 或 Gemini API 金鑰');
  if (provider === 'openai') {
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.openaiKey}` },
      body: JSON.stringify({ model: s.openaiVisionModel, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, ...images.map(u => ({ type: 'image_url', image_url: { url: u } }))] }] })
    });
    const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.statusText);
    return JSON.parse(j.choices[0].message.content);
  }
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${s.geminiVisionModel}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.geminiKey },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, ...images.map(u => ({ inline_data: { mime_type: mime(u), data: b64(u) } }))] }], generationConfig: { responseMimeType: 'application/json' } })
  });
  const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.statusText);
  return JSON.parse(j.candidates[0].content.parts.map(p => p.text || '').join(''));
}

export async function estimateRoomFromPhotos(photos) {
  const prompt = `You are a film/photo location scout. From these photos of one interior space, estimate the room's dimensions in meters and surfaces.
Use visual cues (doors ~2.0-2.1m tall, ceiling heights, outlets ~0.3m, tables ~0.75m, floor tiles) to scale.
Return JSON only: {"width": number (left-right as seen from the main/first photo), "depth": number, "height": number, "wallColor": "#rrggbb", "floorType": one of ["concrete","wood","tile","carpet","white","black","custom"], "floorColor": "#rrggbb", "notes": "繁體中文簡短說明：判斷依據、窗戶/光源位置、注意事項"}`;
  const r = await callVisionJSON(prompt, photos.slice(0, 6));
  const clamp = (v, a, b) => (typeof v === 'number' && isFinite(v) ? Math.max(a, Math.min(b, Math.round(v * 10) / 10)) : undefined);
  return { ...r, width: clamp(r.width, 2, 30), depth: clamp(r.depth, 2, 30), height: clamp(r.height, 2, 10) };
}

async function generateOpenAI(prompt, images, size) {
  const s = getSettings();
  if (!s.openaiKey) throw new Error('請先在 ⚙️ 設定填入 OpenAI API 金鑰');
  const fd = new FormData();
  fd.append('model', s.openaiImageModel);
  fd.append('prompt', prompt);
  fd.append('size', size);
  fd.append('quality', 'high');
  fd.append('n', '1');
  for (let i = 0; i < images.length; i++) fd.append('image[]', await dataUrlToBlob(images[i]), `ref${i}.png`);
  const r = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: `Bearer ${s.openaiKey}` }, body: fd });
  const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.statusText);
  const d = j.data?.[0];
  return d.b64_json ? `data:image/png;base64,${d.b64_json}` : d.url;
}

async function generateGemini(prompt, images, aspect) {
  const s = getSettings();
  if (!s.geminiKey) throw new Error('請先在 ⚙️ 設定填入 Gemini API 金鑰');
  const body = {
    contents: [{ parts: [{ text: prompt }, ...images.map(u => ({ inline_data: { mime_type: mime(u), data: b64(u) } }))] }],
    generationConfig: { responseModalities: ['IMAGE', 'TEXT'], imageConfig: { aspectRatio: aspect } }
  };
  let r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${s.geminiImageModel}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.geminiKey }, body: JSON.stringify(body) });
  let j = await r.json();
  if (!r.ok && /imageConfig|aspect/i.test(j.error?.message || '')) { // 舊模型不支援 imageConfig
    delete body.generationConfig.imageConfig;
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${s.geminiImageModel}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.geminiKey }, body: JSON.stringify(body) });
    j = await r.json();
  }
  if (!r.ok) throw new Error(j.error?.message || r.statusText);
  const part = j.candidates?.[0]?.content?.parts?.find(p => p.inlineData || p.inline_data);
  if (!part) throw new Error('模型沒有回傳圖片：' + (j.candidates?.[0]?.content?.parts?.map(p => p.text).join(' ') || j.candidates?.[0]?.finishReason || '未知原因'));
  const d = part.inlineData || part.inline_data;
  return `data:${d.mimeType || d.mime_type};base64,${d.data}`;
}

// ---------- 提示詞 ----------
function clock(az) {
  const side = az > 8 ? 'camera-right' : az < -8 ? 'camera-left' : 'on the camera axis';
  const a = Math.abs(az);
  const pos = a < 20 ? 'frontal' : a < 60 ? `${Math.round(a)}° to the ${side.replace('camera-', '')} (classic key position)` : a < 110 ? `${Math.round(a)}° to the side (side light)` : `${Math.round(a)}°, behind the subject (rim/back light)`;
  return { side, pos };
}

export function buildPrompt(extra = '') {
  const cam = app.activeCamera, p = cam.params;
  const m = meterReading();
  const room = app.room.params;
  const lights = app.entities.filter(e => e.type === 'light' && e.params.on);
  const lines = [];
  lines.push('Create a photorealistic professional photograph. The first attached image is a 3D previsualization (previz) of the exact set: keep the SAME camera angle, framing, lens perspective, subject pose and position, prop layout, and light directions. Replace the low-poly mannequin and simple geometry with real people, real materials and real textures. Do not add text, watermarks or extra people. Do not show lighting equipment unless it is inside the frame in the previz.');
  lines.push('');
  lines.push(`CAMERA: ${cam.describe()}. Focus on the subject's eyes at ${p.focusDist} m.`);
  const dof = depthOfField(p.focal, p.aperture, p.focusDist, cam.coc);
  lines.push(`Depth of field: ${dof.far === Infinity ? 'deep, background mostly sharp' : `about ${Math.round((dof.far - dof.near) * 100)} cm in focus; background ${p.aperture <= 2.8 ? 'softly blurred with creamy bokeh' : 'slightly soft'}`}. White balance ${p.wb}K.`);
  lines.push('');
  lines.push('LIGHTING (directions relative to the camera; reproduce these qualities faithfully):');
  const key = m?.rows?.filter(r => r.light || r.kind === 'own').sort((a, b) => b.lux - a.lux)[0];
  for (const l of lights) {
    const g = lightGeometry(l); if (!g) continue;
    const c = clock(g.az);
    const mod = l.modifier;
    const sz = l.output?.size ?? mod.size;
    const quality = l.fixture.sun ? 'hard directional sunlight with crisp shadows' : l.fixture.kind === 'tube' ? 'long thin LED tube, soft-edged linear highlight' : sz >= 0.8 ? 'large soft source, soft wrapping shadows with gradual falloff' : sz >= 0.45 ? 'medium soft source, soft-edged shadows' : mod.shape === 'spotlight' ? 'hard focused spot with a crisp-edged pool of light' : mod.shape === 'fresnel' ? 'focused fresnel beam, fairly hard shadows' : 'small hard source with defined shadows';
    const row = m?.rows?.find(r => r.light === l);
    const rel = row && key && row.lux > 0 ? (row === key ? 'KEY LIGHT' : `${Math.log2(row.lux / key.lux).toFixed(1)} stops relative to key`) : 'does not hit the face directly (background/accent)';
    const col = l.params.rgbMode ? `colored light, hue ${l.params.hue}° (${new THREE.Color().setHSL(l.params.hue / 360, l.params.sat, 0.5).getHexString()}), saturation ${Math.round(l.params.sat * 100)}%` : `${l.params.cct}K${l.params.cct < p.wb - 600 ? ' (renders warm/orange against the camera WB)' : l.params.cct > p.wb + 600 ? ' (renders cool/blue against the camera WB)' : ' (neutral)'}`;
    lines.push(`- ${l.name}: ${l.fixture.name} with ${l.fixture.sun ? 'no modifier' : mod.name.replace(/（.*?）/g, '')}${mod.shape === 'dome' ? (l.params.diffusion === 'none' ? ' (no diffusion, specular)' : '') + (l.params.grid ? ' + honeycomb grid' : '') : ''}; ${c.pos}, ${Math.round(g.elev)}° ${g.elev >= 0 ? 'above' : 'below'} eye level, ${g.dist.toFixed(1)} m from the face; ${quality}; ${col}; ${rel}.`);
  }
  for (const pr of app.entities.filter(e => e.type === 'prop' && e.bounce && e.bounceE > 5)) {
    const g = lightGeometry({ root: pr.root, getEmitter: null });
    if (g) lines.push(`- ${pr.describe()} bouncing fill light from ${clock(g.az).side}, ${g.dist.toFixed(1)} m away.`);
  }
  for (const pr of app.entities.filter(e => e.type === 'prop' && e.ownLight?.visible)) {
    const g = lightGeometry({ root: pr.root });
    const row = m?.rows?.find(r => r.bounce === pr && r.kind === 'own');
    const rel = row && key && row.lux > 0 ? (row === key ? 'this is the KEY LIGHT' : `${Math.log2(row.lux / key.lux).toFixed(1)} stops relative to key`) : '';
    if (pr.params.kind === 'window') {
      const pp = pr.params;
      lines.push(`- Natural window light: a ${pp.w}×${pp.h} m window${g ? ` ${clock(g.az).pos}, ${g.dist.toFixed(1)} m from the face` : ''}; soft diffused daylight (${pp.outdoorLux} lux outside, ${pp.cct}K${pp.cct > p.wb + 600 ? ', slightly cool' : pp.cct < p.wb - 600 ? ', warm' : ''}) with gradual falloff across the room${rel ? '; ' + rel : ''}.`);
    } else lines.push(`- Practical source visible in scene: ${pr.describe()}${g ? `, ${clock(g.az).pos}` : ''}${rel ? '; ' + rel : ''}.`);
  }
  if (m) lines.push(`Lighting ratio on the face about ${isFinite(m.ratio) ? m.ratio.toFixed(1) : 'very high'}:1 (${isFinite(m.ratio) ? Math.log2(m.ratio).toFixed(1) : '>4'} stops). Overall exposure: ${Math.abs(m.diff) < 0.4 ? 'correctly exposed' : m.diff > 0 ? `about ${m.diff.toFixed(1)} stops overexposed (bright, airy)` : `about ${(-m.diff).toFixed(1)} stops underexposed (dark, moody)`}. ${m.keySide ? '' : ''}`);
  lines.push(`Ambient bounce in the room: ${room.wallColor} walls, ${m && m.ambient < 15 ? 'very little fill, deep shadows' : 'moderate natural fill'}.`);
  lines.push('');
  const people = app.people;
  if (people.length) {
    lines.push('SUBJECT(S):');
    people.forEach((pp, i) => lines.push(`- ${pp.describe()}${pp.params.faceImage || pp.params.bodyImage ? ` (use attached reference photo${people.length > 1 ? ` #${i + 1}` : ''} for the person's identity, face and outfit)` : ''}.`));
  }
  const props = app.entities.filter(e => e.type === 'prop');
  lines.push('');
  lines.push(`SET: interior ${room.width}×${room.depth} m, ${room.height} m ceiling, ${room.cyc ? `${room.cycColor} seamless cyclorama` : `${room.wallColor} walls`}, ${room.floorType} floor.${props.length ? ' Props: ' + props.map(x => x.describe()).join(', ') + '.' : ''}${room.envPhotos?.length ? ' Match the location look in the attached location reference photos.' : ''}`);
  if (extra) { lines.push(''); lines.push('ADDITIONAL DIRECTION: ' + extra); }
  lines.push('');
  lines.push('Style: high-end professional photography, natural skin texture, accurate light falloff and shadow shapes exactly matching the described setup, realistic color science, no CGI look.');
  return lines.join('\n');
}

function sizeForAspect(a) {
  if (a > 1.2) return { openai: '1536x1024', gemini: a > 2 ? '21:9' : a > 1.6 ? '16:9' : '3:2' };
  if (a < 0.83) return { openai: '1024x1536', gemini: a < 0.6 ? '9:16' : a < 0.72 ? '2:3' : '4:5' };
  return { openai: '1024x1024', gemini: '1:1' };
}

// ---------- 視窗 ----------
export function openAIRender(A, refImage = null) {
  const cam = app.activeCamera;
  if (!cam) return toast('請先新增相機');
  const s = getSettings();
  const ref = refImage || app.preview.snapshot('image/png');
  const extraInp = h('textarea', { placeholder: '補充風格或想要的感覺（中英文皆可），例：時尚雜誌封面、低調奢華、膠片色調、微笑看鏡頭…', rows: 2 });
  const promptBox = h('textarea', { rows: 12, style: { fontFamily: 'ui-monospace, monospace', fontSize: '11.5px' } });
  promptBox.value = buildPrompt();
  extraInp.addEventListener('change', () => (promptBox.value = buildPrompt(extraInp.value)));
  const usePeople = h('input', { type: 'checkbox', checked: true });
  const useEnv = h('input', { type: 'checkbox', checked: !!app.room.params.envPhotos?.length });
  const provider = h('select', { style: { width: 'auto' } }, h('option', { value: 'openai', selected: s.provider === 'openai' }, 'OpenAI'), h('option', { value: 'gemini', selected: s.provider === 'gemini' }, 'Gemini'));
  const outBox = h('div', { class: 'render-out' }, h('div', { class: 'note', style: { padding: '20px', textAlign: 'center' } }, '成品會顯示在這裡'));
  const status = h('span', { class: 'grow' }, '');
  let result = null;

  const gatherImages = () => {
    const imgs = [ref];
    if (usePeople.checked) app.people.forEach(p => { if (p.params.faceImage) imgs.push(p.params.faceImage); if (p.params.bodyImage && p.params.bodyImage !== p.params.faceImage) imgs.push(p.params.bodyImage); });
    if (useEnv.checked) (app.room.params.envPhotos || []).slice(0, 3).forEach(u => imgs.push(u));
    return imgs.slice(0, 8);
  };

  const gen = async () => {
    const prov = provider.value;
    outBox.innerHTML = ''; outBox.append(h('div', { class: 'spinner' }));
    status.textContent = `🤖 ${prov === 'openai' ? 'OpenAI' : 'Gemini'} 生成中…（約 20–90 秒）`;
    try {
      const sz = sizeForAspect(cam.aspectValue);
      const url = prov === 'openai' ? await generateOpenAI(promptBox.value, gatherImages(), sz.openai) : await generateGemini(promptBox.value, gatherImages(), sz.gemini);
      result = url;
      outBox.innerHTML = ''; outBox.append(h('img', { src: url }));
      status.textContent = '✅ 完成';
    } catch (e) {
      outBox.innerHTML = ''; outBox.append(h('div', { style: { padding: '24px', color: '#ff9a9a', whiteSpace: 'pre-wrap' } }, '❌ ' + e.message + (/key|金鑰|auth/i.test(e.message) ? '\n\n請到 ⚙️ 設定確認 API 金鑰。' : '')));
      status.textContent = '失敗';
    }
  };

  modal('🤖 AI 寫實渲染', h('div', {},
    h('div', { class: 'two-col' },
      h('div', {}, h('div', { class: 'note' }, '參考圖（目前相機預覽' + (refImage ? '／光追渲染' : '') + '）'), h('div', { class: 'render-out', style: { minHeight: '180px' } }, h('img', { src: ref })),
        h('div', { class: 'field inline', style: { marginTop: '8px' } }, h('label', {}, '附上人物照片當參考'), usePeople),
        h('div', { class: 'field inline' }, h('label', {}, '附上環境照片當參考'), useEnv),
        h('div', { class: 'field' }, h('label', {}, '風格補充'), extraInp)),
      h('div', {}, h('div', { class: 'note' }, '成品'), outBox)),
    h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, '提示詞（自動依場景燈光/相機/人物產生，可修改）'), promptBox)
  ), {
    foot: [status,
      h('button', { class: 'btn', onclick: async () => { await navigator.clipboard.writeText(promptBox.value); toast('已複製提示詞，可貼到 ChatGPT / Gemini 並附上參考圖'); } }, '📋 複製提示詞'),
      h('button', { class: 'btn', onclick: () => download(ref, `previz-${Date.now()}.png`) }, '⬇︎ 參考圖'),
      h('button', { class: 'btn', onclick: () => result ? download(result, `AI渲染-${Date.now()}.png`) : toast('尚未生成') }, '⬇︎ 成品'),
      provider,
      h('button', { class: 'btn primary', onclick: gen }, '🚀 生成')]
  });
}
