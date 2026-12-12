import * as THREE from 'three';
import { MODIFIERS, FLASH_GN_ZOOM, DIFFUSION } from '../data/gear.js';

// ---------- 色溫 ----------
// Tanner Helland 近似，回傳 sRGB 0-1
function kelvinToSRGB(k) {
  const t = Math.max(1000, Math.min(40000, k)) / 100;
  let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); }
  if (t >= 66) b = 255; else if (t <= 19) b = 0; else b = 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = v => Math.max(0, Math.min(255, v)) / 255;
  return [c(r), c(g), c(b)];
}

const srgbToLinear = v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

export function kelvinToLinear(k) {
  return kelvinToSRGB(k).map(srgbToLinear);
}

const luma = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** 燈光顏色（已做相機白平衡校正、亮度正規化 = 1 luminance）*/
export function lightColor({ cct = 5600, tint = 0, rgbMode = false, hue = 0, sat = 1 }, cameraWB = 5600) {
  let c;
  if (rgbMode) {
    const col = new THREE.Color().setHSL(hue / 360, Math.min(1, sat), 0.5);
    c = [col.r, col.g, col.b];
  } else {
    c = kelvinToLinear(cct);
    // tint: + 綠 / - 洋紅  (-1..1)
    c[1] *= 1 + tint * 0.18;
  }
  const wb = kelvinToLinear(cameraWB);
  const wbl = luma(wb);
  c = [c[0] / (wb[0] / wbl), c[1] / (wb[1] / wbl), c[2] / (wb[2] / wbl)];
  const l = luma(c) || 1;
  return new THREE.Color(c[0] / l, c[1] / l, c[2] / l);
}

export function kelvinCss(k) {
  const c = kelvinToSRGB(k);
  return `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
}

// ---------- 光度 ----------
export const solidAngle = beamDeg => (beamDeg >= 360 ? 4 * Math.PI : 2 * Math.PI * (1 - Math.cos(THREE.MathUtils.degToRad(beamDeg) / 2)));

export function flashGN(gn200, zoomMM) {
  // 以 TT685 曲線比例化
  const tbl = FLASH_GN_ZOOM;
  let g = tbl[tbl.length - 1][1];
  for (let i = 0; i < tbl.length - 1; i++) {
    if (zoomMM <= tbl[0][0]) { g = tbl[0][1]; break; }
    if (zoomMM >= tbl[i][0] && zoomMM <= tbl[i + 1][0]) {
      const a = (zoomMM - tbl[i][0]) / (tbl[i + 1][0] - tbl[i][0]);
      g = tbl[i][1] + a * (tbl[i + 1][1] - tbl[i][1]);
      break;
    }
  }
  return g * (gn200 / 60);
}

/**
 * 計算燈具光強度（燭光 cd），與光束角
 * flash 燈換算為「在目前快門下等效的連續光」：E·t = GN²·C/S(=2.5·GN² lux·s @1m, ISO100)
 */
export function computeLightOutput(fixture, p, shutter = 1 / 125) {
  const mod = MODIFIERS[p.modifier] || MODIFIERS.reflector;
  let beam = mod.beam;
  let eff = mod.eff;
  if (mod.beamOptions || mod.beamRange) beam = p.beam || mod.beam;
  // 決定中心光強時使用的光束角：網格/四頁只「切掉」離軸光，不會讓中心變亮
  let intensityBeam = mod.intensityBeam ?? beam;
  let gridLoss = 1;
  let size = mod.size;
  // Lightdome 柔光布：拿掉柔光布 → 更亮、發光面變小（光變硬）
  if (mod.shape === 'dome') {
    const df = DIFFUSION[p.diffusion] || DIFFUSION.double;
    eff *= df.eff; size *= df.sizeK; beam *= df.beamK; intensityBeam *= df.beamK;
  }
  if (fixture.kind === 'tube') size = fixture.tubeLen * 0.5;
  if (p.grid && mod.grid) { beam = mod.grid.beam; gridLoss = 0.8; }
  if (fixture.beam && mod.shape === 'none') beam = fixture.beam;
  if (fixture.omni) beam = 360;
  const dim = Math.max(0, Math.min(1, (p.dimmer ?? 100) / 100));
  let cd;
  if (fixture.flash) {
    const powerFrac = Math.pow(2, -(p.flashStop ?? 0)); // 0 = 1/1, 7 = 1/128
    let gn;
    if (fixture.studio) {
      gn = fixture.gn;
      const e1 = gn * gn * 2.5 * powerFrac; // lux·s @1m 標準罩
      cd = (e1 / shutter) * eff * solidAngle(55) / solidAngle(intensityBeam) * gridLoss;
    } else {
      const zoom = p.zoom || 35;
      gn = flashGN(fixture.gn, zoom);
      beam = Math.min(100, 2 * THREE.MathUtils.radToDeg(Math.atan(21 / zoom)) * 1.15);
      cd = gn * gn * 2.5 * powerFrac / shutter;
    }
    return { cd, beam, size, eff };
  }
  if (fixture.sun) {
    return { lux: (p.sunLux ?? fixture.sunLux) * dim, beam: 0, size: 0 };
  }
  const base = fixture.lux1m; // 1m 照度 (55°)
  if (beam >= 360) cd = base * eff * solidAngle(55) / (4 * Math.PI);
  else if (fixture.omni) cd = base;
  else if (mod.shape === 'none') cd = base;
  else cd = base * eff * solidAngle(55) / solidAngle(intensityBeam) * gridLoss;
  // RGB 飽和色會掉亮度
  if (p.rgbMode) cd *= 0.55 + 0.45 * (1 - (p.sat ?? 1));
  return { cd: cd * dim, beam, size, eff };
}

// ---------- 曝光 ----------
export const EV100 = (N, t, iso) => Math.log2((N * N) / t * 100 / iso);

/** 讓「入射式測光正確曝光」把 18% 灰映射到線性 0.18 的曝光倍率 */
export function exposureScale(N, t, iso, ndStops = 0) {
  return (Math.PI * t * iso) / (250 * N * N) * Math.pow(2, -ndStops);
}

/** 入射測光：給照度回傳建議光圈 */
export function incidentFStop(lux, t, iso) {
  return Math.sqrt(Math.max(lux, 1e-6) * t * iso / 250);
}

export function fStopLabel(N) {
  return 'f/' + (N >= 10 ? N.toFixed(0) : N.toFixed(1));
}

/** 景深 (公尺) */
export function depthOfField(focalMM, N, focusM, cocMM) {
  const f = focalMM / 1000, c = cocMM / 1000, s = Math.max(focusM, f * 1.01);
  const H = (f * f) / (N * c) + f;
  const near = (s * (H - f)) / (H + s - 2 * f);
  const far = s >= H ? Infinity : (s * (H - f)) / (H - s);
  return { near, far, H };
}

export function lensFovV(focalMM, sensorW, sensorH, aspect) {
  // 依畫面比例裁切感光元件
  const sensorAspect = sensorW / sensorH;
  let w = sensorW, h = sensorH;
  if (aspect > sensorAspect) h = sensorW / aspect; else w = sensorH * aspect;
  return { fov: 2 * THREE.MathUtils.radToDeg(Math.atan(h / 2 / focalMM)), w, h };
}

export function round(v, d = 1) { const m = Math.pow(10, d); return Math.round(v * m) / m; }
