// 器材資料庫：名稱對應 SAT 影音組器材租借系統 (sat-equipment-system.vercel.app)
// 光度數值為依原廠公開規格整理之「約略值」（1m 照度，標準 55° 反射罩），用於模擬比例與曝光估算。

export const FIXTURES = {
  'aputure-600d': {
    name: 'Aputure 600D', inRental: true, kind: 'cob', mount: 'bowens',
    watts: 600, lux1m: 83000, cct: [5600, 5600], rgb: false,
    note: '大功率日光 COB，常做主光打進大柔光罩或穿透窗光'
  },
  'aputure-300c': {
    name: 'Aputure 300c', inRental: true, kind: 'cob', mount: 'bowens',
    watts: 350, lux1m: 22000, cct: [2300, 10000], rgb: true,
    note: '全彩 RGBWW，可做色光、氛圍光'
  },
  'aputure-120d2': {
    name: 'Aputure 120d II', inRental: true, kind: 'cob', mount: 'bowens',
    watts: 180, lux1m: 18000, cct: [5500, 5500], rgb: false,
    note: '中功率日光，常做補光/輪廓光'
  },
  'amaran-200x': {
    name: 'Amaran 200x Halo', inRental: true, kind: 'cob', mount: 'bowens',
    watts: 200, lux1m: 12000, cct: [2700, 6500], rgb: false,
    note: '雙色溫 COB'
  },
  'aputure-80c': {
    name: 'Aputure 80c', inRental: true, kind: 'cob', mount: 'bowens',
    watts: 80, lux1m: 6500, cct: [2300, 10000], rgb: true,
    note: '小型全彩 COB'
  },
  'aputure-20mini': {
    name: 'Aputure 20mini', inRental: true, kind: 'cob', mount: 'mini',
    watts: 20, lux1m: 2000, cct: [2700, 6500], rgb: false,
    note: '小型 COB，點綴、髮光'
  },
  'aputure-mc': {
    name: 'Aputure MC 方塊燈', inRental: true, kind: 'panel', mount: 'none',
    watts: 5, lux1m: 120, cct: [3200, 6500], rgb: true, beam: 120,
    note: '口袋 RGB 小燈，藏在場景裡做實用光、眼神光'
  },
  'b7c': {
    name: 'B7C 小燈泡', inRental: true, kind: 'bulb', mount: 'none',
    watts: 7, lux1m: 64, cct: [2000, 10000], rgb: true, omni: true,
    note: 'E26 全彩燈泡，放進檯燈做實用光'
  },
  'godox-tt685s': {
    name: 'Godox TT685S 閃燈', inRental: true, kind: 'flash', mount: 'none',
    gn: 60, cct: [5600, 5600], rgb: false, flash: true,
    note: '機頂閃燈 GN60(ISO100, 200mm)，同步速度上限約 1/250'
  },
  // 通用（非租借清單內，方便規劃）
  'amaran-pt4c': {
    name: 'Amaran PT4c 燈棒 120cm（通用）', inRental: false, kind: 'tube', mount: 'none', tubeLen: 1.2,
    watts: 50, lux1m: 1500, cct: [2500, 7500], rgb: true, beam: 160,
    note: '全彩燈棒，做輪廓光、背景色光、入鏡造型燈；可直立或橫放'
  },
  'amaran-pt2c': {
    name: 'Amaran PT2c 燈棒 60cm（通用）', inRental: false, kind: 'tube', mount: 'none', tubeLen: 0.6,
    watts: 25, lux1m: 750, cct: [2500, 7500], rgb: true, beam: 160,
    note: '短燈棒，藏在場景裡做色光點綴'
  },
  'generic-strobe': {
    name: '棚燈閃光燈 600Ws（通用）', inRental: false, kind: 'flash', mount: 'bowens',
    gn: 87, cct: [5600, 5600], rgb: false, flash: true, studio: true,
    note: '例如 Godox AD600 類棚燈，GN87 標準罩'
  },
  'generic-sun': {
    name: '日光／太陽（通用）', inRental: false, kind: 'sun', mount: 'none',
    sunLux: 30000, cct: [5600, 5600], rgb: false, sun: true,
    note: '平行光模擬戶外直射陽光，晴天約 50,000–100,000 lux'
  }
};

// 控光配件
// eff：光效率(相對標準罩)；beam：光束角(°)；size：發光面直徑(m)，影響陰影軟硬
export const MODIFIERS = {
  'reflector': { name: '標準反射罩 55°', beam: 55, eff: 1.0, size: 0.18, mounts: ['bowens', 'mini'], shape: 'reflector' },
  'bare': { name: '裸燈（無罩）', beam: 110, eff: 0.75, size: 0.06, mounts: ['bowens', 'mini'], shape: 'bare' },
  'spotlight': { name: 'Aputure Spotlight 投影鏡', beam: 26, beamOptions: [19, 26, 36], eff: 0.32, size: 0.02, mounts: ['bowens'], shape: 'spotlight', inRental: true, note: '可插葉片/Gobo 做硬邊投影' },
  'fresnel': { name: 'Aputure CF4 菲涅耳', beam: 30, beamRange: [15, 45], eff: 0.85, size: 0.1, mounts: ['bowens', 'mini'], shape: 'fresnel', inRental: true },
  'barndoor': { name: 'Aputure 四頁遮片', beam: 45, intensityBeam: 55, eff: 0.95, size: 0.18, mounts: ['bowens'], shape: 'barndoor', inRental: true },
  'dome-l': { name: 'Aputure 大 Lightdome（約 89cm）', beam: 120, eff: 0.45, size: 0.89, mounts: ['bowens'], shape: 'dome', depth: 0.6, grid: { beam: 40, eff: 0.33 }, inRental: true },
  'dome-s': { name: 'Aputure 小 Lightdome（約 55cm）', beam: 115, eff: 0.5, size: 0.55, mounts: ['bowens'], shape: 'dome', depth: 0.38, grid: { beam: 40, eff: 0.38 }, inRental: true },
  'lantern': { name: '燈籠罩（約 65cm）', beam: 360, eff: 0.5, size: 0.65, mounts: ['bowens'], shape: 'lantern', inRental: true, note: '360° 發散柔光，適合多人/頂光' },
  'umbrella-w': { name: '白色柔光傘 105cm（通用）', beam: 140, eff: 0.4, size: 1.05, mounts: ['bowens'], shape: 'umbrella' },
  'strip': { name: '長條柔光箱 30×120cm（通用）', beam: 100, eff: 0.4, size: 0.6, mounts: ['bowens'], shape: 'strip' },
  'flash-head': { name: '閃燈燈頭（變焦）', beam: 60, eff: 1, size: 0.07, mounts: ['flashhead'], shape: 'flash' },
  'none': { name: '（燈體本身）', beam: 120, eff: 1, size: 0.08, mounts: ['none'], shape: 'none' }
};

export function modifiersFor(fixtureId) {
  const f = FIXTURES[fixtureId];
  if (!f) return [];
  if (f.flash && !f.studio) return ['flash-head'];
  if (f.mount === 'none') return ['none'];
  return Object.keys(MODIFIERS).filter(k => MODIFIERS[k].mounts.includes(f.mount));
}

// 燈架
export const STANDS = {
  light: { name: '黑腳（燈架）', inRental: true, maxH: 3.0 },
  cstand: { name: 'Kupo C-Stand', inRental: true, maxH: 3.3 },
  low: { name: '矮腳／地燈座', inRental: false, maxH: 0.6 },
  none: { name: '不用燈架（手持／吊掛／放地上）', inRental: false, maxH: 99 }
};
// Lightdome 柔光布
export const DIFFUSION = {
  double: { name: '內＋外層柔光布（最柔）', eff: 1, sizeK: 1, beamK: 1 },
  outer: { name: '只有外層柔光布', eff: 1.3, sizeK: 1, beamK: 0.95 },
  none: { name: '不加柔光布（銀色反射，較硬）', eff: 2.1, sizeK: 0.35, beamK: 0.7 }
};

// 閃燈 GN 隨變焦（TT685 類，ISO100，m）
export const FLASH_GN_ZOOM = [[24, 28], [35, 36], [50, 42], [85, 50], [105, 54], [200, 60]];

export const CAMERA_BODIES = {
  'sony-a7s3': { name: 'Sony A7S III', inRental: true, sensor: [35.6, 23.8], iso: [80, 102400], sync: 1 / 250, crop: 1 },
  'sony-fx3': { name: 'Sony FX3', inRental: true, sensor: [35.6, 23.8], iso: [80, 102400], sync: 1 / 250, crop: 1 },
  'sony-a6400': { name: 'Sony A6400', inRental: true, sensor: [23.5, 15.6], iso: [100, 32000], sync: 1 / 160, crop: 1.53 },
  'ff-generic': { name: '全片幅（通用）', inRental: false, sensor: [36, 24], iso: [50, 51200], sync: 1 / 250, crop: 1 },
  'gfx': { name: '中片幅 44×33（通用）', inRental: false, sensor: [43.8, 32.9], iso: [80, 12800], sync: 1 / 125, crop: 0.79 },
  'm43': { name: 'M4/3（通用）', inRental: false, sensor: [17.3, 13], iso: [200, 25600], sync: 1 / 250, crop: 2 }
};

// maxF 可為函式 (焦段 -> 最大光圈)
export const LENSES = {
  'tamron-35-150': { name: 'Tamron 35-150mm F2-2.8', inRental: true, zoom: [35, 150], maxF: f => f <= 35 ? 2 : f >= 150 ? 2.8 : (f < 50 ? 2.2 : f < 80 ? 2.5 : 2.8), minF: 16, mfd: 0.33 },
  'sony-18-105': { name: 'Sony 18-105mm F4', inRental: true, zoom: [18, 105], maxF: () => 4, minF: 22, mfd: 0.45 },
  'sony-90-macro': { name: 'Sony 90mm F2.8 Macro', inRental: true, zoom: [90, 90], maxF: () => 2.8, minF: 22, mfd: 0.28 },
  'tamron-28-75': { name: 'Tamron 28-75mm F2.8 G2', zoom: [28, 75], maxF: () => 2.8, minF: 22, mfd: 0.18 },
  'p24': { name: '24mm F1.4（通用）', zoom: [24, 24], maxF: () => 1.4, minF: 16, mfd: 0.24 },
  'p35': { name: '35mm F1.4（通用）', zoom: [35, 35], maxF: () => 1.4, minF: 16, mfd: 0.27 },
  'p50': { name: '50mm F1.2（通用）', zoom: [50, 50], maxF: () => 1.2, minF: 16, mfd: 0.4 },
  'p85': { name: '85mm F1.4（通用）', zoom: [85, 85], maxF: () => 1.4, minF: 16, mfd: 0.8 },
  'p135': { name: '135mm F1.8（通用）', zoom: [135, 135], maxF: () => 1.8, minF: 22, mfd: 0.7 },
  'z16-35': { name: '16-35mm F2.8（通用）', zoom: [16, 35], maxF: () => 2.8, minF: 22, mfd: 0.28 },
  'z24-70': { name: '24-70mm F2.8（通用）', zoom: [24, 70], maxF: () => 2.8, minF: 22, mfd: 0.38 },
  'z70-200': { name: '70-200mm F2.8（通用）', zoom: [70, 200], maxF: () => 2.8, minF: 22, mfd: 0.96 }
};

export const F_STOPS = [1, 1.2, 1.4, 1.8, 2, 2.2, 2.5, 2.8, 3.2, 3.5, 4, 4.5, 5, 5.6, 6.3, 7.1, 8, 9, 10, 11, 13, 14, 16, 18, 20, 22];
export const SHUTTERS = [1 / 8000, 1 / 4000, 1 / 2000, 1 / 1000, 1 / 500, 1 / 250, 1 / 200, 1 / 160, 1 / 125, 1 / 100, 1 / 60, 1 / 50, 1 / 30, 1 / 25, 1 / 15, 1 / 8, 1 / 4, 1 / 2, 1];
export const ISOS = [50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 12800, 25600, 51200, 102400];
export const ASPECTS = { '3:2': 3 / 2, '16:9': 16 / 9, '4:5': 4 / 5, '2:3': 2 / 3, '1:1': 1, '9:16': 9 / 16, '2.39:1': 2.39 };

export function shutterLabel(t) {
  if (t >= 1) return `${t}s`;
  return `1/${Math.round(1 / t)}`;
}

// 道具目錄
export const PROP_TYPES = {
  backdrop: { name: '無縫背景紙＋架', group: '背景', icon: '🖼️' },
  vflat: { name: 'V-Flat 白/黑板', group: '控光', icon: '📐' },
  reflector: { name: '反光板', group: '控光', icon: '🌕', inRental: true },
  flag: { name: '旗板（黑旗）', group: '控光', icon: '⬛', inRental: true },
  blackcloth: { name: '黑布（負補光）', group: '控光', icon: '🏴', inRental: true },
  applebox: { name: '蘋果箱', group: '片場', icon: '📦', inRental: true },
  cstand: { name: 'C-Stand 燈架', group: '片場', icon: '🦯', inRental: true },
  chair: { name: '椅子', group: '家具', icon: '🪑' },
  stool: { name: '高腳凳', group: '家具', icon: '🍸' },
  table: { name: '桌子', group: '家具', icon: '🟫' },
  sofa: { name: '沙發', group: '家具', icon: '🛋️' },
  shelf: { name: '書櫃', group: '家具', icon: '📚' },
  plant: { name: '盆栽', group: '佈置', icon: '🪴' },
  rug: { name: '地毯', group: '佈置', icon: '🟪' },
  floorlamp: { name: '落地燈（實用光）', group: '佈置', icon: '🛋' },
  window: { name: '窗戶（含窗光）', group: '建築', icon: '🪟' },
  door: { name: '門', group: '建築', icon: '🚪' },
  box: { name: '方塊', group: '基本形', icon: '◼️' },
  cylinder: { name: '圓柱', group: '基本形', icon: '⬤' },
  sphere: { name: '球體', group: '基本形', icon: '⚪' },
  image: { name: '圖片看板（上傳）', group: '上傳', icon: '🖼' },
  model: { name: '3D 模型 GLB（上傳）', group: '上傳', icon: '🧊' }
};
