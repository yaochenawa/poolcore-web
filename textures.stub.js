/* 临时占位贴图（仅用于开发期验证场景与物理；正式版使用 textures.js） */
import * as THREE from './three.module.js';

function canvasTex(base, grout, n, opts = {}) {
  const px = 256, c = document.createElement('canvas'); c.width = c.height = px;
  const g = c.getContext('2d'), s = px / n;
  g.fillStyle = grout; g.fillRect(0, 0, px, px);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const j = (Math.random() - 0.5) * 10;
    g.fillStyle = `rgb(${base[0] + j | 0},${base[1] + j | 0},${base[2] + j | 0})`;
    g.fillRect(x * s + 1, y * s + 1, s - 2, s - 2);
  }
  g.fillStyle = 'rgba(0,0,0,.04)';
  for (let i = 0; i < 400; i++) g.fillRect(Math.random() * px, Math.random() * px, 2, 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4; return t;
}
function set(base, grout, n, scale, unique = false) {
  return { map: canvasTex(base, grout, n), scale: unique ? null : scale, unique };
}
export function buildTextures() {
  return {
    wall: set([218, 227, 229], 'rgb(150,165,170)', 8, 5.12),
    deck: set([208, 220, 224], 'rgb(146,162,168)', 8, 5.12),
    poolWall: set([190, 214, 223], 'rgb(128,150,160)', 16, 2.56),
    poolFloor: set([192, 216, 224], 'rgb(132,154,164)', 24, null, true),
    ceiling: set([236, 239, 239], 'rgb(198,205,207)', 4, 2.4),
    corridor: set([221, 229, 231], 'rgb(156,170,175)', 8, 3.84),
    coping: set([234, 238, 238], 'rgb(176,186,190)', 4, 0.8),
    kidsTile: set([176, 220, 226], 'rgb(220,236,238)', 12, 2.4),
    wood: set([176, 142, 100], 'rgb(96,70,44)', 4, 2.4),
    concrete: set([128, 132, 128], 'rgb(100,104,100)', 4, 4.0),
    metalRust: set([124, 104, 88], 'rgb(80,72,64)', 4, 2.0),
    overlays: {},
    waterNormal: null
  };
}
