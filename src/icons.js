// 介面圖示（Lucide，線條風格）：只打包用到的圖示
import {
  Check, Ellipsis, Search,
  createIcons, createElement,
  FolderOpen, LayoutTemplate, Undo2, Redo2, Map, ClipboardList, Sparkles, Wand2, Settings, CircleHelp,
  Box, Armchair, Lightbulb, Camera, User, Rotate3d, ArrowDownToLine, Video, Move, RotateCw, Magnet,
  Flashlight, Scissors, Grid3x3, Sun, Gauge, Layers, SlidersHorizontal, X, ChevronDown, Eye, EyeOff,
  Lock, LockOpen, Trash2, Copy, Focus, Download, Maximize2, Minus, FilePlus, Save, Upload, Package,
  Aperture, Crosshair, Contrast, Zap, Keyboard, Plus, Home, Hash, ScanLine, Minimize2, Square
} from 'lucide';

export const ICONS = {
  Check, Ellipsis, Search,
  FolderOpen, LayoutTemplate, Undo2, Redo2, Map, ClipboardList, Sparkles, Wand2, Settings, CircleHelp,
  Box, Armchair, Lightbulb, Camera, User, Rotate3d, ArrowDownToLine, Video, Move, RotateCw, Magnet,
  Flashlight, Scissors, Grid3x3, Sun, Gauge, Layers, SlidersHorizontal, X, ChevronDown, Eye, EyeOff,
  Lock, LockOpen, Trash2, Copy, Focus, Download, Maximize2, Minus, FilePlus, Save, Upload, Package,
  Aperture, Crosshair, Contrast, Zap, Keyboard, Plus, Home, Hash, ScanLine, Minimize2, Square
};

/** 把頁面中 <i data-lucide="name"> 換成 SVG */
export function hydrateIcons(root = document) {
  createIcons({ icons: ICONS, root, attrs: { 'stroke-width': 1.8 } });
}

const toPascal = s => s.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase());
/** 用程式建立圖示元素 */
export function icon(name, size = 16) {
  const node = ICONS[toPascal(name)];
  if (!node) return document.createTextNode('');
  const el = createElement(node);
  el.setAttribute('width', size); el.setAttribute('height', size); el.setAttribute('stroke-width', 1.8);
  el.classList.add('ic');
  return el;
}
