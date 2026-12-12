import { app } from '../core/app.js';
import { modal, toast, h } from '../ui.js';
import { exposureScale } from '../utils/photo.js';
import { download } from '../utils/files.js';

/** WebGPU 路徑追蹤：真實軟陰影、多次反彈 (GI)、鏡頭景深 */
export async function openPathTrace(A) {
  const cam = app.activeCamera;
  if (!cam) return toast('請先新增相機');
  if (!navigator.gpu) {
    modal('✨ 物理光追渲染', h('div', {}, h('p', {}, '這個瀏覽器不支援 WebGPU，無法進行路徑追蹤。'), h('p', { class: 'note' }, '請使用最新版 Chrome / Edge（桌機）開啟本網站；或改用「🤖 AI 寫實渲染」。')), { small: true });
    return;
  }
  const res = { long: 1280 };
  const out = h('div', { class: 'render-out' }, h('div', { class: 'spinner' }));
  const status = h('span', { class: 'grow' }, '準備中…');
  const bar = h('i');
  const qualitySel = h('select', { style: { width: 'auto' } }, [['960', '草稿 960px'], ['1280', '標準 1280px'], ['1920', '高畫質 1920px'], ['2560', '超高 2560px']].map(([v, l]) => h('option', { value: v, selected: v === '1280' }, l)));
  const samplesSel = h('select', { style: { width: 'auto' } }, [['64', '64 取樣（快）'], ['256', '256 取樣'], ['1024', '1024 取樣（乾淨）']].map(([v, l]) => h('option', { value: v, selected: v === '256' }, l)));
  const bouncesSel = h('select', { style: { width: 'auto' } }, [['3', '反彈 3 次'], ['6', '反彈 6 次'], ['10', '反彈 10 次']].map(([v, l]) => h('option', { value: v, selected: v === '6' }, l)));
  let state = { stop: false, renderer: null, tracer: null, hidden: null, wantShot: null };

  const cleanup = () => {
    state.stop = true;
    try { state.tracer?.dispose(); } catch (e) { console.warn(e); }
    try { state.renderer?.dispose(); } catch (e) { console.warn(e); }
    A.restoreHelpers(state.hidden); state.hidden = null;
    app.paused = false;
  };
  const m = modal('✨ 物理光追渲染（GPU Path Tracing）', h('div', {},
    h('div', { class: 'btn-row' }, qualitySel, samplesSel, bouncesSel, h('button', { class: 'btn', onclick: () => start() }, '↻ 重新渲染')),
    out, h('div', { class: 'progress' }, bar),
    h('p', { class: 'note' }, '路徑追蹤會模擬光線在空間中真實反彈：柔光罩面積決定陰影軟硬、牆面顏色會染到人物（color bleeding）、反光板是真的反射光，並套用相機光圈的真實景深。取樣越多越乾淨。')),
    { foot: [status, h('button', { class: 'btn', onclick: () => (state.wantShot = 'download') }, '⬇︎ 下載 PNG'), h('button', { class: 'btn primary', onclick: () => (state.wantShot = 'ai') }, '🤖 以此圖做 AI 渲染')], onClose: cleanup });

  async function start() {
    if (state.tracer || state.renderer) { try { state.tracer?.dispose(); state.renderer?.dispose(); } catch { } }
    state.stop = false;
    out.innerHTML = ''; out.append(h('div', { class: 'spinner' }));
    status.textContent = '載入 WebGPU 路徑追蹤引擎…';
    try {
      const [{ WebGPURenderer, NeutralToneMapping, AgXToneMapping, ACESFilmicToneMapping, LinearToneMapping }, { WebGPUPathTracer }] = await Promise.all([import('three/webgpu'), import('three-gpu-pathtracer/webgpu')]);
      app.paused = true;
      if (!state.hidden) state.hidden = A.hideHelpers({ forPathTrace: true });
      const long = +qualitySel.value;
      const a = cam.aspectValue;
      const w = a >= 1 ? long : Math.round(long * a), hgt = a >= 1 ? Math.round(long / a) : long;
      const canvas = h('canvas', { width: w, height: hgt, style: { width: '100%', maxWidth: (a >= 1 ? 100 : 100 * a * 0.62) + 'vh', height: 'auto' } });
      const renderer = new WebGPURenderer({ canvas, antialias: false });
      await renderer.init();
      renderer.setPixelRatio(1);
      renderer.setSize(w, hgt, false);
      renderer.toneMapping = { neutral: NeutralToneMapping, agx: AgXToneMapping, aces: ACESFilmicToneMapping, linear: LinearToneMapping }[app.settings.toneMapping] ?? NeutralToneMapping;
      const p = cam.params;
      renderer.toneMappingExposure = exposureScale(p.aperture, p.shutter, p.iso, p.nd);
      state.renderer = renderer;
      cam.update();
      cam.cam.updateMatrixWorld(true);
      const tracer = new WebGPUPathTracer(renderer);
      tracer.maxBounces = +bouncesSel.value;
      tracer.maxSamples = +samplesSel.value;
      tracer.renderScale = 1;
      tracer.dynamicLowRes = false;
      tracer.fadeDuration = 0;
      tracer.minSamples = 1;
      tracer.renderDelay = 0;
      tracer.synchronizeRenderSize = true;
      state.tracer = tracer;
      status.textContent = '建立加速結構（BVH）…';
      const prevBg = app.scene.background;
      app.scene.background = null;
      await tracer.setScene(app.scene, cam.cam);
      app.scene.background = prevBg;
      out.innerHTML = ''; out.append(canvas);
      const t0 = performance.now();
      let frames = 0;
      const tick = async () => {
        if (state.stop || tracer !== state.tracer) return;
        tracer.renderSample();
        frames++;
        if (state.wantShot) {
          const kind = state.wantShot; state.wantShot = null;
          const url = canvas.toDataURL('image/png');
          if (kind === 'download') download(url, `光追渲染-${Date.now()}.png`);
          else { app.lastRender = url; m.close(); A.restoreHelpers?.(null); setTimeout(() => import('./ai.js').then(mod => mod.openAIRender(A, url)), 50); return; }
        }
        if (frames % 15 === 0) {
          try {
            const c = await tracer.getSampleCountsAsync?.();
            const s = c ? Math.round(c.avg) : frames;
            bar.style.width = Math.min(100, s / tracer.maxSamples * 100) + '%';
            status.textContent = `${tracer.complete ? '✅ 完成' : '渲染中'}｜${s}/${tracer.maxSamples} 取樣｜${((performance.now() - t0) / 1000).toFixed(1)}s`;
          } catch { status.textContent = `渲染中…${frames} 影格`; }
        }
        requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {
      console.error(e);
      out.innerHTML = '';
      out.append(h('div', { style: { padding: '30px', color: '#ff9a9a', whiteSpace: 'pre-wrap' } }, '路徑追蹤啟動失敗：\n' + (e.message || e) + '\n\n可改用「🤖 AI 寫實渲染」。'));
      status.textContent = '失敗';
    }
  }
  start();
}
