import * as THREE from 'three';

let counter = 0;
export const uid = (p = 'e') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

/** 共用材質工廠（PathTracer 只支援 MeshStandard / Physical） */
export function mat(color = 0xcccccc, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...opts });
}

/** 標記為僅編輯器可見的輔助物件（預覽/渲染時隱藏） */
export function markHelper(obj) {
  obj.userData.helper = true;
  obj.traverse(o => { o.userData.helper = true; o.castShadow = false; o.receiveShadow = false; });
  return obj;
}

export function enableShadows(obj, cast = true, receive = true) {
  obj.traverse(o => {
    if (o.isMesh && !o.userData.helper) { o.castShadow = cast; o.receiveShadow = receive; }
  });
  return obj;
}

export function disposeObject(obj) {
  obj.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach(m => { if (m.map && !m.map.userData?.shared) m.map.dispose(); m.dispose(); });
    }
    if (o.shadow?.map) o.shadow.map.dispose();
  });
}

export class Entity {
  constructor(type, defaults, data = {}) {
    this.type = type;
    this.id = data.id || uid(type[0]);
    this.name = data.name || defaults.__name || type;
    this.params = { ...defaults, ...(data.params || {}) };
    delete this.params.__name;
    this.root = new THREE.Group();
    this.root.name = this.name;
    this.root.userData.entity = this;
    this.locked = !!data.locked;
    if (data.transform) {
      this.root.position.fromArray(data.transform.p);
      this.root.rotation.set(...data.transform.r);
    }
    // 移動限制
    this.gizmo = { translate: { x: true, y: true, z: true }, rotate: { x: false, y: true, z: false } };
  }
  /** 子類別實作：依 params 重建 */
  build() {}
  set(key, value, app) {
    this.params[key] = value;
    this.build(app);
  }
  getSchema() { return []; }
  serialize() {
    const r = this.root.rotation;
    return {
      type: this.type, id: this.id, name: this.name, locked: this.locked || undefined,
      params: JSON.parse(JSON.stringify(this.params)),
      transform: { p: this.root.position.toArray(), r: [r.x, r.y, r.z] }
    };
  }
  update() {}
  dispose() { disposeObject(this.root); }
  clearChildren(group = this.root) {
    for (const c of [...group.children]) {
      if (c.userData.keep) continue;
      group.remove(c);
      disposeObject(c);
    }
  }
  /** 描述給 AI 提示詞 */
  describe() { return this.name; }
}
