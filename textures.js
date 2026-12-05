/* ============================================================================
 * 池核 POOLCORE · textures.js
 * 高保真程序化贴图库（Canvas 2D 生成，无外部资源）
 * ----------------------------------------------------------------------------
 *   import { buildTextures } from './textures.js';
 *   const TEX = buildTextures({ quality:'high', aniso:8, seed:1997 });
 *
 * 返回：
 *   wall, deck, poolWall, poolFloor, ceiling, corridor, coping, kidsTile,
 *   wood, concrete, metalRust
 *     每个 = { map, bump?, spec?, scale, unique? }
 *   waterline, rust, grime            （透明贴花叠加）
 *   overlays = { waterline, rust, grime }
 *   waterNormal                        （可平铺切线空间法线图）
 *   meta                               （诊断信息）
 *
 * 约定：
 *   - 所有纹理 wrapS=wrapT=RepeatWrapping, repeat(1,1)
 *   - map.colorSpace = SRGBColorSpace；bump/spec/normal = NoColorSpace
 *   - scale = 世界米/每次重复（poolFloor.scale === null，单张唯一贴图）
 *   - poolFloor 画布 U = 世界 X（30m），V = 世界 Z（15m），
 *     泳道线在 V 的 0.2 / 0.4 / 0.6 / 0.8（对称，V 翻转不影响）
 * ========================================================================== */

import * as THREE from './three.module.js';

const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ *
 * 0. 小工具 / 确定性随机
 * ------------------------------------------------------------------ */
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rr = (rng, a, b) => a + (b - a) * rng();

function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(a) {
  a = (a || 0) >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function rngFor(seed, name) { return mulberry32(((seed >>> 0) ^ hashStr(name)) >>> 0); }

/* ------------------------------------------------------------------ *
 * 1. 无缝噪声（格点值噪声 + 周期包裹）
 * ------------------------------------------------------------------ */
function makeNoise(seed) {
  const rng = mulberry32(seed >>> 0);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const val = new Float32Array(256);
  for (let i = 0; i < 256; i++) val[i] = rng() * 2 - 1;
  return { perm: perm, val: val };
}

/** 周期值噪声；periodX/periodY 为整数格点周期（保证接缝连续） */
function vnoise(nz, x, y, periodX, periodY) {
  const perm = nz.perm, val = nz.val;
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const x0 = ((xi % periodX) + periodX) % periodX, y0 = ((yi % periodY) + periodY) % periodY;
  const x1 = (x0 + 1) % periodX, y1 = (y0 + 1) % periodY;
  const v00 = val[perm[(perm[x0 & 255] + y0) & 255]];
  const v10 = val[perm[(perm[x1 & 255] + y0) & 255]];
  const v01 = val[perm[(perm[x0 & 255] + y1) & 255]];
  const v11 = val[perm[(perm[x1 & 255] + y1) & 255]];
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a0 = v00 + (v10 - v00) * sx;
  const a1 = v01 + (v11 - v01) * sx;
  return a0 + (a1 - a0) * sy;
}

/** 分形噪声，period 为基频格点数（整数），u,v ∈ [0,1) */
function fbm(nz, u, v, period, oct) {
  let sum = 0, amp = 0.5, norm = 0, f = period;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(nz, u * f, v * f, f, f);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}

/* ------------------------------------------------------------------ *
 * 2. Canvas 小工具
 * ------------------------------------------------------------------ */
function cnv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
const px2 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const rgbStr = (c) => 'rgb(' + px2(c[0]) + ',' + px2(c[1]) + ',' + px2(c[2]) + ')';
const rgbaStr = (c, a) => 'rgba(' + px2(c[0]) + ',' + px2(c[1]) + ',' + px2(c[2]) + ',' + clamp01(a) + ')';
function gray(v) { const n = px2(v); return 'rgb(' + n + ',' + n + ',' + n + ')'; }

/** 逐像素场：fn(u,v,data,offset) 写 RGBA */
function fieldCanvas(w, h, fn) {
  const c = cnv(w, h), g = c.getContext('2d');
  const img = g.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) fn((x + 0.5) / w, v, d, (y * w + x) * 4);
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** 细颗粒灰度噪声（256 的整数倍画布上可无缝重复） */
function grainCanvas(size, rng) {
  const c = cnv(size, size), g = c.getContext('2d');
  const img = g.createImageData(size, size), d = img.data;
  const n = size * size;
  for (let i = 0; i < n; i++) {
    const v = 128 + (rng() + rng() + rng() - 1.5) * 52;
    d[i * 4] = px2(v); d[i * 4 + 1] = px2(v); d[i * 4 + 2] = px2(v); d[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** 大/中/小三级污垢场（透明、可平铺） */
function grungeField(nz, size, freq, oct, color, maxA, thresh, phase) {
  return fieldCanvas(size, size, (u, v, d, i) => {
    const n1 = fbm(nz, u + phase, v + phase * 1.7, freq, oct) * 0.5 + 0.5;
    const n2 = fbm(nz, u + 3.1, v + 7.7, freq * 3, Math.max(2, oct - 1)) * 0.5 + 0.5;
    const m = n1 * 0.68 + n2 * 0.32;
    const a = smoothstep(thresh, thresh + 0.3, m) * maxA;
    d[i] = color[0]; d[i + 1] = color[1]; d[i + 2] = color[2]; d[i + 3] = px2(a * 255);
  });
}

/** 白色 alpha 遮罩（用于 spec 湿区 / 提亮） */
function maskField(nz, size, freq, oct, coverage, phase) {
  return fieldCanvas(size, size, (u, v, d, i) => {
    const n1 = fbm(nz, u + phase, v + phase * 0.7, freq, oct) * 0.5 + 0.5;
    const n2 = fbm(nz, u + 5.3, v + 2.1, freq * 4, 3) * 0.5 + 0.5;
    const m = n1 * 0.7 + n2 * 0.3;
    const a = smoothstep(coverage, coverage + 0.32, m);
    d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = px2(a * 255);
  });
}

function makeGrunge(seed, salt) {
  const nz = makeNoise((seed ^ hashStr('grunge' + salt)) >>> 0);
  return {
    large: grungeField(nz, 160, 3, 4, [112, 121, 117], 0.55, 0.46, 0.37),
    medium: grungeField(nz, 192, 8, 4, [97, 107, 103], 0.46, 0.54, 0.71),
    fine: grungeField(nz, 256, 22, 3, [86, 94, 90], 0.34, 0.58, 1.13)
  };
}

function drawField(g, field, W, H, alpha, mode, mirror) {
  if (!field) return;
  g.save();
  g.globalCompositeOperation = mode || 'multiply';
  g.globalAlpha = alpha;
  g.imageSmoothingEnabled = true;
  if (mirror) { g.translate(W, 0); g.scale(-1, 1); }
  g.drawImage(field, 0, 0, W, H);
  g.restore();
}

/** 在输出像素空间叠加细颗粒（与 map/bump 对齐无关，仅表面质感） */
function applyGrain(g, W, H, grainCv, alpha, mode, scale) {
  if (!grainCv || alpha <= 0) return;
  g.save();
  g.globalCompositeOperation = mode || 'overlay';
  g.globalAlpha = alpha;
  const s = scale || 1;
  g.setTransform(s, 0, 0, s, 0, 0);
  const pat = g.createPattern(grainCv, 'repeat');
  if (pat) { g.fillStyle = pat; g.fillRect(0, 0, W / s, H / s); }
  g.restore();
}

/** 包裹绘制：当 bbox 越过画布边界时在另一侧补画 */
function wrapped(W, H, x, y, pad, cb) {
  const dxs = [0], dys = [0];
  if (x - pad < 0) dxs.push(W);
  if (x + pad > W) dxs.push(-W);
  if (y - pad < 0) dys.push(H);
  if (y + pad > H) dys.push(-H);
  for (let i = 0; i < dxs.length; i++) for (let j = 0; j < dys.length; j++) cb(dxs[i], dys[j]);
}

/* ------------------------------------------------------------------ *
 * 3. 瓷砖布局（同一份布局同时生成 map / bump / spec，保证逐像素对齐）
 * ------------------------------------------------------------------ */
function makeLayout(W, H, nx, ny, rng, cfg) {
  const sX = W / nx, sY = H / ny;
  const s = Math.min(sX, sY);
  const gf = cfg.groutFrac == null ? 0.055 : cfg.groutFrac;
  const b = Math.max(0.75, s * gf);
  const T = new Array(nx * ny);
  const panel = !!cfg.panel;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const idx = j * nx + i;
      const t = {
        i: i, j: j, idx: idx,
        x: i * sX, y: j * sY, w: sX, h: sY,
        lum: rng() * 2 - 1,
        hue: rng() * 2 - 1,
        gloss: rng(),
        ox: (rng() * 2 - 1) * sX * 0.016,
        oy: (rng() * 2 - 1) * sY * 0.016,
        wet: rng() < (cfg.wet == null ? 0.25 : cfg.wet),
        chip: rng() < (cfg.chip == null ? 0.08 : cfg.chip) ? ((rng() * 4) | 0) : -1,
        chipS: 0.06 + rng() * 0.15,
        crack: rng() < (cfg.crack == null ? 0.04 : cfg.crack) ? rng() : -1,
        accent: (cfg.accent && rng() < cfg.accent) ? rng() : -1,
        speck: [], holes: null, fiss: null
      };
      const nSpeck = s >= 26 ? 2 + ((rng() * 4) | 0) : (s >= 14 ? 1 : 0);
      if (cfg.speck !== false) {
        for (let k = 0; k < nSpeck; k++) {
          t.speck.push([rng(), rng(), (0.4 + rng() * 1.5) * (cfg.speckScale || 1), rng()]);
        }
      }
      if (panel) {
        const hn = Math.max(6, Math.min(240, Math.round(sX * sY / 620)));
        t.holes = [];
        for (let k = 0; k < hn; k++) {
          t.holes.push([rng(), rng(), Math.max(0.5, s * 0.004) + rng() * (s * 0.005 + 0.9), rng()]);
        }
        t.fiss = [];
        const fn = 1 + ((rng() * 2) | 0);
        for (let k = 0; k < fn; k++) {
          const pts = [];
          let u = rng();
          for (let q = 0; q <= 5; q++) {
            u += (rng() * 2 - 1) * 0.1;
            pts.push([clamp01(u), q / 5]);
          }
          t.fiss.push(pts);
        }
      }
      T[idx] = t;
    }
  }
  return { W: W, H: H, nx: nx, ny: ny, sX: sX, sY: sY, s: s, b: b, T: T };
}

/* ------------------------------------------------------------------ *
 * 4. 颜色
 * ------------------------------------------------------------------ */
function tileColor(t, cfg) {
  const base = cfg.base, jit = cfg.jit == null ? 6 : cfg.jit;
  const tint = cfg.tint || [0, 0, 0];
  let r = base[0] + t.lum * jit + t.hue * tint[0];
  let g = base[1] + t.lum * jit + t.hue * tint[1];
  let b = base[2] + t.lum * jit + t.hue * tint[2];
  if (cfg.alt) {
    const a = cfg.alt[(t.i + t.j) & 1];
    r = r * 0.35 + a[0] * 0.65; g = g * 0.35 + a[1] * 0.65; b = b * 0.35 + a[2] * 0.65;
  }
  if (t.accent >= 0 && cfg.accentCol) {
    const a = cfg.accentCol, m = 0.4 + 0.45 * t.accent;
    r = r * (1 - m) + a[0] * m; g = g * (1 - m) + a[1] * m; b = b * (1 - m) + a[2] * m;
  }
  return [r, g, b];
}

/* ------------------------------------------------------------------ *
 * 5. 瓷砖图元
 * ------------------------------------------------------------------ */
function chipGeom(t, x, y, w, h) {
  const cs = Math.min(t.chipS * Math.min(w, h), Math.min(w, h) * 0.38);
  let cx, cy, dx, dy;
  switch (t.chip) {
    case 0: cx = x; cy = y; dx = 1; dy = 1; break;
    case 1: cx = x + w; cy = y; dx = -1; dy = 1; break;
    case 2: cx = x + w; cy = y + h; dx = -1; dy = -1; break;
    default: cx = x; cy = y + h; dx = 1; dy = -1; break;
  }
  return { cx: cx, cy: cy, dx: dx, dy: dy, cs: cs };
}
function chipPath(g, gm) {
  g.beginPath();
  g.moveTo(gm.cx, gm.cy);
  g.lineTo(gm.cx + gm.dx * gm.cs, gm.cy);
  g.lineTo(gm.cx + gm.dx * gm.cs * 0.45, gm.cy + gm.dy * gm.cs * 0.5);
  g.lineTo(gm.cx, gm.cy + gm.dy * gm.cs);
  g.closePath();
}
function tileCrackPath(g, t, x, y, w, h) {
  const u0 = 0.1 + 0.8 * t.crack;
  g.beginPath();
  g.moveTo(x + w * u0, y);
  g.lineTo(x + w * (u0 + 0.06), y + h * 0.36);
  g.lineTo(x + w * (u0 - 0.05), y + h * 0.68);
  g.lineTo(x + w * (u0 + 0.02), y + h);
}

/* ------------------------------------------------------------------ *
 * 6. 灰缝脏污 / 霉菌（画在瓷砖下面，只有缝里看得见）
 * ------------------------------------------------------------------ */
function paintGroutDecay(g, L, cfg, rng) {
  const W = L.W, H = L.H, b = L.b, nx = L.nx, ny = L.ny;
  const mold = cfg.mold == null ? 0.5 : cfg.mold;

  /* 6.1 灰缝深色条段（顺缝） */
  const segs = Math.round(mold * 90);
  for (let k = 0; k < segs; k++) {
    const vertical = rng() < 0.5;
    const dark = rng() < 0.62;
    const col = dark ? [62, 76, 64] : [104, 116, 108];
    const a = rr(rng, 0.05, 0.20);
    const len = rr(rng, H * 0.02, H * 0.16);
    if (vertical) {
      const x = ((rng() * nx) | 0) * L.sX + rr(rng, -0.5, 0.5) * b;
      const y = rng() * H;
      const w = b * rr(rng, 0.9, 1.8);
      wrapped(W, H, x, y + len * 0.5, len * 0.5 + 2, function (dx, dy) {
        g.save(); g.translate(dx, dy);
        g.fillStyle = rgbaStr(col, a);
        g.fillRect(x - w * 0.5, y, w, len);
        g.restore();
      });
    } else {
      const y = ((rng() * ny) | 0) * L.sY + rr(rng, -0.5, 0.5) * b;
      const x = rng() * W;
      const h = b * rr(rng, 0.9, 1.8);
      wrapped(W, H, x + len * 0.5, y, len * 0.5 + 2, function (dx, dy) {
        g.save(); g.translate(dx, dy);
        g.fillStyle = rgbaStr(col, a);
        g.fillRect(x, y - h * 0.5, len, h);
        g.restore();
      });
    }
  }

  /* 6.2 霉点团（只在缝里） */
  const clusters = Math.round(mold * (W * H) / 9000);
  for (let k = 0; k < clusters; k++) {
    const vertical = rng() < 0.5;
    let x, y;
    if (vertical) { x = ((rng() * nx) | 0) * L.sX + rr(rng, -0.9, 0.9) * b; y = rng() * H; }
    else { y = ((rng() * ny) | 0) * L.sY + rr(rng, -0.9, 0.9) * b; x = rng() * W; }
    const rad = rr(rng, 2.2, 7.5);
    const rx = vertical ? rad * rr(rng, 0.55, 0.9) : rad * rr(rng, 1.4, 2.4);
    const ry = vertical ? rad * rr(rng, 1.4, 2.6) : rad * rr(rng, 0.55, 0.9);
    const a = rr(rng, 0.10, 0.32);
    const pick = rng();
    const col = pick < 0.45 ? [58, 72, 58] : (pick < 0.78 ? [74, 84, 72] : [46, 56, 50]);
    wrapped(W, H, x, y, Math.max(rx, ry) + 2, function (dx, dy) {
      g.save(); g.translate(dx, dy);
      const gr = g.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
      gr.addColorStop(0, rgbaStr(col, a));
      gr.addColorStop(0.55, rgbaStr(col, a * 0.55));
      gr.addColorStop(1, rgbaStr(col, 0));
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fill();
      g.restore();
    });
  }

  /* 6.3 白色泛碱（灰缝里的矿物沉积） */
  const pale = Math.round(clusters * 0.35);
  for (let k = 0; k < pale; k++) {
    const vertical = rng() < 0.5;
    let x, y;
    if (vertical) { x = ((rng() * nx) | 0) * L.sX + rr(rng, -0.7, 0.7) * b; y = rng() * H; }
    else { y = ((rng() * ny) | 0) * L.sY + rr(rng, -0.7, 0.7) * b; x = rng() * W; }
    const rad = rr(rng, 2, 8);
    const rx = vertical ? rad * 0.7 : rad * 1.8;
    const ry = vertical ? rad * 1.8 : rad * 0.7;
    const a = rr(rng, 0.05, 0.18);
    wrapped(W, H, x, y, rad * 2 + 2, function (dx, dy) {
      g.save(); g.translate(dx, dy);
      g.fillStyle = rgbaStr([206, 208, 192], a);
      g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fill();
      g.restore();
    });
  }
}

/* ------------------------------------------------------------------ *
 * 7. 表面划痕 / 裂缝 / 泛碱条纹（可在瓷砖之上）
 * ------------------------------------------------------------------ */
function paintScuffs(g, L, cfg, rng) {
  const W = L.W, H = L.H;
  const n = cfg.scuffs || 0;
  for (let i = 0; i < n; i++) {
    const x = rng() * W, y = rng() * H;
    const len = rr(rng, W * 0.05, W * 0.2);
    const ang = rng() * TAU;
    const lw = rr(rng, 1, 4.2);
    const a = rr(rng, 0.035, 0.11);
    const bend = rr(rng, -W * 0.02, W * 0.02);
    const pale = rng() < 0.3;
    const col = pale ? [216, 224, 222] : [68, 82, 84];
    const mx = x + Math.cos(ang) * len * 0.5 - Math.sin(ang) * bend;
    const my = y + Math.sin(ang) * len * 0.5 + Math.cos(ang) * bend;
    const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
    wrapped(W, H, x + Math.cos(ang) * len * 0.5, y + Math.sin(ang) * len * 0.5,
      len * 0.5 + Math.abs(bend) + 4, function (dx, dy) {
        g.save(); g.translate(dx, dy);
        g.strokeStyle = rgbaStr(col, a);
        g.lineWidth = lw; g.lineCap = 'round';
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
        g.restore();
      });
  }
}

function paintLongCracks(g, L, cfg, rng, K) {
  const W = L.W, H = L.H;
  const n = cfg.longCracks || 0;
  for (let c = 0; c < n; c++) {
    let x = rng() * W, y = rng() * H;
    let ang = rng() * TAU;
    const pts = [[x, y]];
    let x0 = x, x1 = x, y0 = y, y1 = y;
    const steps = 5 + ((rng() * 5) | 0);
    for (let i = 0; i < steps; i++) {
      ang += (rng() * 2 - 1) * 0.55;
      const d = rr(rng, W * 0.012, W * 0.05);
      x += Math.cos(ang) * d; y += Math.sin(ang) * d;
      pts.push([x, y]);
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const lw = rr(rng, 0.7, 1.5) * Math.max(1, 1.05 / K);
    const a = rr(rng, 0.15, 0.33);
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5;
    const pad = Math.max(x1 - x0, y1 - y0) * 0.5 + 4;
    wrapped(W, H, cx, cy, pad, function (dx, dy) {
      g.save(); g.translate(dx, dy);
      /* 裂口边缘的浅色剥落 */
      g.strokeStyle = 'rgba(226,231,228,0.16)';
      g.lineWidth = lw + 1.6; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath();
      for (let i = 0; i < pts.length; i++) { if (i === 0) g.moveTo(pts[i][0], pts[i][1]); else g.lineTo(pts[i][0], pts[i][1]); }
      g.stroke();
      /* 裂缝本体 */
      g.strokeStyle = rgbaStr([64, 78, 80], a);
      g.lineWidth = lw;
      g.beginPath();
      for (let i = 0; i < pts.length; i++) { if (i === 0) g.moveTo(pts[i][0], pts[i][1]); else g.lineTo(pts[i][0], pts[i][1]); }
      g.stroke();
      g.restore();
    });
  }
}

function paintDrips(g, L, cfg, rng) {
  const W = L.W, H = L.H;
  const n = cfg.drips || 0;
  for (let i = 0; i < n; i++) {
    const x = rng() * W;
    const w = rr(rng, W * 0.006, W * 0.03);
    const y0 = rng() * H;
    const len = rr(rng, H * 0.15, H * 0.7);
    const a = rr(rng, 0.02, 0.06);
    const col = [88, 104, 100];
    const padX = w + 2, padY = len + 2;
    const cx = x + w * 0.5, cy = y0 + len * 0.5;
    wrapped(W, H, cx, cy, Math.max(padX, padY * 0.5), function (dx, dy) {
      g.save(); g.translate(dx, dy);
      const grd = g.createLinearGradient(0, y0, 0, y0 + len);
      grd.addColorStop(0, rgbaStr(col, 0));
      grd.addColorStop(0.18, rgbaStr(col, a));
      grd.addColorStop(0.7, rgbaStr(col, a * 0.65));
      grd.addColorStop(1, rgbaStr(col, 0));
      g.fillStyle = grd;
      g.fillRect(x, y0, w, len);
      g.restore();
    });
  }
}

/* ------------------------------------------------------------------ *
 * 8. 面板（吊顶矿棉板）孔洞/裂纹
 * ------------------------------------------------------------------ */
function paintPanelFeatures(g, t, x, y, w, h, cfg, isBump) {
  if (!t.holes) return;
  for (let k = 0; k < t.holes.length; k++) {
    const hh = t.holes[k];
    g.fillStyle = isBump ? gray((cfg.bumpBase == null ? 198 : cfg.bumpBase) - 58)
      : rgbaStr([104, 104, 94], 0.22 + hh[3] * 0.24);
    g.beginPath(); g.arc(x + hh[0] * w, y + hh[1] * h, hh[2], 0, TAU); g.fill();
  }
  if (!t.fiss) return;
  for (let k = 0; k < t.fiss.length; k++) {
    const fp = t.fiss[k];
    if (!isBump) {
      g.strokeStyle = 'rgba(236,237,226,0.16)';
      g.lineWidth = 3;
      g.beginPath();
      for (let i = 0; i < fp.length; i++) {
        const px = x + fp[i][0] * w, py = y + fp[i][1] * h;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.stroke();
    }
    g.strokeStyle = isBump ? gray((cfg.bumpBase == null ? 198 : cfg.bumpBase) - 44) : 'rgba(112,112,100,0.32)';
    g.lineWidth = 1.1;
    g.beginPath();
    for (let i = 0; i < fp.length; i++) {
      const px = x + fp[i][0] * w, py = y + fp[i][1] * h;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.stroke();
  }
}

/* ------------------------------------------------------------------ *
 * 9. 泳道线 / 池底边缘污渍（仅唯一池底）
 * ------------------------------------------------------------------ */
function paintLaneLines(g, L, cfg, rng, nz, mode) {
  const W = L.W, H = L.H;
  const lanes = [0.2, 0.4, 0.6, 0.8];
  const lw = H * 0.023; /* ≈0.35m */
  for (let li = 0; li < lanes.length; li++) {
    const v = lanes[li];
    const y = v * H;
    if (mode === 'bump') {
      g.fillStyle = gray((cfg.bumpBase == null ? 198 : cfg.bumpBase) - 10);
      g.fillRect(0, y - lw * 0.5, W, lw);
      continue;
    }
    if (mode === 'spec') {
      g.save();
      g.globalAlpha = 0.8;
      g.fillStyle = gray(150);
      g.fillRect(0, y - lw * 0.5, W, lw);
      g.restore();
      continue;
    }
    /* 涂装泳道线：沿 U 由噪声决定磨损与宽度抖动 */
    const col = cfg.laneColor || [34, 64, 84];
    for (let x = 0; x < W; x += 6) {
      const n = vnoise(nz, (x / W) * 32, v * 8, 32, 8) * 0.5 + 0.5;
      const n2 = vnoise(nz, (x / W) * 96, v * 24, 96, 24) * 0.5 + 0.5;
      const a = (0.26 + 0.38 * n) * (0.75 + 0.25 * n2);
      const w = lw * (0.82 + 0.26 * (1 - n));
      g.fillStyle = rgbaStr(col, a);
      g.fillRect(x, y - w * 0.5, 6.4, w);
    }
    /* 边缘深一点，模拟漆边 */
    g.fillStyle = rgbaStr([26, 50, 68], 0.16);
    g.fillRect(0, y - lw * 0.5, W, Math.max(1, lw * 0.12));
    g.fillRect(0, y + lw * 0.5 - Math.max(1, lw * 0.12), W, Math.max(1, lw * 0.12));
  }
}

function paintEdgeGrime(g, W, H, depth, color, a) {
  const bands = [
    [0, 0, W, depth], [0, H - depth, W, depth],
    [0, 0, depth, H], [W - depth, 0, depth, H]
  ];
  g.save();
  g.globalCompositeOperation = 'multiply';
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    let grd;
    if (i === 0) grd = g.createLinearGradient(0, 0, 0, depth);
    else if (i === 1) grd = g.createLinearGradient(0, H, 0, H - depth);
    else if (i === 2) grd = g.createLinearGradient(0, 0, depth, 0);
    else grd = g.createLinearGradient(W, 0, W - depth, 0);
    grd.addColorStop(0, rgbaStr(color, a));
    grd.addColorStop(0.35, rgbaStr(color, a * 0.45));
    grd.addColorStop(1, rgbaStr(color, 0));
    g.fillStyle = grd;
    g.fillRect(b[0], b[1], b[2], b[3]);
  }
  g.restore();
}

/* ------------------------------------------------------------------ *
 * 10. Albedo
 * ------------------------------------------------------------------ */
function paintAlbedo(g, L, cfg, rng, nz, grunge) {
  const W = L.W, H = L.H, b = L.b, s = L.s, T = L.T;

  /* 灰缝底色 */
  g.fillStyle = rgbStr(cfg.grout);
  g.fillRect(0, 0, W, H);

  /* 缝内污垢（画在砖下面，只有缝露出） */
  if (grunge) {
    drawField(g, grunge.medium, W, H, 0.9, 'multiply', cfg.mirror);
    drawField(g, grunge.fine, W, H, 0.65, 'multiply', !cfg.mirror);
  }
  paintGroutDecay(g, L, cfg, rng);

  /* 瓷砖 */
  const bvBase = Math.max(0.9, Math.min(2.6, s * 0.04)) * (cfg.bevel == null ? 1 : cfg.bevel);
  for (let k = 0; k < T.length; k++) {
    const t = T[k];
    const x = t.x + b + t.ox, y = t.y + b + t.oy;
    const w = t.w - 2 * b, h = t.h - 2 * b;
    if (w <= 0.5 || h <= 0.5) continue;
    const col = tileColor(t, cfg);
    g.fillStyle = rgbStr(col);
    g.fillRect(x, y, w, h);

    /* 釉面高光（很轻，随砖变化） */
    if (cfg.glaze !== false && s >= 30) {
      const hx = x + w * (0.26 + 0.46 * t.gloss), hy = y + h * (0.22 + 0.42 * (1 - t.gloss));
      const gr = g.createRadialGradient(hx, hy, w * 0.01, x + w * 0.5, y + h * 0.5, w * 0.82);
      gr.addColorStop(0, 'rgba(255,255,255,0.075)');
      gr.addColorStop(0.45, 'rgba(255,255,255,0.022)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x, y, w, h);
    }

    /* 倒角：左上亮、右下暗（不烘焙方向光，只做微小砖边） */
    if (bvBase >= 0.8) {
      const bv = Math.min(bvBase, Math.min(w, h) * 0.2);
      g.fillStyle = 'rgba(255,255,255,0.15)';
      g.fillRect(x, y, w, bv); g.fillRect(x, y, bv, h);
      g.fillStyle = 'rgba(24,38,42,0.10)';
      g.fillRect(x, y + h - bv, w, bv); g.fillRect(x + w - bv, y, bv, h);
    }

    /* 斑点 */
    for (let q = 0; q < t.speck.length; q++) {
      const sp = t.speck[q];
      const pale = sp[3] > 0.78;
      g.fillStyle = pale ? rgbaStr([235, 239, 234], 0.05 + sp[3] * 0.10)
        : rgbaStr([92, 108, 110], 0.045 + sp[3] * 0.10);
      g.beginPath(); g.arc(x + sp[0] * w, y + sp[1] * h, sp[2], 0, TAU); g.fill();
    }

    /* 崩角 */
    if (t.chip >= 0 && s >= 12) {
      const gm = chipGeom(t, x, y, w, h);
      chipPath(g, gm);
      g.fillStyle = rgbStr(cfg.chipCol || [200, 206, 202]);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.20)';
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(gm.cx + gm.dx * gm.cs, gm.cy);
      g.lineTo(gm.cx + gm.dx * gm.cs * 0.45, gm.cy + gm.dy * gm.cs * 0.5);
      g.lineTo(gm.cx, gm.cy + gm.dy * gm.cs);
      g.stroke();
    }

    /* 砖面细裂纹 */
    if (t.crack >= 0 && s >= 18) {
      tileCrackPath(g, t, x, y, w, h);
      g.strokeStyle = 'rgba(62,80,82,0.26)';
      g.lineWidth = 1.0;
      g.stroke();
    }

    if (cfg.panel) paintPanelFeatures(g, t, x, y, w, h, cfg, false);
  }

  /* 大面积慢污渍 */
  if (grunge) {
    drawField(g, grunge.large, W, H, cfg.stainA == null ? 0.42 : cfg.stainA, 'multiply', cfg.mirror2);
    drawField(g, grunge.medium, W, H, cfg.stainB == null ? 0.30 : cfg.stainB, 'multiply', !cfg.mirror2);
  }

  if (cfg.edgeGrime) paintEdgeGrime(g, W, H, Math.round(W * 0.02), [116, 128, 122], 0.34);
  if (cfg.laneLines) paintLaneLines(g, L, cfg, rng, nz, 'albedo');
  if (cfg.panel) {
    /* 吊顶板四周一圈阴影，增强分格 */
    g.save();
    for (let k = 0; k < T.length; k++) {
      const t = T[k];
      const x = t.x + b + t.ox, y = t.y + b + t.oy;
      const w = t.w - 2 * b, h = t.h - 2 * b;
      if (w <= 0.5) continue;
      g.strokeStyle = 'rgba(140,142,132,0.28)';
      g.lineWidth = Math.max(1, Math.min(3, s * 0.012));
      g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    }
    g.restore();
  }

  paintDrips(g, L, cfg, rng);
  paintScuffs(g, L, cfg, rng);
  paintLongCracks(g, L, cfg, rng, 1);
}

/* ------------------------------------------------------------------ *
 * 11. Bump（高度图，灰度）
 * ------------------------------------------------------------------ */
function paintBump(g, L, cfg, rng, nz, grunge, K) {
  const W = L.W, H = L.H, b = L.b, s = L.s, T = L.T;
  const groutV = cfg.bumpGrout == null ? 84 : cfg.bumpGrout;
  const baseV = cfg.bumpBase == null ? 198 : cfg.bumpBase;
  const LW = Math.max(1, 1.15 / K);

  g.fillStyle = gray(groutV);
  g.fillRect(0, 0, W, H);
  if (grunge) drawField(g, grunge.fine, W, H, 0.5, 'overlay', cfg.mirror);

  for (let k = 0; k < T.length; k++) {
    const t = T[k];
    const x = t.x + b + t.ox, y = t.y + b + t.oy;
    const w = t.w - 2 * b, h = t.h - 2 * b;
    if (w <= 0.5 || h <= 0.5) continue;
    const v = baseV + t.lum * 6;
    if (s * K >= 26) {
      const gr = g.createRadialGradient(
        x + w * (0.38 + 0.16 * t.gloss), y + h * (0.34 + 0.16 * (1 - t.gloss)), w * 0.02,
        x + w * 0.5, y + h * 0.5, w * 0.8);
      gr.addColorStop(0, gray(v + 17));
      gr.addColorStop(0.5, gray(v + 3));
      gr.addColorStop(1, gray(v - 28));
      g.fillStyle = gr;
    } else {
      g.fillStyle = gray(v);
    }
    g.fillRect(x, y, w, h);

    /* 砖边向下倒角 */
    g.strokeStyle = gray(v - 36);
    g.lineWidth = LW;
    g.strokeRect(x + LW * 0.5, y + LW * 0.5, Math.max(0, w - LW), Math.max(0, h - LW));

    if (t.chip >= 0 && s >= 12) {
      const gm = chipGeom(t, x, y, w, h);
      chipPath(g, gm);
      g.fillStyle = gray(v - 66);
      g.fill();
    }
    if (t.crack >= 0 && s >= 18) {
      tileCrackPath(g, t, x, y, w, h);
      g.strokeStyle = gray(v - 46);
      g.lineWidth = LW * 0.8;
      g.stroke();
    }
    if (cfg.panel) paintPanelFeatures(g, t, x, y, w, h, cfg, true);
  }

  /* 面板分格/缝底保持低 |
     吊顶板整体比缝隙高 */
  paintLongCracks(g, L, { longCracks: cfg.longCracks }, rng, K);
}

/* ------------------------------------------------------------------ *
 * 12. Spec（高光强度图，灰度）
 * ------------------------------------------------------------------ */
function paintSpec(g, L, cfg, rng, nz, wetMask, grunge, K) {
  const W = L.W, H = L.H, b = L.b, s = L.s, T = L.T;
  const groutV = cfg.specGrout == null ? 44 : cfg.specGrout;
  const baseV = cfg.specBase == null ? 208 : cfg.specBase;

  g.fillStyle = gray(groutV);
  g.fillRect(0, 0, W, H);

  for (let k = 0; k < T.length; k++) {
    const t = T[k];
    const x = t.x + b + t.ox, y = t.y + b + t.oy;
    const w = t.w - 2 * b, h = t.h - 2 * b;
    if (w <= 0.5 || h <= 0.5) continue;
    let v = baseV + t.lum * 11;
    if (t.wet) v += 20;
    if (s >= 40) {
      const gr = g.createRadialGradient(x + w * 0.4, y + h * 0.34, w * 0.02, x + w * 0.5, y + h * 0.5, w * 0.8);
      gr.addColorStop(0, gray(Math.min(255, v + 26)));
      gr.addColorStop(0.6, gray(v));
      gr.addColorStop(1, gray(v - 30));
      g.fillStyle = gr;
    } else {
      g.fillStyle = gray(v);
    }
    g.fillRect(x, y, w, h);

    if (t.chip >= 0 && s >= 12) {
      const gm = chipGeom(t, x, y, w, h);
      chipPath(g, gm);
      g.fillStyle = gray(groutV + 14);
      g.fill();
    }
    if (t.crack >= 0 && s >= 18) {
      tileCrackPath(g, t, x, y, w, h);
      g.strokeStyle = gray(groutV + 26);
      g.lineWidth = Math.max(1, 1.0 / K);
      g.stroke();
    }
  }

  /* 湿膜 / 干燥区 */
  drawField(g, wetMask, W, H, cfg.wetA == null ? 0.5 : cfg.wetA, 'lighter', cfg.mirror);
  if (grunge) drawField(g, grunge.medium, W, H, cfg.dryA == null ? 0.34 : cfg.dryA, 'multiply', !cfg.mirror);

  /* 垂直水痕 */
  const streakN = cfg.specStreaks || 0;
  for (let i = 0; i < streakN; i++) {
    const x = rng() * W;
    const w = rr(rng, W * 0.004, W * 0.02);
    const y0 = rng() * H;
    const len = rr(rng, H * 0.12, H * 0.55);
    const a = rr(rng, 0.10, 0.24);
    wrapped(W, H, x + w * 0.5, y0 + len * 0.5, len * 0.5 + w, function (dx, dy) {
      g.save(); g.translate(dx, dy);
      const grd = g.createLinearGradient(0, y0, 0, y0 + len);
      grd.addColorStop(0, 'rgba(255,255,255,0)');
      grd.addColorStop(0.2, 'rgba(255,255,255,' + a + ')');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(x, y0, w, len);
      g.restore();
    });
  }

  if (cfg.laneLines) {
    paintLaneLines(g, L, cfg, rng, nz, 'spec');
  }
}

/* ------------------------------------------------------------------ *
 * 13. 通用瓷砖家族构建
 * ------------------------------------------------------------------ */
function buildTileFamily(name, cfg, sizes, seed, grunge, wetMask, grainCv) {
  const rng = rngFor(seed, name + ':layout');
  const nz = makeNoise((seed ^ hashStr(name + ':nz')) >>> 0);
  const nx = cfg.nx, ny = cfg.ny || cfg.nx;
  const W = sizes.map, H = sizes.mapH || sizes.map;
  const L = makeLayout(W, H, nx, ny, rng, cfg);

  const mapC = cnv(W, H);
  const gMap = mapC.getContext('2d');
  paintAlbedo(gMap, L, cfg, rngFor(seed, name + ':a'), nz, grunge);
  applyGrain(gMap, W, H, grainCv, cfg.grainA == null ? 0.11 : cfg.grainA, 'overlay', 1);
  applyGrain(gMap, W, H, grainCv, 0.06, 'overlay', 2);

  let bumpC = null;
  if (sizes.bump) {
    const bw = sizes.bump, bh = sizes.bumpH || sizes.bump;
    bumpC = cnv(bw, bh);
    const gb = bumpC.getContext('2d');
    const K = bw / W;
    gb.setTransform(K, 0, 0, K, 0, 0);
    paintBump(gb, L, cfg, rngFor(seed, name + ':b'), nz, grunge, K);
    gb.setTransform(1, 0, 0, 1, 0, 0);
    applyGrain(gb, bw, bh, grainCv, 0.22, 'overlay', 1);
  }

  let specC = null;
  if (sizes.spec) {
    const sw = sizes.spec, sh = sizes.specH || sizes.spec;
    specC = cnv(sw, sh);
    const gsp = specC.getContext('2d');
    const K = sw / W;
    gsp.setTransform(K, 0, 0, K, 0, 0);
    paintSpec(gsp, L, cfg, rngFor(seed, name + ':s'), nz, wetMask, grunge, K);
    gsp.setTransform(1, 0, 0, 1, 0, 0);
    applyGrain(gsp, sw, sh, grainCv, 0.08, 'overlay', 2);
  }
  return { map: mapC, bump: bumpC, spec: specC };
}

/* ------------------------------------------------------------------ *
 * 14. 木纹（桑拿松木）
 * ------------------------------------------------------------------ */
function buildWood(sizes, seed, grainCv) {
  const rng = rngFor(seed, 'wood');
  const nz = makeNoise((seed ^ hashStr('wood:nz')) >>> 0);
  const W = sizes.map;
  const nP = 6, ph = W / nP;
  const gap = Math.max(1.6, ph * 0.03);
  const base = [178, 150, 116];

  const mapC = cnv(W, W), g = mapC.getContext('2d');
  g.fillStyle = rgbStr([96, 74, 52]);
  g.fillRect(0, 0, W, W);

  for (let p = 0; p < nP; p++) {
    const y = p * ph;
    const lum = rng() * 2 - 1;
    const warm = rng() * 2 - 1;
    const col = [base[0] + lum * 10 + warm * 4, base[1] + lum * 9 + warm * 2, base[2] + lum * 8 - warm * 3];
    g.fillStyle = rgbStr(col);
    g.fillRect(0, y + gap, W, ph - 2 * gap);

    /* 板内长纹：整数周期正弦，U 方向无缝 */
    const lines = 16 + ((rng() * 14) | 0);
    for (let k = 0; k < lines; k++) {
      const y0 = y + gap + 1 + rng() * (ph - 2 * gap - 2);
      const amp = rr(rng, 0.4, 2.0);
      const period = 1 + ((rng() * 4) | 0);
      const phase = rng() * TAU;
      const dark = rng() < 0.72;
      const a = 0.02 + rng() * 0.075;
      g.strokeStyle = dark ? rgbaStr([92, 66, 40], a) : rgbaStr([226, 200, 162], a * 1.15);
      g.lineWidth = rr(rng, 0.6, 1.9);
      g.beginPath();
      for (let x = 0; x <= W; x += 8) {
        const yy = y0 + Math.sin((x / W) * TAU * period + phase) * amp;
        if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
      }
      g.stroke();
    }

    /* 板缝 */
    g.fillStyle = 'rgba(74, 53, 33, 0.6)';
    g.fillRect(0, y, W, Math.max(1, gap * 0.7));
    g.fillStyle = 'rgba(236, 210, 172, 0.18)';
    g.fillRect(0, y + Math.max(1, gap * 0.7), W, 1);
  }

  /* 木节 */
  for (let k = 0; k < 4; k++) {
    const x = rng() * W, y = rng() * W;
    const r = rr(rng, W * 0.006, W * 0.016);
    wrapped(W, W, x, y, r * 3, function (dx, dy) {
      g.save(); g.translate(dx, dy);
      for (let q = 3; q >= 0; q--) {
        g.strokeStyle = rgbaStr([104, 76, 46], 0.12 + q * 0.05);
        g.lineWidth = 1;
        g.beginPath(); g.ellipse(x, y, r * (0.35 + q * 0.28), r * (0.22 + q * 0.2), 0.4, 0, TAU); g.stroke();
      }
      g.fillStyle = 'rgba(96, 66, 38, 0.4)';
      g.beginPath(); g.ellipse(x, y, r * 0.3, r * 0.2, 0.4, 0, TAU); g.fill();
      g.restore();
    });
  }

  /* 大面积污垢 */
  const grunge = makeGrunge((seed ^ 0x777) >>> 0, 'wood');
  drawField(g, grunge.medium, W, W, 0.5, 'multiply', false);
  drawField(g, grunge.large, W, W, 0.3, 'multiply', true);
  applyGrain(g, W, W, grainCv, 0.1, 'overlay', 1);

  /* bump */
  const bw = sizes.bump;
  const bumpC = cnv(bw, bw), gb = bumpC.getContext('2d');
  const K = bw / W;
  gb.setTransform(K, 0, 0, K, 0, 0);
  gb.fillStyle = gray(78); gb.fillRect(0, 0, W, W);
  for (let p = 0; p < nP; p++) {
    const y = p * ph;
    gb.fillStyle = gray(196 + ((p * 37) % 13) - 6);
    gb.fillRect(0, y + gap, W, ph - 2 * gap);
    gb.fillStyle = gray(60);
    gb.fillRect(0, y, W, Math.max(1, gap * 0.8));
    /* 纹理微起伏 */
    const lum2 = mulberry32((seed ^ (p * 977 + 13)) >>> 0);
    for (let k = 0; k < 14; k++) {
      const y0 = y + gap + 1 + lum2() * (ph - 2 * gap - 2);
      const amp = 0.5 + lum2() * 1.6;
      const period = 1 + ((lum2() * 4) | 0);
      const phase = lum2() * TAU;
      gb.strokeStyle = gray(176);
      gb.lineWidth = 0.9;
      gb.beginPath();
      for (let x = 0; x <= W; x += 8) {
        const yy = y0 + Math.sin((x / W) * TAU * period + phase) * amp;
        if (x === 0) gb.moveTo(x, yy); else gb.lineTo(x, yy);
      }
      gb.stroke();
    }
  }
  gb.setTransform(1, 0, 0, 1, 0, 0);
  applyGrain(gb, bw, bw, grainCv, 0.2, 'overlay', 1);

  /* spec */
  const sw = sizes.spec;
  const specC = cnv(sw, sw), gs = specC.getContext('2d');
  gs.setTransform(sw / W, 0, 0, sw / W, 0, 0);
  gs.fillStyle = gray(52); gs.fillRect(0, 0, W, W);
  for (let p = 0; p < nP; p++) {
    const y = p * ph;
    gs.fillStyle = gray(96);
    gs.fillRect(0, y + gap, W, ph - 2 * gap);
    gs.fillStyle = gray(58);
    gs.fillRect(0, y, W, Math.max(1, gap * 0.8));
  }
  drawField(gs, grunge.medium, W, W, 0.5, 'lighter', false);
  gs.setTransform(1, 0, 0, 1, 0, 0);
  applyGrain(gs, sw, sw, grainCv, 0.1, 'overlay', 2);

  return { map: mapC, bump: bumpC, spec: specC };
}

/* ------------------------------------------------------------------ *
 * 15. 混凝土（锅炉房）
 * ------------------------------------------------------------------ */
function buildConcrete(sizes, seed, grunge, grainCv) {
  const rng = rngFor(seed, 'concrete');
  const nz = makeNoise((seed ^ hashStr('concrete:nz')) >>> 0);
  const W = sizes.map;
  const base = [172, 175, 172];

  const mapC = cnv(W, W), g = mapC.getContext('2d');
  g.fillStyle = rgbStr(base);
  g.fillRect(0, 0, W, W);

  drawField(g, grunge.large, W, W, 0.6, 'multiply', false);
  drawField(g, grunge.medium, W, W, 0.5, 'multiply', true);

  /* 骨料颗粒 */
  const dots = Math.round(W * W / 380);
  for (let k = 0; k < dots; k++) {
    const x = rng() * W, y = rng() * W;
    const r = rr(rng, 0.5, 2.2);
    const pale = rng() < 0.45;
    const a = rr(rng, 0.10, 0.34);
    wrapped(W, W, x, y, r + 1, function (dx, dy) {
      g.fillStyle = pale ? rgbaStr([222, 224, 216], a) : rgbaStr([92, 98, 94], a);
      g.beginPath(); g.arc(x + dx, y + dy, r, 0, TAU); g.fill();
    });
  }
  /* 较大的骨料/碎石 */
  for (let k = 0; k < Math.round(W / 5); k++) {
    const x = rng() * W, y = rng() * W;
    const r = rr(rng, 1.6, 4.4);
    const a = rr(rng, 0.07, 0.2);
    wrapped(W, W, x, y, r + 1, function (dx, dy) {
      g.fillStyle = rgbaStr([126, 130, 122], a);
      g.beginPath(); g.ellipse(x + dx, y + dy, r, r * rr(rng, 0.6, 0.95), rng() * TAU, 0, TAU); g.fill();
    });
  }

  /* 气孔/麻点 */
  for (let k = 0; k < Math.round(W / 3); k++) {
    const x = rng() * W, y = rng() * W;
    const r = rr(rng, 0.7, 2.6);
    const a = rr(rng, 0.12, 0.34);
    wrapped(W, W, x, y, r + 1, function (dx, dy) {
      g.fillStyle = rgbaStr([86, 90, 86], a);
      g.beginPath(); g.arc(x + dx, y + dy, r, 0, TAU); g.fill();
      g.fillStyle = 'rgba(226,228,220,0.20)';
      g.beginPath(); g.arc(x + dx - r * 0.35, y + dy - r * 0.35, r * 0.5, 0, TAU); g.fill();
    });
  }

  /* 泛碱竖向条纹 */
  for (let k = 0; k < 26; k++) {
    const x = rng() * W;
    const w = rr(rng, W * 0.004, W * 0.02);
    const y0 = rng() * W;
    const len = rr(rng, W * 0.15, W * 0.7);
    const a = rr(rng, 0.02, 0.07);
    wrapped(W, W, x + w * 0.5, y0 + len * 0.5, len * 0.5 + w, function (dx, dy) {
      g.save(); g.translate(dx, dy);
      const grd = g.createLinearGradient(0, y0, 0, y0 + len);
      grd.addColorStop(0, 'rgba(232,232,220,0)');
      grd.addColorStop(0.2, 'rgba(232,232,220,' + a + ')');
      grd.addColorStop(1, 'rgba(232,232,220,0)');
      g.fillStyle = grd;
      g.fillRect(x, y0, w, len);
      g.restore();
    });
  }

  paintScuffs(g, { W: W, H: W }, { scuffs: 12 }, rng);
  paintLongCracks(g, { W: W, H: W }, { longCracks: 7 }, rng, 1);
  applyGrain(g, W, W, grainCv, 0.14, 'overlay', 1);
  applyGrain(g, W, W, grainCv, 0.08, 'overlay', 2);

  /* bump */
  const bw = sizes.bump;
  const bumpC = cnv(bw, bw), gb = bumpC.getContext('2d');
  const K = bw / W;
  gb.setTransform(K, 0, 0, K, 0, 0);
  gb.fillStyle = gray(190); gb.fillRect(0, 0, W, W);
  drawField(gb, grunge.fine, W, W, 0.55, 'overlay', false);

  const rng2 = rngFor(seed, 'concrete:b');
  for (let k = 0; k < Math.round(W * W / 520); k++) {
    const x = rng2() * W, y = rng2() * W;
    const r = rr(rng2, 0.6, 2.4);
    const pale = rng2() < 0.45;
    wrapped(W, W, x, y, r + 1, function (dx, dy) {
      gb.fillStyle = gray(pale ? 214 : 158);
      gb.beginPath(); gb.arc(x + dx, y + dy, r, 0, TAU); gb.fill();
    });
  }
  const rng3 = rngFor(seed, 'concrete:b2');
  for (let k = 0; k < Math.round(W / 3); k++) {
    const x = rng3() * W, y = rng3() * W;
    const r = rr(rng3, 0.7, 2.8);
    wrapped(W, W, x, y, r + 1, function (dx, dy) {
      gb.fillStyle = gray(128);
      gb.beginPath(); gb.arc(x + dx, y + dy, r, 0, TAU); gb.fill();
    });
  }
  paintLongCracks(gb, { W: W, H: W }, { longCracks: 7 }, rngFor(seed, 'concrete:bc'), K);
  gb.setTransform(1, 0, 0, 1, 0, 0);
  applyGrain(gb, bw, bw, grainCv, 0.26, 'overlay', 1);

  /* spec */
  const sw = sizes.spec;
  const specC = cnv(sw, sw), gs = specC.getContext('2d');
  gs.setTransform(sw / W, 0, 0, sw / W, 0, 0);
  gs.fillStyle = gray(72); gs.fillRect(0, 0, W, W);
  const wet = maskField(nz, 192, 7, 4, 0.48, 2.3);
  drawField(gs, wet, W, W, 0.55, 'lighter', false);
  drawField(gs, grunge.medium, W, W, 0.4, 'multiply', true);
  const rng4 = rngFor(seed, 'concrete:s');
  for (let k = 0; k < 16; k++) {
    const x = rng4() * W;
    const w = rr(rng4, W * 0.004, W * 0.018);
    const y0 = rng4() * W;
    const len = rr(rng4, W * 0.15, W * 0.6);
    wrapped(W, W, x + w * 0.5, y0 + len * 0.5, len * 0.5 + w, function (dx, dy) {
      gs.save(); gs.translate(dx, dy);
      const grd = gs.createLinearGradient(0, y0, 0, y0 + len);
      grd.addColorStop(0, 'rgba(255,255,255,0)');
      grd.addColorStop(0.25, 'rgba(255,255,255,0.16)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      gs.fillStyle = grd;
      gs.fillRect(x, y0, w, len);
      gs.restore();
    });
  }
  gs.setTransform(1, 0, 0, 1, 0, 0);
  applyGrain(gs, sw, sw, grainCv, 0.1, 'overlay', 2);

  return { map: mapC, bump: bumpC, spec: specC };
}

/* ------------------------------------------------------------------ *
 * 16. 锈蚀金属
 * ------------------------------------------------------------------ */
function buildMetal(sizes, seed, grunge, grainCv) {
  const rng = rngFor(seed, 'metal');
  const W = sizes.map;
  const base = [128, 141, 136];
  const rustCols = [[118, 79, 50], [138, 92, 58], [96, 63, 42]];

  const mapC = cnv(W, W), g = mapC.getContext('2d');
  g.fillStyle = rgbStr(base);
  g.fillRect(0, 0, W, W);

  /* 竖向刷痕 */
  for (let k = 0; k < 220; k++) {
    const x = rng() * W;
    const w = rr(rng, 0.8, 5);
    const a = rr(rng, 0.02, 0.07);
    const pale = rng() < 0.5;
    g.fillStyle = pale ? rgbaStr([200, 208, 202], a) : rgbaStr([78, 90, 86], a);
    g.fillRect(x, 0, w, W);
  }

  /* 锈斑 + 滴流 */
  const patches = [];
  const nP = 13;
  for (let k = 0; k < nP; k++) {
    const x = rng() * W, y = rng() * W;
    const r = rr(rng, W * 0.025, W * 0.09);
    const pts = [];
    const pn = 9;
    for (let q = 0; q < pn; q++) {
      pts.push(r * rr(rng, 0.55, 1.15));
    }
    patches.push({ x: x, y: y, r: r, pts: pts });
  }
  for (let pi = 0; pi < patches.length; pi++) {
    const p = patches[pi];
    wrapped(W, W, p.x, p.y, p.r * 1.5 + 4, function (dx, dy) {
      g.save(); g.translate(dx, dy);
      g.beginPath();
      for (let q = 0; q <= p.pts.length; q++) {
        const a = (q % p.pts.length) / p.pts.length * TAU;
        const rad = p.pts[q % p.pts.length];
        const px = p.x + Math.cos(a) * rad, py = p.y + Math.sin(a) * rad * 0.9;
        if (q === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
      const grd = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 1.15);
      grd.addColorStop(0, 'rgba(96, 62, 40, 0.85)');
      grd.addColorStop(0.45, 'rgba(122, 78, 48, 0.72)');
      grd.addColorStop(0.8, 'rgba(146, 100, 62, 0.5)');
      grd.addColorStop(1, 'rgba(150, 110, 70, 0)');
      g.fillStyle = grd;
      g.fill();
      /* 锈斑边缘的碎漆 */
      g.strokeStyle = 'rgba(206, 212, 206, 0.22)';
      g.lineWidth = 1.2;
      g.stroke();
      g.restore();
    });
    /* 滴流 */
    const drips = 2 + ((rng() * 4) | 0);
    for (let d = 0; d < drips; d++) {
      const dx0 = p.x + rr(rng, -p.r * 0.7, p.r * 0.7);
      const y0 = p.y + p.r * rr(rng, 0.2, 0.9);
      const len = rr(rng, W * 0.05, W * 0.3);
      const w = rr(rng, 1.4, 4.6);
      const a = rr(rng, 0.18, 0.45);
      const col = rustCols[(rng() * rustCols.length) | 0];
      wrapped(W, W, dx0, y0 + len * 0.5, len * 0.5 + w + 4, function (tx, ty) {
        g.save(); g.translate(tx, ty);
        const grd = g.createLinearGradient(0, y0, 0, y0 + len);
        grd.addColorStop(0, rgbaStr(col, a));
        grd.addColorStop(0.6, rgbaStr(col, a * 0.55));
        grd.addColorStop(1, rgbaStr(col, 0));
        g.fillStyle = grd;
        g.fillRect(dx0 - w * 0.5, y0, w, len);
        g.restore();
      });
    }
  }

  /* 锈点 */
  for (let k = 0; k < Math.round(W / 1.6); k++) {
    const x = rng() * W, y = rng() * W;
    const r = rr(rng, 0.5, 1.9);
    const a = rr(rng, 0.1, 0.4);
    const col = rustCols[(rng() * rustCols.length) | 0];
    wrapped(W, W, x, y, r + 1, function (dx, dy) {
      g.fillStyle = rgbaStr(col, a);
      g.beginPath(); g.arc(x + dx, y + dy, r, 0, TAU); g.fill();
    });
  }

  /* 划痕 */
  for (let k = 0; k < 40; k++) {
    const x = rng() * W, y = rng() * W;
    const len = rr(rng, W * 0.03, W * 0.3);
    const ang = rr(rng, -0.35, 0.35) + (rng() < 0.35 ? Math.PI / 2 : 0);
    const a = rr(rng, 0.05, 0.2);
    const pale = rng() < 0.6;
    wrapped(W, W, x + Math.cos(ang) * len * 0.5, y + Math.sin(ang) * len * 0.5, len * 0.5 + 2, function (dx, dy) {
      g.strokeStyle = pale ? rgbaStr([216, 222, 214], a) : rgbaStr([60, 68, 64], a);
      g.lineWidth = rr(rng, 0.6, 1.6);
      g.beginPath(); g.moveTo(x + dx, y + dy);
      g.lineTo(x + dx + Math.cos(ang) * len, y + dy + Math.sin(ang) * len);
      g.stroke();
    });
  }

  drawField(g, grunge.medium, W, W, 0.5, 'multiply', false);
  drawField(g, grunge.large, W, W, 0.35, 'multiply', true);
  applyGrain(g, W, W, grainCv, 0.12, 'overlay', 1);

  /* bump */
  const bw = sizes.bump;
  const bumpC = cnv(bw, bw), gb = bumpC.getContext('2d');
  const K = bw / W;
  gb.setTransform(K, 0, 0, K, 0, 0);
  gb.fillStyle = gray(182); gb.fillRect(0, 0, W, W);
  drawField(gb, grunge.fine, W, W, 0.5, 'overlay', false);
  for (let pi = 0; pi < patches.length; pi++) {
    const p = patches[pi];
    wrapped(W, W, p.x, p.y, p.r * 1.5 + 4, function (dx, dy) {
      gb.save(); gb.translate(dx, dy);
      gb.beginPath();
      for (let q = 0; q <= p.pts.length; q++) {
        const a = (q % p.pts.length) / p.pts.length * TAU;
        const rad = p.pts[q % p.pts.length] * 0.92;
        const px = p.x + Math.cos(a) * rad, py = p.y + Math.sin(a) * rad * 0.9;
        if (q === 0) gb.moveTo(px, py); else gb.lineTo(px, py);
      }
      gb.closePath();
      gb.fillStyle = gray(150);
      gb.fill();
      gb.restore();
    });
  }
  paintLongCracks(gb, { W: W, H: W }, { longCracks: 5 }, rngFor(seed, 'metal:bc'), K);
  gb.setTransform(1, 0, 0, 1, 0, 0);
  applyGrain(gb, bw, bw, grainCv, 0.24, 'overlay', 1);

  /* spec */
  const sw = sizes.spec;
  const specC = cnv(sw, sw), gs = specC.getContext('2d');
  gs.setTransform(sw / W, 0, 0, sw / W, 0, 0);
  gs.fillStyle = gray(150); gs.fillRect(0, 0, W, W);
  for (let pi = 0; pi < patches.length; pi++) {
    const p = patches[pi];
    wrapped(W, W, p.x, p.y, p.r * 1.5 + 4, function (dx, dy) {
      gs.save(); gs.translate(dx, dy);
      gs.beginPath();
      for (let q = 0; q <= p.pts.length; q++) {
        const a = (q % p.pts.length) / p.pts.length * TAU;
        const rad = p.pts[q % p.pts.length] * 1.02;
        const px = p.x + Math.cos(a) * rad, py = p.y + Math.sin(a) * rad * 0.9;
        if (q === 0) gs.moveTo(px, py); else gs.lineTo(px, py);
      }
      gs.closePath();
      gs.fillStyle = gray(34);
      gs.fill();
      gs.restore();
    });
  }
  drawField(gs, maskField(makeNoise((seed ^ 0x5a5) >>> 0), 128, 6, 4, 0.5, 0.9), W, W, 0.35, 'lighter', false);
  gs.setTransform(1, 0, 0, 1, 0, 0);
  applyGrain(gs, sw, sw, grainCv, 0.12, 'overlay', 2);

  return { map: mapC, bump: bumpC, spec: specC };
}

/* ------------------------------------------------------------------ *
 * 17. 叠加贴花 / 水法线
 * ------------------------------------------------------------------ */
function buildWaterline(seed) {
  const W = 1024, H = 256, LW = 512, LH = 128;
  const nz = makeNoise((seed ^ hashStr('waterline:nz')) >>> 0);
  const low = fieldCanvas(LW, LH, function (u, v, d, i) {
    const n1 = fbm(nz, u, v * 0.5, 8, 4) * 0.5 + 0.5;
    const n2 = fbm(nz, u + 2.7, v * 2.0, 24, 3) * 0.5 + 0.5;
    const wob = (n2 - 0.5) * 0.055;
    const band = 1 - clamp01(Math.abs(v - 0.5 - wob) / 0.115);
    const scum = band * (0.35 + 0.65 * n1);
    const drips = v > 0.5 ? clamp01((n2 - 0.42) * 2.4) * clamp01((v - 0.5) / 0.32) * 0.45 : 0;
    const a = clamp01(scum * 0.62 + drips * 0.55);
    const dark = scum * 0.75 + drips * 0.35;
    d[i] = px2(78 - 18 * dark);
    d[i + 1] = px2(92 - 14 * dark);
    d[i + 2] = px2(80 - 12 * dark);
    d[i + 3] = px2(a * 235);
  });
  const c = cnv(W, H), g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.drawImage(low, 0, 0, W, H);

  /* 泡沫/浮渣颗粒 */
  const rng = rngFor(seed, 'waterline');
  for (let k = 0; k < 260; k++) {
    const x = rng() * W;
    const y = H * 0.5 + (rng() + rng() + rng() - 1.5) * H * 0.09;
    const r = rr(rng, 0.6, 2.6);
    const pale = rng() < 0.62;
    const a = rr(rng, 0.05, 0.34);
    wrapped(W, H, x, y, r + 1, function (dx, dy) {
      g.fillStyle = pale ? rgbaStr([206, 212, 196], a) : rgbaStr([52, 66, 56], a * 0.9);
      g.beginPath(); g.arc(x + dx, y + dy, r, 0, TAU); g.fill();
    });
  }
  /* 竖向流痕 */
  for (let k = 0; k < 50; k++) {
    const x = rng() * W;
    const w = rr(rng, 1, 5);
    const y0 = H * 0.52 + rng() * H * 0.05;
    const len = rr(rng, H * 0.08, H * 0.4);
    const a = rr(rng, 0.05, 0.2);
    wrapped(W, H, x, y0 + len * 0.5, len * 0.5 + w, function (dx, dy) {
      g.save(); g.translate(dx, dy);
      const grd = g.createLinearGradient(0, y0, 0, y0 + len);
      grd.addColorStop(0, 'rgba(70,86,70,' + a + ')');
      grd.addColorStop(1, 'rgba(70,86,70,0)');
      g.fillStyle = grd;
      g.fillRect(x, y0, w, len);
      g.restore();
    });
  }
  return c;
}

function buildRustOverlay(seed) {
  const W = 512;
  const nz = makeNoise((seed ^ hashStr('rustov:nz')) >>> 0);
  const c = cnv(W, W), g = c.getContext('2d');
  const rng = rngFor(seed, 'rustov');
  const cols = [[112, 74, 48], [136, 92, 58], [92, 62, 40]];
  for (let k = 0; k < 26; k++) {
    const x = rng() * W, y = rng() * W * 0.5;
    const w = rr(rng, 1.5, 7);
    const len = rr(rng, W * 0.08, W * 0.5);
    const a = rr(rng, 0.12, 0.45);
    const col = cols[(rng() * cols.length) | 0];
    wrapped(W, W, x, y + len * 0.5, len * 0.5 + w + 2, function (dx, dy) {
      g.save(); g.translate(dx, dy);
      const grd = g.createLinearGradient(0, y, 0, y + len);
      grd.addColorStop(0, rgbaStr(col, a));
      grd.addColorStop(0.35, rgbaStr(col, a * 0.6));
      grd.addColorStop(1, rgbaStr(col, 0));
      g.fillStyle = grd;
      g.fillRect(x, y, w, len);
      g.restore();
    });
  }
  /* 锈斑团 */
  for (let k = 0; k < 22; k++) {
    const x = rng() * W, y = rng() * W;
    const r = rr(rng, 4, 26);
    const a = rr(rng, 0.10, 0.4);
    const col = cols[(rng() * cols.length) | 0];
    wrapped(W, W, x, y, r + 2, function (dx, dy) {
      const grd = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      grd.addColorStop(0, rgbaStr(col, a));
      grd.addColorStop(0.7, rgbaStr(col, a * 0.4));
      grd.addColorStop(1, rgbaStr(col, 0));
      g.fillStyle = grd;
      g.beginPath(); g.arc(x + dx, y + dy, r, 0, TAU); g.fill();
    });
  }
  /* 细锈点 */
  for (let k = 0; k < 900; k++) {
    const x = rng() * W, y = rng() * W;
    const r = rr(rng, 0.5, 1.6);
    const col = cols[(rng() * cols.length) | 0];
    wrapped(W, W, x, y, r + 1, function (dx, dy) {
      g.fillStyle = rgbaStr(col, rr(rng, 0.1, 0.5));
      g.beginPath(); g.arc(x + dx, y + dy, r, 0, TAU); g.fill();
    });
  }
  return c;
}

function buildGrimeOverlay(seed) {
  const W = 512;
  const nz = makeNoise((seed ^ hashStr('grimeov:nz')) >>> 0);
  const low = fieldCanvas(192, 192, function (u, v, d, i) {
    const n1 = fbm(nz, u, v, 5, 5) * 0.5 + 0.5;
    const n2 = fbm(nz, u + 1.7, v + 4.3, 17, 4) * 0.5 + 0.5;
    const m = n1 * 0.7 + n2 * 0.3;
    const a = smoothstep(0.42, 0.78, m);
    d[i] = px2(62); d[i + 1] = px2(74); d[i + 2] = px2(66);
    d[i + 3] = px2(a * 220);
  });
  const c = cnv(W, W), g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.drawImage(low, 0, 0, W, W);
  const rng = rngFor(seed, 'grimeov');
  for (let k = 0; k < 20; k++) {
    const x = rng() * W, y = rng() * W;
    const len = rr(rng, W * 0.05, W * 0.35);
    const ang = rng() * TAU;
    const a = rr(rng, 0.04, 0.13);
    wrapped(W, W, x + Math.cos(ang) * len * 0.5, y + Math.sin(ang) * len * 0.5, len * 0.5 + 4, function (dx, dy) {
      g.strokeStyle = 'rgba(60,72,64,' + a + ')';
      g.lineWidth = rr(rng, 2, 8);
      g.beginPath(); g.moveTo(x + dx, y + dy);
      g.lineTo(x + dx + Math.cos(ang) * len, y + dy + Math.sin(ang) * len);
      g.stroke();
    });
  }
  return c;
}

function buildWaterNormal(seed, size) {
  const nz = makeNoise((seed ^ hashStr('waternorm')) >>> 0);
  const h = new Float32Array(size * size);
  const str = 2.4;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      h[y * size + x] = fbm(nz, u, v, 6, 4) * 0.72 + fbm(nz, u + 0.31, v + 0.77, 18, 3) * 0.28;
    }
  }
  const c = cnv(size, size), g = c.getContext('2d');
  const img = g.createImageData(size, size), d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size, xp = (x + 1) % size;
      const ym = (y - 1 + size) % size, yp = (y + 1) % size;
      const dx = (h[y * size + xp] - h[y * size + xm]) * str;
      const dy = (h[yp * size + x] - h[ym * size + x]) * str;
      let nx = -dx, ny = -dy, nzv = 1;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nzv * nzv);
      nx *= inv; ny *= inv; nzv *= inv;
      const i = (y * size + x) * 4;
      d[i] = px2((nx * 0.5 + 0.5) * 255);
      d[i + 1] = px2((ny * 0.5 + 0.5) * 255);
      d[i + 2] = px2((nzv * 0.5 + 0.5) * 255);
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/* ------------------------------------------------------------------ *
 * 18. 纹理包装
 * ------------------------------------------------------------------ */
function mkTexture(canvas, srgb, aniso) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 1);
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/* 兼容兜底：某个图集出错时仍返回可用贴图 */
function fallbackSet(scale, color, size) {
  const c = cnv(size, size), g = c.getContext('2d');
  g.fillStyle = rgbStr(color);
  g.fillRect(0, 0, size, size);
  return { map: c, bump: null, spec: null };
}

/* ==================================================================== *
 * 导出
 * ==================================================================== */
export const SCALES = {
  wall: 5.12, deck: 5.12, poolWall: 2.56, poolFloor: null, ceiling: 2.4,
  corridor: 3.84, coping: 0.8, kidsTile: 2.4, wood: 2.4, concrete: 4.0, metalRust: 2.0,
  waterline: 4.0, rust: 1.2, grime: 3.0
};

export function buildTextures(opts) {
  const o = opts || {};
  const quality = o.quality === 'low' ? 'low' : 'high';
  let aniso = o.aniso == null ? 8 : (o.aniso | 0);
  aniso = Math.max(1, Math.min(16, aniso));
  const seed = (o.seed == null ? 1997 : o.seed) >>> 0;
  const HI = quality === 'high';
  const S = function (n) { return HI ? n : Math.max(64, Math.round(n / 2)); };

  const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

  const grainCv = grainCanvas(256, mulberry32((seed ^ 0x51ed) >>> 0));
  const grungeA = makeGrunge(seed, 'A');
  const grungeB = makeGrunge(seed, 'B');
  const wetMask = maskField(makeNoise((seed ^ 0xa11) >>> 0), 192, 7, 4, 0.46, 0.53);

  const TEX = {};

  function register(key, canvases, scale, extra) {
    const out = { map: mkTexture(canvases.map, true, aniso), scale: scale };
    if (canvases.bump) out.bump = mkTexture(canvases.bump, false, aniso);
    if (canvases.spec) out.spec = mkTexture(canvases.spec, false, aniso);
    if (extra) { for (const k in extra) out[k] = extra[k]; }
    TEX[key] = out;
    return out;
  }
  function guarded(key, color, size, scale, fn, extra) {
    try {
      const r = fn();
      return register(key, r, scale, extra);
    } catch (err) {
      if (typeof console !== 'undefined') console.error('[textures] ' + key + ' failed', err);
      return register(key, fallbackSet(scale, color, size), scale, extra);
    }
  }

  /* ---- 墙砖 ---- */
  const wallCfg = {
    base: [216, 225, 226], grout: [150, 164, 166], chipCol: [199, 206, 203],
    tint: [-2.2, -0.6, 3.0], jit: 6, accent: 0.035, accentCol: [196, 215, 218],
    groutFrac: 0.055, mold: 0.55, chip: 0.10, crack: 0.055, wet: 0.30,
    scuffs: 16, drips: 9, longCracks: 3, stainA: 0.38, stainB: 0.26,
    bumpBase: 200, bumpGrout: 82, specBase: 212, specGrout: 46, specStreaks: 14,
    nx: 16, mirror: false, mirror2: true
  };
  guarded('wall', [214, 222, 223], S(512), SCALES.wall, function () {
    return buildTileFamily('wall', wallCfg, { map: S(1024), bump: S(1024), spec: S(1024) }, seed, grungeA, wetMask, grainCv);
  });

  /* ---- 池边地砖 ---- */
  const deckCfg = {
    base: [205, 216, 219], grout: [139, 154, 157], chipCol: [190, 197, 194],
    tint: [-2.4, -0.5, 3.0], jit: 7.5, accent: 0.022, accentCol: [184, 203, 208],
    groutFrac: 0.055, mold: 0.85, chip: 0.14, crack: 0.06, wet: 0.34,
    scuffs: 34, drips: 6, longCracks: 4, stainA: 0.46, stainB: 0.32,
    bumpBase: 198, bumpGrout: 80, specBase: 206, specGrout: 42, specStreaks: 8,
    nx: 16, mirror: true, mirror2: false
  };
  guarded('deck', [203, 214, 217], S(512), SCALES.deck, function () {
    return buildTileFamily('deck', deckCfg, { map: S(1024), bump: S(1024), spec: S(1024) }, seed, grungeB, wetMask, grainCv);
  });

  /* ---- 池壁马赛克 ---- */
  const poolWallCfg = {
    base: [178, 206, 213], grout: [122, 146, 153], chipCol: [168, 190, 193],
    tint: [-3.6, -0.4, 4.6], jit: 9, accent: 0.07, accentCol: [150, 187, 199],
    groutFrac: 0.075, mold: 0.62, chip: 0.05, crack: 0.035, wet: 0.52,
    scuffs: 10, drips: 4, longCracks: 2, stainA: 0.30, stainB: 0.22,
    bumpBase: 198, bumpGrout: 74, specBase: 216, specGrout: 40, specStreaks: 26,
    nx: 32, mirror: false, mirror2: false
  };
  guarded('poolWall', [176, 203, 210], S(512), SCALES.poolWall, function () {
    return buildTileFamily('poolWall', poolWallCfg, { map: S(1024), bump: S(1024), spec: S(1024) }, seed, grungeA, wetMask, grainCv);
  });

  /* ---- 池底（唯一 2048x1024） ---- */
  const floorW = HI ? 2048 : 1024, floorH = HI ? 1024 : 512;
  const floorBumpW = HI ? 1024 : 512, floorBumpH = HI ? 512 : 256;
  const poolFloorCfg = {
    base: [168, 198, 207], grout: [116, 141, 149], chipCol: [156, 182, 188],
    tint: [-4.0, -0.4, 5.0], jit: 10, accent: 0.08, accentCol: [142, 181, 193],
    groutFrac: 0.06, mold: 0.5, chip: 0.04, crack: 0.03, wet: 0.62,
    scuffs: 22, drips: 0, longCracks: 6, stainA: 0.34, stainB: 0.26,
    bumpBase: 198, bumpGrout: 76, specBase: 218, specGrout: 38, specStreaks: 0,
    nx: 96, ny: 48, laneLines: true, laneColor: [34, 64, 84], edgeGrime: true,
    mirror: false, mirror2: true
  };
  guarded('poolFloor', [170, 199, 207], floorW, null, function () {
    return buildTileFamily('poolFloor', poolFloorCfg, {
      map: floorW, mapH: floorH, bump: floorBumpW, bumpH: floorBumpH, spec: floorBumpW, specH: floorBumpH
    }, seed, grungeB, wetMask, grainCv);
  }, { unique: true });

  /* ---- 吊顶矿棉板 ---- */
  const ceilCfg = {
    base: [227, 228, 222], grout: [196, 199, 194], chipCol: [210, 212, 206],
    tint: [0.6, 0.3, -0.6], jit: 3.2, accent: 0, groutFrac: 0.02,
    mold: 0.30, chip: 0.04, crack: 0.0, wet: 0.04, panel: true, glaze: false,
    scuffs: 4, drips: 3, longCracks: 0, stainA: 0.20, stainB: 0.16,
    bumpBase: 208, bumpGrout: 120, specBase: 58, specGrout: 34, specStreaks: 0,
    nx: 4, mirror: true, mirror2: false, speck: false
  };
  guarded('ceiling', [226, 227, 221], S(512), SCALES.ceiling, function () {
    return buildTileFamily('ceiling', ceilCfg, { map: S(1024), bump: S(512), spec: S(512) }, seed, grungeA, wetMask, grainCv);
  });

  /* ---- 走廊墙砖（更脏） ---- */
  const corCfg = {
    base: [207, 218, 220], grout: [130, 146, 150], chipCol: [188, 197, 195],
    tint: [-2.0, -0.4, 2.8], jit: 8, accent: 0.02, accentCol: [182, 202, 205],
    groutFrac: 0.05, mold: 1.0, chip: 0.12, crack: 0.08, wet: 0.3,
    scuffs: 26, drips: 14, longCracks: 4, stainA: 0.52, stainB: 0.36,
    bumpBase: 198, bumpGrout: 78, specBase: 198, specGrout: 40, specStreaks: 10,
    nx: 12, mirror: false, mirror2: false
  };
  guarded('corridor', [205, 216, 218], S(512), SCALES.corridor, function () {
    return buildTileFamily('corridor', corCfg, { map: S(1024), bump: S(512), spec: S(512) }, seed, grungeB, wetMask, grainCv);
  });

  /* ---- 池沿压边石材 ---- */
  const copingCfg = {
    base: [219, 223, 219], grout: [188, 193, 189], chipCol: [206, 209, 204],
    tint: [0.5, 0.4, -0.5], jit: 4.5, groutFrac: 0.012, glaze: false,
    mold: 0.40, chip: 0.18, crack: 0.05, wet: 0.36, speck: true, speckScale: 1.5,
    scuffs: 8, drips: 2, longCracks: 1, stainA: 0.26, stainB: 0.2,
    bumpBase: 202, bumpGrout: 120, specBase: 128, specGrout: 60, specStreaks: 4,
    nx: 4, mirror: true, mirror2: false
  };
  guarded('coping', [218, 221, 218], S(256), SCALES.coping, function () {
    return buildTileFamily('coping', copingCfg, { map: S(512), bump: S(256), spec: S(256) }, seed, grungeA, wetMask, grainCv);
  });

  /* ---- 儿童池小砖 ---- */
  const kidsCfg = {
    base: [218, 234, 233], grout: [164, 186, 187], chipCol: [206, 220, 219],
    tint: [-1.2, 1.2, 1.4], jit: 4.5, alt: [[237, 241, 238], [198, 227, 229]],
    groutFrac: 0.06, mold: 0.55, chip: 0.08, crack: 0.03, wet: 0.45,
    scuffs: 8, drips: 3, longCracks: 1, stainA: 0.24, stainB: 0.2,
    bumpBase: 198, bumpGrout: 78, specBase: 216, specGrout: 44,
    nx: 16, mirror: false, mirror2: true
  };
  guarded('kidsTile', [218, 233, 232], S(512), SCALES.kidsTile, function () {
    return buildTileFamily('kidsTile', kidsCfg, { map: S(512), bump: S(256), spec: null }, seed, grungeA, wetMask, grainCv);
  });

  /* ---- 桑拿木 ---- */
  guarded('wood', [178, 150, 116], S(512), SCALES.wood, function () {
    return buildWood({ map: S(512), bump: S(256), spec: S(256) }, seed, grainCv);
  });

  /* ---- 混凝土 ---- */
  guarded('concrete', [172, 175, 172], S(512), SCALES.concrete, function () {
    return buildConcrete({ map: S(1024), bump: S(512), spec: S(512) }, seed, grungeB, grainCv);
  });

  /* ---- 锈金属 ---- */
  guarded('metalRust', [128, 141, 136], S(256), SCALES.metalRust, function () {
    return buildMetal({ map: S(512), bump: S(256), spec: S(256) }, seed, grungeA, grainCv);
  });

  /* ---- 叠加贴花 ---- */
  const waterlineTex = mkTexture(buildWaterline(seed), true, aniso);
  waterlineTex.userData = { scale: 4.0, scaleX: 4.0, scaleY: 1.0, role: 'waterline' };
  TEX.waterline = waterlineTex;

  const rustTex = mkTexture(buildRustOverlay(seed), true, aniso);
  rustTex.userData = { scale: 1.2, scaleX: 1.2, scaleY: 1.2, role: 'rust' };
  TEX.rust = rustTex;

  const grimeTex = mkTexture(buildGrimeOverlay(seed), true, aniso);
  grimeTex.userData = { scale: 3.0, scaleX: 3.0, scaleY: 3.0, role: 'grime' };
  TEX.grime = grimeTex;

  TEX.overlays = { waterline: waterlineTex, rust: rustTex, grime: grimeTex };

  /* ---- 水面法线 ---- */
  let wn = null;
  try {
    wn = mkTexture(buildWaterNormal(seed, 256), false, aniso);
    wn.userData = { scale: 2.0 };
  } catch (err) {
    if (typeof console !== 'undefined') console.error('[textures] waterNormal failed', err);
  }
  TEX.waterNormal = wn;

  const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  TEX.meta = {
    build: 'poolcore-textures', quality: quality, seed: seed, aniso: aniso,
    buildMs: Math.round(t1 - t0),
    poolFloorUV: 'U=X (30m), V=Z (15m); lane lines at V=0.2,0.4,0.6,0.8 (symmetric, V flip safe)',
    scales: SCALES
  };
  return TEX;
}

export default buildTextures;
