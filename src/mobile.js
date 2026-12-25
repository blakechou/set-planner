// 手機版：側邊面板改成底部抽屜、下拉選單改點擊開關
import { app } from './core/app.js';

const MQ = window.matchMedia('(max-width: 900px), (pointer: coarse) and (max-height: 520px)');
export const isMobile = () => MQ.matches;

export function initMobile() {
  app.isMobile = MQ.matches;
  const left = document.getElementById('left'), right = document.getElementById('right');
  const bar = document.getElementById('mobile-bar');
  const sheets = { left, right };

  function setSheet(name) {
    for (const [k, el] of Object.entries(sheets)) el.classList.toggle('open', k === name);
    bar.querySelectorAll('[data-sheet]').forEach(b => b.classList.toggle('active', b.dataset.sheet === name));
    app.openSheetName = name || null;
  }
  app.openSheet = name => { if (app.isMobile) setSheet(name); };
  app.closeSheets = () => setSheet(null);

  bar.querySelectorAll('[data-sheet]').forEach(b => b.addEventListener('click', () => {
    const open = app.openSheetName === b.dataset.sheet;
    if (!open && b.dataset.sheet === 'right' && app.selected) return app.showInspector();
    setSheet(open ? null : b.dataset.sheet);
  }));
  document.querySelectorAll('.sheet-close').forEach(b => b.addEventListener('click', () => setSheet(null)));

  // 點了素材（道具／燈／相機／人物）就收起抽屜，讓使用者看到它被放進場景
  document.getElementById('lib-body').addEventListener('click', e => {
    if (app.isMobile && e.target.closest('.lib-item')) setTimeout(() => setSheet(null), 50);
  });

  // 預覽視窗開關
  bar.querySelector('[data-mb="preview"]').addEventListener('click', () => {
    const pip = document.getElementById('preview');
    if (pip.classList.contains('hidden')) document.getElementById('preview-show').click();
    else pip.querySelector('[data-pv="hide"]').click();
  });

  // 有選取物件時，「屬性」按鈕亮起提示
  const selBtn = bar.querySelector('[data-sheet="right"]');
  setInterval(() => selBtn.classList.toggle('has-sel', !!app.selected), 300);

  // 下拉選單：觸控裝置沒有 hover，改成點一下開、點外面關
  document.querySelectorAll('#topbar .menu').forEach(menu => {
    menu.querySelector('.tb').addEventListener('click', e => {
      e.stopPropagation();
      const was = menu.classList.contains('open');
      document.querySelectorAll('#topbar .menu.open').forEach(m => m.classList.remove('open'));
      if (!was) menu.classList.add('open');
    });
    menu.querySelector('.dropdown').addEventListener('click', () => setTimeout(() => menu.classList.remove('open'), 0));
  });
  document.addEventListener('click', () => document.querySelectorAll('#topbar .menu.open').forEach(m => m.classList.remove('open')));

  MQ.addEventListener('change', () => {
    app.isMobile = MQ.matches;
    if (!app.isMobile) setSheet(null);
    app.emit('resize');
  });
}
