// 經典佈光範本
const R2D = 180 / Math.PI;

function aim(pos, target) {
  const v = [target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]];
  const yaw = Math.atan2(v[0], v[2]);
  const tilt = Math.atan2(-v[1], Math.hypot(v[0], v[2])) * R2D;
  return { r: [0, yaw, 0], tilt: Math.round(tilt * 10) / 10 };
}

function light(name, pos, target, params) {
  const a = aim(pos, target);
  return { type: 'light', name, params: { ...params, tilt: a.tilt }, transform: { p: pos, r: a.r } };
}
function camera(name, pos, target, params, id = 'cam1') {
  const a = aim(pos, target);
  return { type: 'camera', id, name, params: { tilt: a.tilt, ...params }, transform: { p: pos, r: a.r } };
}
function prop(kind, pos, rotY = 0, params = {}, name) {
  return { type: 'prop', name, params: { kind, ...params }, transform: { p: pos, r: [0, rotY, 0] } };
}
function person(pos, rotY, params) {
  return { type: 'person', name: '模特兒', params, transform: { p: pos, r: [0, rotY, 0] } };
}
const FACE = [0, 1.53, 0];

export const PRESETS = [
  {
    id: 'rembrandt', name: '林布蘭光人像',
    desc: '大柔光罩 45° 側上方主光＋白反光板補光，灰背景',
    build: () => ({
      room: { width: 6, depth: 7, height: 3.4, wallColor: '#3a3a3c', floorType: 'concrete', floorColor: '#4a4a4a' },
      activeCameraId: 'cam1',
      entities: [
        prop('backdrop', [0, 0, -1.9], 0, { color: '#6d6f73', w: 2.72, h: 2.7, d: 2.4 }, '灰色背景紙'),
        person([0, 0, 0], 0, { pose: 'contra', top: 'longsleeve', topColor: '#1f2328', bottomColor: '#202020', hair: 'long' }),
        light('主光 300c＋大Lightdome', [-1.45, 2.25, 1.3], FACE, { fixture: 'aputure-300c', modifier: 'dome-l', dimmer: 42, cct: 5600 }),
        prop('reflector', [1.0, 1.25, 0.75], -2.2, { surface: 'white', w: 1.1 }, '白色反光板（補光）'),
        light('髮光 80c', [0.9, 2.6, -1.2], [0, 1.6, 0], { fixture: 'aputure-80c', modifier: 'barndoor', dimmer: 25, cct: 5600 }),
        camera('主機位', [0, 1.5, 3.2], [0, 1.45, 0], { body: 'sony-a7s3', lens: 'tamron-35-150', focal: 85, aperture: 2.8, shutter: 1 / 125, iso: 640, wb: 5600, aspect: '4:5' })
      ]
    })
  },
  {
    id: 'butterfly', name: '蝴蝶光（美妝）',
    desc: '主光在鏡頭正上方俯打，下方銀反光板，白背景',
    build: () => ({
      room: { width: 6, depth: 7, height: 3.5, wallColor: '#f0f0f0', floorType: 'white', cyc: false },
      activeCameraId: 'cam1',
      entities: [
        prop('backdrop', [0, 0, -1.8], 0, { color: '#f2f2f2' }, '白色背景紙'),
        person([0, 0, 0], 0, { pose: 'sitChair', seatHeight: 0.6, top: 'tank', topColor: '#d9c7b8', bottom: 'pants', bottomColor: '#222', hair: 'bun' }),
        prop('stool', [0, 0, -0.08], 0, { h: 0.6 }, '高腳凳'),
        light('主光 600D＋小Lightdome', [0, 2.4, 1.2], [0, 1.2, 0], { fixture: 'aputure-600d', modifier: 'dome-s', dimmer: 35 }),
        prop('reflector', [0, 0.75, 0.55], Math.PI, { surface: 'silver', w: 0.8 }, '銀色反光板'),
        light('背景光 120d', [0.6, 0.4, -1.1], [0, 1.0, -1.8], { fixture: 'aputure-120d2', modifier: 'reflector', dimmer: 30 }),
        camera('主機位', [0, 1.15, 2.4], [0, 1.1, 0], { body: 'sony-a7s3', lens: 'sony-90-macro', focal: 90, aperture: 4, shutter: 1 / 125, iso: 800, wb: 5600, aspect: '4:5' })
      ]
    })
  },
  {
    id: 'interview', name: '三點布光訪談',
    desc: '坐姿訪談：主光、補光、輪廓光＋暖色實用燈背景',
    build: () => ({
      room: { width: 6.5, depth: 7, height: 3.0, wallColor: '#5a5f66', floorType: 'wood' },
      activeCameraId: 'cam1',
      entities: [
        person([0, 0, 0], 0.45, { pose: 'sitChair', gender: 'male', top: 'suit', topColor: '#2b3440', bottomColor: '#1d1f22', hair: 'short', headYaw: -20 }),
        prop('chair', [0, 0, -0.08], 0.45, {}, '椅子'),
        prop('shelf', [-1.6, 0, -2.6], 0.2, {}, '書櫃'),
        prop('plant', [1.3, 0, -2.4], 0, {}, '盆栽'),
        prop('floorlamp', [0.6, 0, -2.6], 0, { lampCct: 2700, lampLux: 80 }, '落地燈（B7C）'),
        light('主光 300c＋大Lightdome', [-1.6, 1.9, 1.1], [0, 1.15, 0], { fixture: 'aputure-300c', modifier: 'dome-l', dimmer: 30, grid: true }),
        light('補光 120d＋小Lightdome', [1.6, 1.4, 1.6], [0, 1.15, 0], { fixture: 'aputure-120d2', modifier: 'dome-s', dimmer: 12 }),
        light('輪廓光 80c＋菲涅耳', [1.3, 2.2, -1.3], [0, 1.25, 0], { fixture: 'aputure-80c', modifier: 'fresnel', beam: 25, dimmer: 35, cct: 4300 }),
        light('背景重點 MC', [-1.1, 0.3, -2.3], [-1.6, 1.0, -2.6], { fixture: 'aputure-mc', modifier: 'none', rgbMode: true, hue: 210, sat: 0.8, dimmer: 100 }),
        camera('A 機', [0.55, 1.15, 2.6], [0, 1.15, 0], { body: 'sony-fx3', lens: 'tamron-35-150', focal: 60, aperture: 2.8, shutter: 1 / 50, iso: 400, wb: 5200, aspect: '16:9' })
      ]
    })
  },
  {
    id: 'window', name: '窗光人像',
    desc: '左側大窗散射光約 60° 側光＋右側白色 V-Flat 補光',
    build: () => ({
      room: { width: 5, depth: 6, height: 3.0, wallColor: '#e8e3da', floorType: 'wood' },
      activeCameraId: 'cam1',
      entities: [
        prop('window', [-2.47, 1.6, 0.8], Math.PI / 2, { w: 1.8, h: 2.0, outdoorLux: 6000, cct: 6500 }, '大窗戶'),
        person([-1.0, 0, 0.3], -0.25, { pose: 'contra', top: 'dress', topColor: '#5b6f7d', hair: 'long', headYaw: -12 }),
        prop('vflat', [0.0, 0, 0.3], -1.45, { side: 'white' }, 'V-Flat 白面'),
        prop('plant', [-1.9, 0, -2.3], 0, {}, '盆栽'),
        camera('主機位', [-1.6, 1.45, 2.6], [-1.0, 1.4, 0.3], { body: 'sony-a7s3', lens: 'p50', focal: 50, aperture: 2, shutter: 1 / 400, iso: 200, wb: 6000, aspect: '2:3' })
      ]
    })
  },
  {
    id: 'empty', name: '白棚（預設）',
    desc: '白色無影牆＋一台相機＋一位模特兒',
    build: () => ({
      room: { width: 8, depth: 9, height: 4, wallColor: '#dcdcdc', floorType: 'white', cyc: true, cycColor: '#f2f2f2' },
      activeCameraId: 'cam1',
      entities: [
        person([0, 0, -1.5], 0, { pose: 'stand' }),
        camera('主機位', [0, 1.4, 2.5], [0, 1.2, -1.5], { body: 'sony-a7s3', lens: 'tamron-35-150', focal: 70, aperture: 4, shutter: 1 / 125, iso: 400, aspect: '16:9' })
      ]
    })
  }
];
