// 全域狀態（單例），避免模組間循環相依
export const app = {
  scene: null,
  renderer: null,
  orbitCamera: null,
  controls: null,
  transform: null,
  room: null,
  entities: [],
  selected: null,
  activeCameraId: null,
  settings: {
    ambientMode: 'auto', // auto | manual
    ambientLux: 30,
    showBeams: true,
    autoHideWalls: true,
    snap: false,
    toneMapping: 'neutral',
    editorExposure: 'camera', // camera | auto
    showGrid: true,
    workLight: true
  },
  listeners: {},
  shadowDirty: 3,
  bounceDirty: true,
  /** 場景有變動：重算陰影貼圖、反光板、測光 */
  markDirty() { this.shadowDirty = 2; this.bounceDirty = true; this.dirtyMeter = true; },
  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
  emit(ev, ...a) { (this.listeners[ev] || []).forEach(f => f(...a)); },
  getEntity(id) { return this.entities.find(e => e.id === id); },
  get activeCamera() {
    return this.entities.find(e => e.id === this.activeCameraId && e.type === 'camera') || this.entities.find(e => e.type === 'camera');
  },
  get people() { return this.entities.filter(e => e.type === 'person'); },
  /** 目前主體（選取的人物或第一個人物） */
  get subject() {
    if (this.selected?.type === 'person') return this.selected;
    return this.people[0] || null;
  },
  /** 相機 WB 與快門（燈光顏色/閃燈換算用） */
  get cameraWB() { return this.activeCamera?.params.wb ?? 5600; },
  get cameraShutter() { return this.activeCamera?.params.shutter ?? 1 / 125; }
};
