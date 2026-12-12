import * as THREE from 'three';
import { app } from './core/app.js';
import { exposureScale } from './utils/photo.js';

const quadVS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

const dofFS = `
#include <packing>
varying vec2 vUv;
uniform sampler2D tColor; uniform sampler2D tDepth;
uniform float cameraNear, cameraFar, focusDist, cocScale, maxCoc, enabled;
uniform vec2 resolution;
float viewDepth(vec2 uv){ float d = texture2D(tDepth, uv).x; return -perspectiveDepthToViewZ(d, cameraNear, cameraFar); }
float coc(float z){ return min(maxCoc, cocScale * abs(z - focusDist) / max(z, 0.001)); }
void main(){
  vec4 base = texture2D(tColor, vUv);
  if (enabled < 0.5) { gl_FragColor = base; return; }
  float z0 = viewDepth(vUv);
  float c0 = coc(z0);
  vec3 acc = base.rgb; float wsum = 1.0;
  const int N = 64;
  float maxR = maxCoc;
  for (int i = 1; i < N; i++) {
    float fi = float(i);
    float r = sqrt(fi / float(N)) * maxR;
    float a = fi * 2.39996323;
    vec2 off = vec2(cos(a), sin(a)) * r / resolution;
    vec2 uv = vUv + off;
    float z = viewDepth(uv);
    float c = coc(z);
    // 前景可蓋到背景；背景只在自身 CoC 範圍內貢獻
    float cc = z < z0 ? c : min(c, c0);
    float w = smoothstep(r - 1.5, r + 0.5, cc);
    acc += texture2D(tColor, uv).rgb * w; wsum += w;
  }
  gl_FragColor = vec4(acc / wsum, 1.0);
}`;

const outFS = `
varying vec2 vUv;
uniform sampler2D tColor; uniform float exposure; uniform int mode; uniform float showGrid; uniform vec2 resolution; uniform float time;
vec3 falseColor(float ire){
  if (ire < 0.025) return vec3(0.35,0.0,0.55);      // 死黑 紫
  if (ire < 0.10) return vec3(0.0,0.25,0.9);        // 暗部 藍
  if (ire < 0.20) return vec3(0.15,0.55,0.95);
  if (ire < 0.38) return vec3(0.35);               // 灰
  if (ire < 0.46) return vec3(0.15,0.75,0.3);       // 18% 灰 綠
  if (ire < 0.52) return vec3(0.6);
  if (ire < 0.60) return vec3(1.0,0.55,0.75);       // 膚色 粉
  if (ire < 0.75) return vec3(0.75);
  if (ire < 0.93) return vec3(1.0,0.85,0.0);        // 亮部 黃
  if (ire < 0.99) return vec3(1.0,0.5,0.0);
  return vec3(1.0,0.0,0.0);                         // 過曝 紅
}
void main(){
  vec4 c = texture2D(tColor, vUv);
  gl_FragColor = vec4(c.rgb * exposure, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float ire = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  if (mode == 1) gl_FragColor.rgb = mix(vec3(ire), falseColor(ire), 0.85);
  if (mode == 2) {
    float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y + time * 20.0) / 8.0));
    if (ire > 0.95) gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(stripe), 0.85);
  }
  if (showGrid > 0.5) {
    vec2 px = 1.0 / resolution;
    float g = 0.0;
    for (int i = 1; i < 3; i++) { float t = float(i) / 3.0; g += 1.0 - smoothstep(0.0, px.x * 1.2, abs(vUv.x - t)); g += 1.0 - smoothstep(0.0, px.y * 1.2, abs(vUv.y - t)); }
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), clamp(g, 0.0, 1.0) * 0.35);
  }
}`;

export class Preview {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.mode = 0; // 0 正常 1 假色 2 斑馬紋
    this.showGrid = true;
    this.dof = true;
    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.dofMat = new THREE.ShaderMaterial({
      vertexShader: quadVS, fragmentShader: dofFS,
      uniforms: { tColor: { value: null }, tDepth: { value: null }, cameraNear: { value: 0.03 }, cameraFar: { value: 100 }, focusDist: { value: 2 }, cocScale: { value: 0 }, maxCoc: { value: 20 }, enabled: { value: 1 }, resolution: { value: new THREE.Vector2() } },
      depthTest: false, depthWrite: false
    });
    this.outMat = new THREE.ShaderMaterial({
      vertexShader: quadVS, fragmentShader: outFS,
      uniforms: { tColor: { value: null }, exposure: { value: 1 }, mode: { value: 0 }, showGrid: { value: 1 }, resolution: { value: new THREE.Vector2() }, time: { value: 0 } },
      depthTest: false, depthWrite: false, toneMapped: true
    });
    this.quad = new THREE.Mesh(this.quadGeo, this.dofMat);
    this.quadScene = new THREE.Scene(); this.quadScene.add(this.quad);
    this.histCanvas = document.createElement('canvas'); this.histCanvas.width = 128; this.histCanvas.height = 80;
    this.histCtx = this.histCanvas.getContext('2d', { willReadFrequently: true });
    this.frame = 0;
    this.size = new THREE.Vector2();
  }

  ensureTargets(w, h) {
    if (this.sceneRT && this.sceneRT.width === w && this.sceneRT.height === h) return;
    this.sceneRT?.dispose(); this.dofRT?.dispose();
    const depth = new THREE.DepthTexture(w, h); depth.type = THREE.UnsignedIntType;
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: depth, samples: 4 });
    this.dofRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
  }

  resize(w, h) {
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
  }

  render(scene, camEntity, prepare, restore) {
    if (!camEntity) return;
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    const w = this.size.x, h = this.size.y;
    if (!w || !h) return;
    this.ensureTargets(w, h);
    const cam = camEntity.cam;
    const p = camEntity.params;
    camEntity.root.updateMatrixWorld(true);

    r.toneMapping = { neutral: THREE.NeutralToneMapping, agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping, linear: THREE.LinearToneMapping }[app.settings.toneMapping] ?? THREE.NeutralToneMapping;
    r.toneMappingExposure = 1;

    prepare?.();
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(scene, cam);
    restore?.();

    // 景深
    const f = p.focal / 1000, N = p.aperture, s = Math.max(p.focusDist, f * 1.5);
    const cocSensor = (f * f) / (N * (s - f)); // m (在對焦面無限遠處的模糊圈係數)
    const sensorW = camEntity.sensorCrop.w / 1000;
    const u = this.dofMat.uniforms;
    u.tColor.value = this.sceneRT.texture; u.tDepth.value = this.sceneRT.depthTexture;
    u.cameraNear.value = cam.near; u.cameraFar.value = cam.far; u.focusDist.value = s;
    u.cocScale.value = (cocSensor / sensorW) * w * 0.5; // 半徑(px)
    u.maxCoc.value = Math.min(40, w * 0.04);
    u.enabled.value = this.dof ? 1 : 0;
    u.resolution.value.set(w, h);
    this.quad.material = this.dofMat;
    r.setRenderTarget(this.dofRT);
    r.render(this.quadScene, this.quadCam);

    // 輸出
    const o = this.outMat.uniforms;
    o.tColor.value = this.dofRT.texture;
    o.exposure.value = exposureScale(p.aperture, p.shutter, p.iso, p.nd);
    o.mode.value = this.mode; o.showGrid.value = this.showGrid ? 1 : 0;
    o.resolution.value.set(w, h); o.time.value = performance.now() / 1000;
    this.quad.material = this.outMat;
    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCam);

    if (this.frame++ % 12 === 0) this.updateHistogram();
  }

  updateHistogram() {
    const out = document.getElementById('histogram');
    if (!out || !out.offsetParent) return;
    const g = this.histCtx;
    g.drawImage(this.canvas, 0, 0, 128, 80);
    const d = g.getImageData(0, 0, 128, 80).data;
    const bins = new Array(64).fill(0), rb = new Array(64).fill(0), gb = new Array(64).fill(0), bb = new Array(64).fill(0);
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      bins[Math.min(63, l >> 2)]++; rb[d[i] >> 2]++; gb[d[i + 1] >> 2]++; bb[d[i + 2] >> 2]++;
    }
    const ctx = out.getContext('2d');
    const W = out.width, H = out.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H);
    const max = Math.max(...bins, ...rb, ...gb, ...bb) || 1;
    const draw = (b, col) => {
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, H);
      b.forEach((v, i) => ctx.lineTo((i / 63) * W, H - Math.sqrt(v / max) * (H - 4)));
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    };
    ctx.globalCompositeOperation = 'lighter';
    draw(rb, 'rgba(255,60,60,0.45)'); draw(gb, 'rgba(60,255,60,0.45)'); draw(bb, 'rgba(70,110,255,0.5)');
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath();
    bins.forEach((v, i) => { const x = (i / 63) * W, y = H - Math.sqrt(v / max) * (H - 4); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
    // 過曝 / 死黑警示
    const total = d.length / 4;
    const clipHi = (bins[63] + bins[62]) / total, clipLo = (bins[0]) / total;
    if (clipHi > 0.01) { ctx.fillStyle = '#ff3b3b'; ctx.fillRect(W - 4, 0, 4, H); }
    if (clipLo > 0.05) { ctx.fillStyle = '#7b5cff'; ctx.fillRect(0, 0, 4, H); }
  }

  snapshot(type = 'image/png') { return this.canvas.toDataURL(type, 0.92); }
}
