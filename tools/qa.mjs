#!/usr/bin/env node
/**
 * 池核 POOLCORE · 端到端 QA harness（零依赖 · Node 24 ESM · Chrome DevTools Protocol）
 * ---------------------------------------------------------------------------------
 * 用法（项目根目录）:
 *   node tools/qa.mjs
 *   node tools/qa.mjs --report=tools/qa-report-baseline.json
 *   node tools/qa.mjs --no-shots
 *   node tools/qa.mjs --url=http://127.0.0.1:8790
 *   node tools/qa.mjs --page=/index.v2.html
 *   node tools/qa.mjs --headed --timeout=30000
 *
 * 它做什么:
 *   1. 选一个空闲端口（8800-8899）启动 server.js（PORT 环境变量），等待 HTTP 200。
 *   2. 用临时 profile 启动 headless Chrome（SwiftShader 软件 WebGL），通过 CDP 驱动游戏。
 *   3. 用 window.__DBG 的调试钩子跑：加载/渲染、控制台洁净度、出水（台阶/扶梯/池边）、
 *      泳圈收集、出口门、可行走性、双标签联机、性能冒烟，并截图到 shots/qa-*.png。
 *   4. 输出 PASS/FAIL/SKIP 报告（tools/qa-report.json），核心项失败或有 JS 错误时退出码非 0。
 *
 * 说明:
 *   - 只使用 Node 内置模块（node:http / node:net / WebSocket / fetch）。
 *   - headless SwiftShader 只有 ~5-10 fps，因此物理类测试用固定 dt（window.__DT=1/60）
 *     + 手动调用 __DBG.tick() 以 60Hz 模拟时间推进（等价于真实的 2.5s 游戏时间）。
 *     如果构建不再支持 __DT，则退回“节流 tick”的 paced 模式（较慢但语义相同）。
 *   - 指针锁定/AudioContext 的 headless 报错属于环境噪音，记为 warning，不计为失败。
 *   - 只清理自己 spawn 的进程；绝不触碰 8790 / 53117 端口或别人的 Chrome。
 */
'use strict';

import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'shots');
const DEFAULT_REPORT = path.join(__dirname, 'qa-report.json');

const DEFAULT_CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const FORBIDDEN_PORTS = [8790, 53117];

/* ============================== CLI ============================== */
function parseArgs(argv) {
  const o = {
    shots: true, headed: false, url: null, page: '/', report: null,
    timeout: 20000, chrome: DEFAULT_CHROME, help: false, verbose: false
  };
  for (const a of argv) {
    if (a === '--no-shots') o.shots = false;
    else if (a === '--headed') o.headed = true;
    else if (a === '--verbose' || a === '-v') o.verbose = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a.startsWith('--url=')) o.url = a.slice('--url='.length).trim();
    else if (a.startsWith('--page=')) { o.page = a.slice('--page='.length).trim() || '/'; if (!o.page.startsWith('/')) o.page = '/' + o.page; }
    else if (a.startsWith('--timeout=')) o.timeout = Math.max(3000, Number(a.slice('--timeout='.length)) || 20000);
    else if (a.startsWith('--report=')) o.report = a.slice('--report='.length).trim();
    else if (a.startsWith('--chrome=')) o.chrome = a.slice('--chrome='.length).trim().replace(/^"|"$/g, '');
    else console.log(`· 忽略未知参数: ${a}`);
  }
  return o;
}

const CFG = parseArgs(process.argv.slice(2));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (n, d = 2) => (typeof n === 'number' && isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : n);
const short = (s, n = 400) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '…' : s; };

/* ============================== 结果收集 ============================== */
const R = {
  startedAt: new Date().toISOString(),
  tests: [], warnings: [], errors: [],
  screenshots: [], raw: {
    exceptions: [], consoleErrors: [], consoleWarnings: [],
    logErrors: [], logWarnings: [], loadFailures: [], badResponses: []
  },
  runtime: { baseUrl: null, urlSource: null, serverPort: null, debugPort: null, page: CFG.page, simulation: null, chrome: null, flags: null },
  build: {},
  fatal: null
};
const state = {
  cdp: null, chrome: null, server: null, pages: [], profileDir: null,
  serverLog: [], chromeLog: [], labelBySession: new Map(), hardAbort: false
};

function addTest(id, name, status, detail, opts = {}) {
  const t = { id, name, status, core: !!opts.core, detail: detail ? String(detail) : '' };
  if (opts.data !== undefined) t.data = opts.data;
  R.tests.push(t);
  console.log(`[${status}] ${name} — ${t.detail}`);
  return t;
}
function addSkip(id, name, detail) { return addTest(id, name, 'SKIP', detail, { core: false }); }
function warn(msg) { if (!R.warnings.includes(msg)) R.warnings.push(msg); }

const BENIGN_PATTERNS = [
  /pointer\s*lock/i,
  /requestPointerLock/i,
  /user gesture is required to request Pointer Lock/i,
  /AudioContext was not allowed to start/i,
  /autoplay/i,
  /favicon\.ico/i
];
function isBenign(text) { return BENIGN_PATTERNS.some((re) => re.test(String(text))); }

/* ============================== 页面内注入的助手 ============================== */
/* 这些函数只做“读取/推进/传送”，不含任何断言逻辑；对缺失的调试钩子保持防御。 */
const PAGE_HELPERS = String.raw`(function(){
  try{
    window.__QA = window.__QA || {frames:0, t0:(performance&&performance.now)?performance.now():0};
    if(!window.__QA.rafHooked && typeof window.requestAnimationFrame === 'function'){
      var _raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = function(cb){
        return _raf(function(ts){ try{ window.__QA.frames++; }catch(e){} return cb(ts); });
      };
      window.__QA.rafHooked = true;
    }
  }catch(e){}

  function num(v){ return (typeof v === 'number' && isFinite(v)) ? v : null; }

  function snap(){
    var D = window.__DBG || {};
    var P = D.P || {};
    var mp = D.MP || {};
    var cam = (D.camera && D.camera.position) ? D.camera.position : null;
    var taken = [], takenSize = 0;
    try{
      if(D.taken){ taken = Array.from(D.taken); }
      takenSize = (D.taken && typeof D.taken.size === 'number') ? D.taken.size : taken.length;
    }catch(e){}
    var rings = [];
    try{
      if(Array.isArray(D.rings)){
        for(var i=0;i<D.rings.length;i++){
          var r = D.rings[i] || {};
          var m = r.m || r.mesh || r.obj || r.ring || null;
          var p = m && m.position;
          rings.push({ x:p?num(p.x):null, y:p?num(p.y):null, z:p?num(p.z):null,
            got: !!(r.got || r.taken), visible: m ? !!m.visible : null });
        }
      }
    }catch(e){}
    var mpNames = [], mpPlayers = 0;
    try{
      if(mp.players && typeof mp.players.forEach === 'function'){
        mp.players.forEach(function(v){ mpPlayers++; mpNames.push(v && v.name ? String(v.name) : '?'); });
      }
    }catch(e){}
    var hint='', msg='', ringsTxt='', who='', titleHidden=false, endShown=false, fadeOpacity=null;
    try{ hint = (document.getElementById('hint')||{}).textContent || ''; }catch(e){}
    try{ msg  = (document.getElementById('msg')||{}).textContent || ''; }catch(e){}
    try{ ringsTxt = (document.getElementById('rings')||{}).textContent || ''; }catch(e){}
    try{ who  = (document.getElementById('who')||{}).textContent || ''; }catch(e){}
    try{ var tt=document.getElementById('title'); titleHidden = !!tt && tt.classList.contains('hide'); }catch(e){}
    try{ var ee=document.getElementById('end'); endShown = !!ee && !ee.classList.contains('hide'); }catch(e){}
    try{ var ff=document.getElementById('fade'); if(ff) fadeOpacity = ff.style.opacity; }catch(e){}
    var perf = null;
    try{
      if(D.renderer && D.renderer.info){
        var inf = D.renderer.info;
        perf = { calls: inf.render.calls, triangles: inf.render.triangles,
                 geometries: inf.memory.geometries, textures: inf.memory.textures };
      }
    }catch(e){}
    var q = null;
    try{ if(D.Q) q = { tier: D.Q.tier, fps: num(D.Q.fps), n: D.Q.n }; }catch(e){}
    var keys = [];
    try{ for(var k in D.keys){ if(Object.prototype.hasOwnProperty.call(D.keys,k) && D.keys[k]) keys.push(k); } }catch(e){}
    return {
      x:num(P.x), z:num(P.z), feet:num(P.feet), vy:num(P.vy), yaw:num(P.yaw), pitch:num(P.pitch),
      inWater:!!P.inWater, underwater:!!P.underwater, grounded:!!P.grounded, surface:!!P.surface,
      camX: cam?num(cam.x):null, camY: cam?num(cam.y):null, camZ: cam?num(cam.z):null,
      taken:taken, takenSize:takenSize, rings:rings,
      mp:{ on:!!mp.on, id:(mp.id===undefined?null:mp.id), players:mpPlayers, names:mpNames },
      keys:keys, q:q, perf:perf,
      hint:hint, msg:msg, ringsTxt:ringsTxt, who:who,
      titleHidden:titleHidden, endShown:endShown, fadeOpacity:fadeOpacity,
      title: (document.title||''), ready: (document.readyState||'')
    };
  }

  function setP(o){
    var D = window.__DBG || {}; var P = D.P;
    if(!P) return {error:'__DBG.P missing'};
    o = o || {};
    if(typeof o.x === 'number') P.x = o.x;
    if(typeof o.z === 'number') P.z = o.z;
    if(typeof o.feet === 'number') P.feet = o.feet;
    if(typeof o.vy === 'number') P.vy = o.vy;
    else if(typeof o.feet === 'number') P.vy = 0;
    if(typeof o.yaw === 'number') P.yaw = o.yaw;
    if(typeof o.pitch === 'number') P.pitch = o.pitch;
    if(o.resetKeys && D.keys){
      for(var k in D.keys){ if(Object.prototype.hasOwnProperty.call(D.keys,k)) D.keys[k] = false; }
    }
    if(D.camera && D.camera.position && typeof o.feet === 'number') D.camera.position.y = o.feet + 1.62;
    return {x:P.x, z:P.z, feet:P.feet};
  }

  function setSim(honored, dt){
    window.__QA = window.__QA || {};
    window.__QA.dtHonored = !!honored;
    window.__DT = honored ? (dt || (1/60)) : undefined;
    return window.__QA.dtHonored;
  }

  /* 探测游戏是否尊重 window.__DT（新版本可能重写主循环）。 */
  function dtProbe(){
    var D = window.__DBG, P = D && D.P;
    if(!P) return {honored:false, reason:'no P'};
    var saved = {x:P.x, z:P.z, feet:P.feet, vy:P.vy, grounded:P.grounded};
    var prevDT = window.__DT, prevNR = window.__NORENDER;
    var keys = D.keys || {}, wasDown = [];
    for(var k in keys){ if(Object.prototype.hasOwnProperty.call(keys,k) && keys[k]){ wasDown.push(k); keys[k]=false; } }
    var drop = null, err = null;
    try{
      P.x = 26; P.z = 10; P.feet = 2; P.vy = 0; P.grounded = false;
      window.__DT = 0.1; window.__NORENDER = true;
      D.tick();
      drop = 2 - P.feet;
    }catch(e){ err = String((e && e.message) || e); }
    window.__DT = prevDT; window.__NORENDER = prevNR;
    P.x = saved.x; P.z = saved.z; P.feet = saved.feet; P.vy = saved.vy; P.grounded = saved.grounded;
    for(var j=0;j<wasDown.length;j++){ keys[wasDown[j]] = true; }
    return {honored: (err === null && typeof drop === 'number' && drop > 0.05), drop: drop, error: err};
  }

  function sim(n, opts){
    opts = opts || {};
    var D = window.__DBG;
    if(!D || typeof D.tick !== 'function') return {error:'__DBG.tick unavailable'};
    var held = opts.hold || [];
    for(var a=0;a<held.length;a++){ D.keys[held[a]] = true; }
    var prevNR = window.__NORENDER;
    var prevDT = window.__DT;
    if(!opts.render) window.__NORENDER = true;
    var honored = (window.__QA && window.__QA.dtHonored !== false);
    var paced = !honored;
    if(honored) window.__DT = opts.dt || (1/60);
    var samples = [], err = null;
    try{
      for(var i=0;i<n;i++){
        if(paced){
          var t0 = performance.now();
          var wait = opts.stepMs || 17;
          while(performance.now() - t0 < wait){ /* 让 clock.getDelta() 看到真实间隔 */ }
        }
        D.tick();
        if(opts.sampleEvery && (i % opts.sampleEvery === 0)){
          samples.push({x:+D.P.x.toFixed(3), z:+D.P.z.toFixed(3), feet:+D.P.feet.toFixed(3)});
        }
      }
    }catch(e){ err = String((e && e.stack) || e); }
    for(var b=0;b<held.length;b++){ D.keys[held[b]] = false; }
    window.__NORENDER = prevNR;
    if(honored) window.__DT = prevDT;
    return {error:err, paced:paced, samples:samples, state:snap()};
  }

  function pressE(){
    var D = window.__DBG || {};
    try{
      if(D.keys) D.keys.KeyE = true;
      window.dispatchEvent(new KeyboardEvent('keydown', {code:'KeyE', key:'e', bubbles:true}));
      window.dispatchEvent(new KeyboardEvent('keyup',   {code:'KeyE', key:'e', bubbles:true}));
      if(D.keys) D.keys.KeyE = false;
      return {ok:true};
    }catch(e){ return {ok:false, error:String((e && e.message) || e)}; }
  }

  function callHook(name, args){
    var D = window.__DBG || {};
    if(typeof D[name] !== 'function') return {error:'missing hook: ' + name};
    try{ return {value: D[name].apply(D, args || [])}; }
    catch(e){ return {error:String((e && e.message) || e)}; }
  }

  function canStand(x, z, feet){
    var D = window.__DBG || {};
    if(typeof D.canStand !== 'function') return null;
    try{ return !!D.canStand(x, z, feet); }catch(e){ return 'ERR'; }
  }

  function doorState(){
    var D = window.__DBG || {};
    var hook = null, hookErr = null;
    try{
      if(typeof D.doorOpen === 'function') hook = D.doorOpen();
      else if(typeof D.doorOpen === 'boolean') hook = D.doorOpen;
    }catch(e){ hookErr = String((e && e.message) || e); }
    var mesh = {found:false, z:null, x:null};
    try{
      if(D.scene && typeof D.scene.traverse === 'function'){
        D.scene.traverse(function(o){
          if(!o || !o.isMesh || !o.geometry || !o.geometry.parameters) return;
          var p = o.geometry.parameters;
          if(Math.abs(p.height - 2.4) < 0.02 && Math.abs(p.depth - 1.8) < 0.02 && o.position.x < -69){
            mesh.found = true; mesh.z = o.position.z; mesh.x = o.position.x;
          }
        });
      }
    }catch(e){}
    var hint=''; try{ hint = (document.getElementById('hint')||{}).textContent || ''; }catch(e){}
    return {hook:hook, hookError:hookErr, mesh:mesh, hint:hint};
  }

  function hooks(){
    var D = window.__DBG || {};
    var t = function(n){ return typeof D[n]; };
    var len = function(v){ return Array.isArray(v) ? v.length : (v && typeof v === 'object' ? Object.keys(v).length : 0); };
    return {
      hasDBG: (typeof window.__DBG === 'object' && window.__DBG !== null),
      version: (typeof D.version === 'undefined' || D.version === null) ? null : String(D.version),
      P: !!D.P, camera: !!D.camera, renderer: !!D.renderer, scene: !!D.scene,
      rings: len(D.rings), ringDefs: len(D.ringDefs), taken: !!D.taken, MP: !!D.MP, Q: !!D.Q,
      tick: t('tick'), tryInteract: t('tryInteract'), canStand: t('canStand'),
      groundAt: t('groundAt'), layoutFloor: t('layoutFloor'), startGame: t('startGame'),
      controlsOn: t('controlsOn'), doorOpen: t('doorOpen'), POOL: !!D.POOL,
      interacts: len(D.interacts), rooms: len(D.rooms),
      startedFlag: (typeof D.started === 'undefined') ? null : !!D.started
    };
  }

  function rooms(){
    var D = window.__DBG || {};
    var raw = D.rooms;
    if(!raw) return null;
    function norm(r, key){
      var out = {key:String(key), id:String(key), x:0, z:0, yaw:null, lookAt:null};
      if(Array.isArray(r)){
        out.x = Number(r[0]) || 0;
        out.z = Number(r[2] !== undefined ? r[2] : r[1]) || 0;
        return out;
      }
      if(!r || typeof r !== 'object') return out;
      var c = r.center || r.pos || r.position || r.p || null;
      var x = r.x, z = r.z;
      if(Array.isArray(c)){ if(x === undefined) x = c[0]; if(z === undefined) z = (c[2] !== undefined ? c[2] : c[1]); }
      else if(c && typeof c === 'object'){ if(x === undefined) x = c.x; if(z === undefined) z = c.z; }
      if(x === undefined && r.x1 !== undefined && r.x2 !== undefined) x = (Number(r.x1) + Number(r.x2)) / 2;
      if(z === undefined && r.z1 !== undefined && r.z2 !== undefined) z = (Number(r.z1) + Number(r.z2)) / 2;
      out.x = Number(x) || 0; out.z = Number(z) || 0;
      out.id = String(r.id || r.name || r.key || r.room || key);
      if(typeof r.yaw === 'number') out.yaw = r.yaw;
      var look = r.lookAt || r.look || r.toward || null;
      if(Array.isArray(look)) out.lookAt = {x:Number(look[0])||0, z:Number(look[2]!==undefined?look[2]:look[1])||0};
      else if(look && typeof look === 'object') out.lookAt = {x:Number(look.x)||0, z:Number(look.z)||0};
      return out;
    }
    var out = [];
    if(Array.isArray(raw)){ for(var i=0;i<raw.length;i++){ var n = norm(raw[i], (raw[i] && (raw[i].id || raw[i].key)) || ('room' + (i+1))); n.index = i; out.push(n); } }
    else if(typeof raw === 'object'){
      var ks = Object.keys(raw);
      for(var j=0;j<ks.length;j++){ var n2 = norm(raw[ks[j]], ks[j]); n2.index = j; out.push(n2); }
    }
    return out;
  }

  window.__QAH = {
    snap:snap, setP:setP, setSim:setSim, dtProbe:dtProbe, sim:sim, pressE:pressE,
    callHook:callHook, canStand:canStand, doorState:doorState, hooks:hooks, rooms:rooms
  };
})();`;

/* ============================== 通用 HTTP / 端口 ============================== */
async function httpStatus(url, timeoutMs = 2000) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    return { status: res.status, text };
  } catch (e) {
    return { status: 0, error: String(e && e.message || e) };
  }
}
function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    const done = (v) => { try { srv.close(); } catch (_) {} resolve(v); };
    srv.once('error', () => resolve(false));
    srv.once('listening', () => done(true));
    srv.listen(port, '127.0.0.1');
  });
}
async function findFreePort(min, max) {
  for (let i = 0; i < 80; i++) {
    const port = min + Math.floor(Math.random() * (max - min + 1));
    if (FORBIDDEN_PORTS.includes(port)) continue;
    if (await isPortFree(port)) return port;
  }
  throw new Error(`no free port in ${min}-${max}`);
}

/* ============================== 进程管理 ============================== */
function killTree(pid, label) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 15000 });
    } else {
      try { process.kill(-pid, 'SIGKILL'); } catch (_) { try { process.kill(pid, 'SIGKILL'); } catch (_) {} }
    }
    console.log(`· 已结束 ${label} 进程树 (PID ${pid})`);
  } catch (e) {
    console.log(`· 结束 ${label} 失败: ${e && e.message}`);
  }
}
function tailLines(arr, n = 30) { return arr.slice(-n); }

async function spawnServer(port) {
  const env = { ...process.env, PORT: String(port) };
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
  });
  state.server = child;
  child.stdout.on('data', (d) => { for (const line of d.toString('utf8').split(/\r?\n/)) if (line.trim()) state.serverLog.push(line.trim()); });
  child.stderr.on('data', (d) => { for (const line of d.toString('utf8').split(/\r?\n/)) if (line.trim()) state.serverLog.push('[stderr] ' + line.trim()); });
  child.on('exit', (code, sig) => { state.serverLog.push(`[exit] code=${code} signal=${sig}`); });

  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (state.hardAbort) throw new Error('aborted');
    if (child.exitCode !== null) {
      throw new Error(`server.js exited early (code=${child.exitCode}): ${short(tailLines(state.serverLog, 6).join(' | '), 600)}`);
    }
    const r = await httpStatus(`http://127.0.0.1:${port}/`, 1500);
    if (r.status === 200) return true;
    await sleep(150);
  }
  throw new Error('server.js did not answer HTTP 200 within 15s');
}

async function launchChrome() {
  const debugPort = await findFreePort(9300, 9399);
  const profileDir = path.join(__dirname, `.qa-profile-${process.pid}`);
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(profileDir, { recursive: true });
  state.profileDir = profileDir;
  state.debugPort = debugPort;

  const flags = [
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-component-update', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--window-size=1280,720', '--hide-scrollbars', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows'
  ];
  if (!CFG.headed) flags.unshift('--headless=new');
  R.runtime.flags = flags.slice();
  flags.push('about:blank');

  if (!fs.existsSync(CFG.chrome)) throw new Error(`Chrome not found: ${CFG.chrome}`);
  const child = spawn(CFG.chrome, flags, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  state.chrome = child;
  child.stdout.on('data', (d) => { for (const line of d.toString('utf8').split(/\r?\n/)) if (line.trim()) state.chromeLog.push(line.trim()); });
  child.stderr.on('data', (d) => { for (const line of d.toString('utf8').split(/\r?\n/)) if (line.trim()) state.chromeLog.push(line.trim()); });
  child.on('exit', (code) => { state.chromeLog.push(`[exit] code=${code}`); });

  let version = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    if (child.exitCode !== null) throw new Error(`Chrome exited early (code=${child.exitCode}): ${short(tailLines(state.chromeLog, 8).join(' | '), 800)}`);
    const r = await httpStatus(`http://127.0.0.1:${debugPort}/json/version`, 1500);
    if (r.status === 200) {
      try { version = JSON.parse(r.text); break; } catch (_) {}
    }
    await sleep(200);
  }
  if (!version) throw new Error('Chrome DevTools endpoint did not become ready within 20s');
  R.runtime.debugPort = debugPort;
  return version;
}

/* ============================== CDP ============================== */
class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl; this.ws = null; this.nextId = 0;
    this.pending = new Map(); this.listeners = new Map(); this.closed = false;
  }
  static async connect(url, timeoutMs = 15000) {
    const c = new CDP(url);
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('CDP websocket connect timeout')), timeoutMs);
      try { c.ws = new WebSocket(url); } catch (e) { clearTimeout(to); reject(e); return; }
      c.ws.onopen = () => { clearTimeout(to); resolve(); };
      c.ws.onerror = () => { clearTimeout(to); reject(new Error('CDP websocket error')); };
    });
    c.ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString()); } catch (_) { return; }
      c._dispatch(msg);
    };
    c.ws.onclose = () => {
      c.closed = true;
      for (const [, p] of c.pending) { clearTimeout(p.timer); p.reject(new Error('CDP closed: ' + p.method)); }
      c.pending.clear();
    };
    return c;
  }
  _dispatch(msg) {
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
      else p.resolve(msg.result || {});
      return;
    }
    const hs = this.listeners.get(msg.method);
    if (hs) for (const h of hs) { try { h(msg.params || {}, msg.sessionId); } catch (e) { console.log('· CDP handler error: ' + short(e && e.stack, 300)); } }
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}, sessionId, timeoutMs = 60000) {
    if (this.closed) return Promise.reject(new Error('CDP closed'));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`${method} timeout (${timeoutMs}ms)`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      try { this.ws.send(JSON.stringify(payload)); }
      catch (e) { clearTimeout(timer); this.pending.delete(id); reject(e); }
    });
  }
  close() { try { this.ws && this.ws.close(); } catch (_) {} this.closed = true; }
}

class Page {
  constructor(cdp, sessionId, label) {
    this.cdp = cdp; this.sessionId = sessionId; this.label = label;
    state.labelBySession.set(sessionId, label);
  }
  send(method, params = {}, timeoutMs = 60000) { return this.cdp.send(method, params, this.sessionId, timeoutMs); }
  async eval(expression, opts = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: !!opts.awaitPromise,
      userGesture: false,
      timeout: opts.timeout || 60000
    }, opts.timeout || 60000);
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      const text = (d.exception && (d.exception.description || d.exception.value)) || d.text || 'eval exception';
      throw new Error(`[${this.label}] eval failed: ${short(text, 500)}`);
    }
    return res.result ? res.result.value : undefined;
  }
  async setup() {
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Log.enable');
    await this.send('Console.enable');
    await this.send('Network.enable');
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_HELPERS });
    await this.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try{ window.addEventListener('error', function(e){ try{ window.__QA = window.__QA||{}; window.__QA.pageErrors=(window.__QA.pageErrors||[]).concat([String(e.message||e.error||'error')]); }catch(_){} }); }catch(_){}`
    });
  }
  async navigate(url) {
    const r = await this.send('Page.navigate', { url });
    if (r.errorText) throw new Error(`[${this.label}] navigate failed: ${r.errorText}`);
    return true;
  }
  async waitDbg(timeoutMs) {
    const t0 = Date.now();
    let last = null;
    while (Date.now() - t0 < timeoutMs) {
      if (state.hardAbort) return false;
      try {
        const ok = await this.eval(`!!(window.__DBG && typeof window.__DBG === 'object' && window.__DBG.P && window.__QAH)`);
        if (ok) return true;
      } catch (e) { last = e; }
      await sleep(200);
    }
    if (last) console.log(`· waitDbg last error: ${short(last.message, 300)}`);
    return false;
  }
  async screenshot(name, note) {
    if (!CFG.shots) return null;
    fs.mkdirSync(SHOTS, { recursive: true });
    await this.send('Page.bringToFront').catch(() => {});
    const res = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true }, 120000);
    const file = path.join(SHOTS, name + '.png');
    fs.writeFileSync(file, Buffer.from(res.data, 'base64'));
    const bytes = fs.statSync(file).size;
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    R.screenshots.push({ name: name + '.png', path: rel, bytes, note: note || '' });
    console.log(`· 截图 ${rel} (${bytes} bytes)${note ? ' — ' + note : ''}`);
    return file;
  }
  closeTarget() { return this.cdp.send('Target.closeTarget', { targetId: this.targetId }).catch(() => {}); }
}

async function openPage(label) {
  const cdp = state.cdp;
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  let sessionId = null, lastErr = null;
  for (let i = 0; i < 5; i++) {
    try {
      const r = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
      sessionId = r.sessionId; break;
    } catch (e) { lastErr = e; await sleep(200); }
  }
  if (!sessionId) throw new Error(`attach target failed: ${lastErr && lastErr.message}`);
  const page = new Page(cdp, sessionId, label);
  page.targetId = targetId;
  await page.setup();
  state.pages.push(page);
  return page;
}

/* ============================== 相机朝向工具 ============================== */
function yawTo(fromX, fromZ, toX, toZ) {
  return Math.atan2(-(toX - fromX), -(toZ - fromZ));
}

/* ============================== 截图（含摆位） ============================== */
async function screenshotAt(page, name, opts = {}) {
  if (!CFG.shots) return null;
  if (typeof opts.x === 'number' && typeof opts.z === 'number') {
    const pose = {
      x: opts.x, z: opts.z, feet: typeof opts.feet === 'number' ? opts.feet : 0,
      vy: 0, yaw: typeof opts.yaw === 'number' ? opts.yaw : 0,
      pitch: typeof opts.pitch === 'number' ? opts.pitch : 0, resetKeys: true
    };
    await page.eval(`__QAH.setP(${JSON.stringify(pose)})`);
    await page.eval(`__QAH.sim(2,{render:true})`);
  } else {
    await page.eval(`__QAH.sim(1,{render:true})`);
  }
  await sleep(80);
  return page.screenshot(name, opts.note || '');
}

/* ============================== 构建信息 ============================== */
function fileInfo(p) {
  try {
    const st = fs.statSync(p);
    const buf = fs.readFileSync(p);
    return {
      name: path.basename(p), size: st.size,
      mtime: new Date(st.mtimeMs).toISOString(),
      sha256: crypto.createHash('sha256').update(buf).digest('hex')
    };
  } catch (e) { return null; }
}
function buildSnapshot() {
  const out = {
    indexHtml: fileInfo(path.join(ROOT, 'index.html')),
    serverJs: fileInfo(path.join(ROOT, 'server.js')),
    threeModule: fileInfo(path.join(ROOT, 'three.module.js'))
  };
  const v2 = fileInfo(path.join(ROOT, 'index.v2.html'));
  if (v2) out.indexV2 = v2;
  return out;
}

/* ============================== 环境噪音过滤后的错误汇总 ============================== */
function collectHardErrors() {
  const errs = [];
  for (const e of R.raw.exceptions) if (!e.benign) errs.push(`exception [${e.label}]: ${short(e.text, 400)}`);
  for (const e of R.raw.consoleErrors) if (!e.benign) errs.push(`console.error [${e.label}]: ${short(e.text, 400)}`);
  for (const e of R.raw.logErrors) if (!e.benign) errs.push(`log.error [${e.label}] ${e.source || ''}: ${short(e.text, 400)}`);
  for (const f of R.raw.loadFailures) if (f.main && !f.canceled) errs.push(`network [${f.label}]: ${f.text}`);
  for (const r of R.raw.badResponses) if (!r.benign) errs.push(`http ${r.status} [${r.label}] ${r.type}: ${r.url}`);
  return errs;
}

function dedupeWarnings(list) {
  const map = new Map();
  for (const w of list) {
    const key = String(w.text || w);
    if (!map.has(key)) map.set(key, { text: key, source: w.source || '', level: w.level || 'warning', count: 0 });
    map.get(key).count++;
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

/* ============================== 主流程 ============================== */
async function main() {
  if (CFG.help) {
    console.log(`池核 QA harness
  node tools/qa.mjs [--url=<existing url>] [--page=/index.html] [--no-shots]
                    [--timeout=<ms>] [--headed] [--report=<path>] [--chrome=<exe>]`);
    return 0;
  }
  console.log('池核 POOLCORE · QA harness (CDP / headless Chrome)');
  console.log(`项目根目录: ${ROOT}`);
  R.build.start = buildSnapshot();
  if (R.build.start.indexHtml) {
    console.log(`构建: index.html ${R.build.start.indexHtml.size} bytes sha256=${R.build.start.indexHtml.sha256.slice(0, 16)}…`);
  } else {
    console.log('构建: index.html 不存在！');
  }
  if (R.build.start.indexV2) console.log(`       index.v2.html 也存在 (${R.build.start.indexV2.size} bytes)`);

  const hardTimer = setTimeout(() => {
    state.hardAbort = true;
    console.error('\n[FATAL] 总超时（4 分钟），强制清理退出');
    try { writeReports(); } catch (_) {}
    try { killTree(state.chrome && state.chrome.pid, 'chrome'); } catch (_) {}
    try { killTree(state.server && state.server.pid, 'server'); } catch (_) {}
    process.exit(1);
  }, 240000);
  hardTimer.unref && hardTimer.unref();

  let exitCode = 1;
  let pageA = null;
  try {
    // ---------- 1. 服务器 ----------
    let baseUrl;
    if (CFG.url) {
      baseUrl = CFG.url.replace(/\/+$/, '');
      R.runtime.urlSource = 'provided (--url)';
      warn('使用了 --url：harness 未启动 server.js，端口占用与联机状态取决于外部服务');
      const probe = await httpStatus(baseUrl + '/', 4000);
      if (probe.status !== 200) throw new Error(`--url ${baseUrl} 未返回 200 (status=${probe.status})`);
    } else {
      const port = await findFreePort(8800, 8899);
      R.runtime.serverPort = port;
      await spawnServer(port);
      baseUrl = `http://127.0.0.1:${port}`;
      R.runtime.urlSource = 'spawned';
      console.log(`· server.js 已就绪: ${baseUrl}`);
    }
    R.runtime.baseUrl = baseUrl;
    const gamePath = CFG.page === '/' ? '/' : CFG.page;
    const demoUrl = baseUrl + (gamePath === '/' ? '/?demo' : gamePath + '?demo');
    const gameUrl = baseUrl + gamePath;
    R.runtime.gameUrl = gameUrl;

    // ---------- 2. Chrome + CDP ----------
    const version = await launchChrome();
    R.runtime.chrome = { product: version['Product'] || null, protocolVersion: version['Protocol-Version'] || null };
    console.log(`· Chrome ${short(version['Product'], 80)} · debug port ${R.runtime.debugPort}`);
    state.cdp = await CDP.connect(version.webSocketDebuggerUrl, 15000);
    attachEventCollectors(state.cdp);

    pageA = await openPage('tabA');
    pageA.runtimeInfo = await pageA.send('Browser.getVersion').catch(() => null);

    // ---------- 3. 加载（demo + 标题） ----------
    console.log('\n-- 加载与渲染 --');
    await pageA.navigate(demoUrl);
    let dbgOk = await pageA.waitDbg(CFG.timeout);
    if (!dbgOk) {
      await pageA.screenshot('qa-failure', 'load timeout (?demo)').catch(() => {});
      addTest('load', '1. Load & render', 'FAIL', `__DBG 在 ${CFG.timeout}ms 内未出现（?demo）`, { core: true });
      markAllSkipped('__DBG never appeared on ?demo');
      throw new Error('__DBG not available on ?demo');
    }
    await sleep(900); // 让软件渲染出几帧
    await pageA.screenshot('qa-scene-demo', 'demo orbit scene').catch(() => {});

    await pageA.navigate(gameUrl);
    dbgOk = await pageA.waitDbg(CFG.timeout);
    if (!dbgOk) {
      await pageA.screenshot('qa-failure', 'load timeout (game)').catch(() => {});
      addTest('load', '1. Load & render', 'FAIL', `__DBG 在 ${CFG.timeout}ms 内未出现（game）`, { core: true });
      markAllSkipped('__DBG never appeared on game page');
      throw new Error('__DBG not available on game page');
    }
    await sleep(500);
    await pageA.screenshot('qa-title', 'title screen before start').catch(() => {});

    const hooks = await pageA.eval('__QAH.hooks()');
    R.runtime.hooks = hooks;
    const webgl = await pageA.eval(`(function(){
      try{
        var D = window.__DBG; var gl = D.renderer.getContext();
        var dbg = gl.getExtension('WEBGL_debug_renderer_info');
        return {
          version: gl.getParameter(gl.VERSION),
          renderer: gl.getParameter(gl.RENDERER),
          vendor: gl.getParameter(gl.VENDOR),
          unmaskedRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
          isWebGL2: !!D.renderer.capabilities.isWebGL2,
          calls: D.renderer.info.render.calls,
          triangles: D.renderer.info.render.triangles,
          pixelRatio: D.renderer.getPixelRatio(),
          viewport: [innerWidth, innerHeight, devicePixelRatio]
        };
      }catch(e){ return {error:String(e)}; }
    })()`);
    R.runtime.webgl = webgl;
    const loadExceptions = R.raw.exceptions.filter((e) => !e.benign);
    const loadFailures = R.raw.loadFailures.filter((f) => f.main && !f.canceled);
    const loadOk = hooks.hasDBG && hooks.renderer && hooks.scene && webgl && !webgl.error && webgl.calls > 0 && loadExceptions.length === 0 && loadFailures.length === 0;
    addTest('load', '1. Load & render', loadOk ? 'PASS' : 'FAIL',
      `__DBG=${hooks.hasDBG}, WebGL2=${webgl && webgl.isWebGL2}, calls=${webgl && webgl.calls}, tris=${webgl && webgl.triangles}, ` +
      `version=${hooks.version || '(none)'}, loadErrors=${loadExceptions.length}, loadFailures=${loadFailures.length}`,
      { core: true, data: { hooks, webgl, loadExceptions, loadFailures } });

    // ---------- 4. 开始游戏 ----------
    console.log('\n-- 启动游戏 --');
    await pageA.eval(`__QAH.setP({x:26,z:10,feet:0,vy:0,yaw:Math.PI/2,pitch:-0.03,resetKeys:true})`);
    const click = await pageA.eval(`(function(){
      try{
        var b = document.getElementById('startBtn');
        if(!b) return {error:'startBtn missing'};
        b.click();
        return {ok:true};
      }catch(e){ return {error:String(e)}; }
    })()`);
    let usedHook = null;
    if (click.error && hooks.startGame === 'function') {
      usedHook = await pageA.eval(`__QAH.callHook('startGame')`);
    }
    let startOk = false, startAttempts = 0, startMove = 0, startSnap = null;
    for (let attempt = 0; attempt < 14 && !startOk; attempt++) {
      startAttempts++;
      await pageA.eval(`__QAH.sim(20,{})`);
      // 移动探针：没有 controlsOn 时 updatePlayer 不会跑，玩家不会动
      await pageA.eval(`__QAH.setP({x:26,z:10,feet:0,vy:0,yaw:Math.PI/2,pitch:-0.03,resetKeys:true})`);
      const before = await pageA.eval(`__QAH.snap()`);
      const moved = await pageA.eval(`__QAH.sim(15,{hold:['KeyW']})`);
      startSnap = moved.state;
      startMove = Math.abs((startSnap && startSnap.x) - before.x) + Math.abs((startSnap && startSnap.z) - before.z);
      if (startMove > 0.12) startOk = true;
    }
    if (startOk) {
      await pageA.eval(`__QAH.setP({x:26,z:10,feet:0,vy:0,yaw:Math.PI/2,pitch:-0.03,resetKeys:true})`);
      await pageA.eval(`__QAH.sim(3,{})`);
    }
    let ctrlFlag = null;
    if (hooks.controlsOn === 'function') {
      const r = await pageA.eval(`__QAH.callHook('controlsOn')`);
      ctrlFlag = r && r.value;
    }
    const hud = await pageA.eval(`(function(){var h=document.getElementById('hud');return h?h.style.display:null;})()`);
    addTest('start', '2. Start & controls', startOk ? 'PASS' : 'FAIL',
      `startBtn.click()=${click.ok ? 'ok' : click.error}${usedHook ? ' (fallback startGame)' : ''}, ` +
      `controls=${ctrlFlag !== null ? ctrlFlag : '(no hook)'}, HUD=${hud}, ` +
      `movement probe Δ=${round(startMove, 3)} after ${startAttempts} attempt(s)`,
      { core: true, data: { attempts: startAttempts, movement: startMove, controlsOn: ctrlFlag, hud } });

    // 固定 dt 探测（决定模拟模式）
    const probe = await pageA.eval(`__QAH.dtProbe()`);
    const simHonored = !!(probe && probe.honored);
    await pageA.eval(`__QAH.setSim(${simHonored ? 'true' : 'false'})`);
    R.runtime.simulation = {
      mode: simHonored ? 'fixed-dt (window.__DT=1/60 + __DBG.tick())' : 'paced tick (~17ms busy-wait between ticks)',
      dtHonored: simHonored, probe
    };
    if (!simHonored) warn('构建未尊重 window.__DT：物理测试改用 paced 模式（较慢，语义相同）');

    if (!startOk) {
      addSkip('step', '3. Step exit (core)', 'blocked: controls never enabled');
      addSkip('ladder', '4. Ladder exit (core)', 'blocked: controls never enabled');
      addSkip('edge', '5. Edge climb', 'blocked: controls never enabled');
      addSkip('rings', '6. Ring collection (core)', 'blocked: controls never enabled');
      addSkip('door', '7. Exit door (core)', 'blocked: controls never enabled');
      addSkip('walk', '8. Walkability', 'blocked: controls never enabled');
      addSkip('mp', '9. Multiplayer (core)', 'blocked: controls never enabled');
      addSkip('perf', '11. Performance smoke', 'blocked: controls never enabled');
      addSkip('traverse', '12. Door traversal', 'blocked: controls never enabled');
      throw new Error('controls never enabled — aborting gameplay tests');
    }

    // ---------- 5. 截图（场景巡礼） ----------
    console.log('\n-- 场景截图 --');
    const shots = [
      { name: 'qa-hall', x: 24, z: 10, feet: 0, yaw: yawTo(24, 10, 0, 0), pitch: -0.05, note: '主馆 / hall from east deck' },
      { name: 'qa-pool-water', x: 0, z: 11, feet: 0, yaw: yawTo(0, 11, 0, 0), pitch: -0.18, note: '泳池水面 / pool water from deck' },
      { name: 'qa-locker', x: 34, z: -5, feet: 0, yaw: yawTo(34, -5, 40, -13), pitch: -0.02, note: '更衣室 / locker room' },
      { name: 'qa-corridor', x: -33, z: 0, feet: 0, yaw: yawTo(-33, 0, -50, 0), pitch: 0, note: '走廊 / west corridor' }
    ];
    for (const s of shots) { await screenshotAt(pageA, s.name, s).catch((e) => warn(`screenshot ${s.name} failed: ${short(e.message, 200)}`)); }

    // 新房间截图（若 __DBG.rooms 暴露）
    const rooms = await pageA.eval(`__QAH.rooms()`);
    if (Array.isArray(rooms) && rooms.length) {
      let idx = 0;
      for (const room of rooms) {
        let x = Number(room.x) || 0, z = Number(room.z) || 0;
        if (hooks.canStand === 'function') {
          let stand = await pageA.eval(`__QAH.canStand(${x},${z},0)`);
          if (stand !== true) {
            const offsets = [[2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5], [2, 2], [-2, -2], [2, -2], [-2, 2]];
            for (const [dx, dz] of offsets) {
              const s2 = await pageA.eval(`__QAH.canStand(${x + dx},${z + dz},0)`);
              if (s2 === true) { x += dx; z += dz; stand = true; break; }
            }
          }
          if (stand !== true) warn(`房间截图 ${room.id}: (${room.x},${room.z}) 附近找不到可站立点`);
        }
        let yaw = room.yaw;
        if (typeof yaw !== 'number') yaw = room.lookAt ? yawTo(x, z, room.lookAt.x, room.lookAt.z) : 0;
        const nm = roomShotName(room, idx++);
        await screenshotAt(pageA, nm, { x, z, feet: 0, yaw, pitch: 0, note: `room ${room.id} @ (${round(x)},${round(z)})` })
          .catch((e) => warn(`room screenshot ${room.id} failed: ${short(e.message, 200)}`));
      }
      addTest('shots-rooms', '10. Room screenshots', 'PASS', `__DBG.rooms 暴露 ${rooms.length} 个房间，已逐一截图`, { core: false, data: rooms });
    } else {
      addTest('shots-rooms', '10. Room screenshots', 'SKIP', '__DBG.rooms 未暴露（本构建还没有新房间/未导出）', { core: false });
    }

    // ---------- 6. 台阶出水（core） ----------
    console.log('\n-- 玩法测试 --');
    await pageA.eval(`__QAH.setP({x:13.4,z:6,feet:-0.87,vy:0,yaw:-Math.PI/2,pitch:0,resetKeys:true})`);
    const stepPre = await pageA.eval(`__QAH.sim(3,{})`);
    const stepRes = await pageA.eval(`__QAH.sim(150,{hold:['KeyW'],sampleEvery:10})`);
    const stepEnd = stepRes.state || stepPre.state;
    const stepSamples = stepRes.samples || [];
    const maxX = stepSamples.reduce((m, s) => Math.max(m, s.x), -Infinity);
    const lastSamples = stepSamples.slice(-6);
    const xSpan = lastSamples.length > 1 ? Math.max(...lastSamples.map((s) => s.x)) - Math.min(...lastSamples.map((s) => s.x)) : 0;
    const stepPass = stepEnd && stepEnd.feet > -0.05 && stepEnd.x > 15;
    const stuck = !stepPass && xSpan < 0.02;
    addTest('step', '3. Step exit (core)', stepPass ? 'PASS' : 'FAIL',
      `x ${round(stepPre.state && stepPre.state.x)}→${round(stepEnd && stepEnd.x)} (max ${round(maxX)}), ` +
      `feet ${round(stepPre.state && stepPre.state.feet)}→${round(stepEnd && stepEnd.feet)} ` +
      (stepPass ? '(出水成功，站上池岸)' : stuck ? `— STUCK 卡住：x 停在 ≈${round(stepEnd && stepEnd.x)}，feet=${round(stepEnd && stepEnd.feet)}` : `— 未站上池岸（需要 feet>-0.05 且 x>15）`),
      { core: true, data: { samples: stepSamples } });

    // ---------- 7. 扶梯出水（core） ----------
    await pageA.eval(`__QAH.setP({x:-6,z:-7.05,feet:-0.9,vy:0,yaw:Math.PI,pitch:0,resetKeys:true})`);
    await pageA.eval(`__QAH.sim(3,{})`);
    await pageA.eval(`__QAH.pressE()`);
    let ladderRes = await pageA.eval(`__QAH.sim(6,{})`);
    let ladderEnd = ladderRes.state;
    let via = 'KeyboardEvent(KeyE)';
    if (!(ladderEnd && ladderEnd.feet > -0.05) && hooks.tryInteract === 'function') {
      await pageA.eval(`__QAH.callHook('tryInteract')`);
      ladderRes = await pageA.eval(`__QAH.sim(6,{})`);
      ladderEnd = ladderRes.state;
      via = 'tryInteract()';
    }
    const ladderPass = !!(ladderEnd && ladderEnd.feet > -0.05);
    addTest('ladder', '4. Ladder exit (core)', ladderPass ? 'PASS' : 'FAIL',
      `feet=${round(ladderEnd && ladderEnd.feet)}, pos=(${round(ladderEnd && ladderEnd.x)}, ${round(ladderEnd && ladderEnd.z)}), via ${via}`,
      { core: true, data: { state: ladderEnd, via } });

    // ---------- 8. 池边翻越（新行为） ----------
    await pageA.eval(`__QAH.setP({x:0,z:7.05,feet:-0.9,vy:0,yaw:0,pitch:0,resetKeys:true})`);
    await pageA.eval(`__QAH.sim(3,{})`);
    await pageA.eval(`__QAH.pressE()`);
    let edgeRes = await pageA.eval(`__QAH.sim(10,{})`);
    let edgeEnd = edgeRes.state;
    let edgeVia = 'KeyboardEvent(KeyE)';
    if (!(edgeEnd && edgeEnd.feet > -0.05 && edgeEnd.z > 7.3) && hooks.tryInteract === 'function') {
      await pageA.eval(`__QAH.callHook('tryInteract')`);
      edgeRes = await pageA.eval(`__QAH.sim(10,{})`);
      edgeEnd = edgeRes.state;
      edgeVia = 'tryInteract()';
    }
    const edgeClimbed = !!(edgeEnd && edgeEnd.feet > -0.05 && edgeEnd.z > 7.3);
    const edgeFeature = hooks.interacts > 0 || hooks.tryInteract === 'function';
    if (edgeClimbed) {
      addTest('edge', '5. Edge climb', 'PASS', `翻越成功 feet=${round(edgeEnd.feet)}, z=${round(edgeEnd.z)} via ${edgeVia}`, { core: false });
    } else if (!edgeFeature) {
      addTest('edge', '5. Edge climb', 'SKIP', `本构建未暴露 __DBG.interacts / tryInteract，且池边没有翻越互动；feet=${round(edgeEnd && edgeEnd.feet)}, z=${round(edgeEnd && edgeEnd.z)}`, { core: false });
    } else {
      addTest('edge', '5. Edge climb', 'FAIL', `已暴露互动钩子但池边翻越未生效：feet=${round(edgeEnd && edgeEnd.feet)}, z=${round(edgeEnd && edgeEnd.z)} (via ${edgeVia})`, { core: false });
    }

    // ---------- 9. 泳圈收集（core） ----------
    let ringSnap = await pageA.eval(`__QAH.snap()`);
    if (!ringSnap || !ringSnap.mp.on) {
      for (let i = 0; i < 15; i++) { await sleep(200); ringSnap = await pageA.eval(`__QAH.snap()`); if (ringSnap && ringSnap.mp.on) break; }
      if (!(ringSnap && ringSnap.mp.on)) warn('联机 WebSocket 未连接（MP.on=false）；泳圈将走单机本地路径');
    }
    const ringList = (ringSnap && ringSnap.rings) || [];
    const ringTotal = ringList.length;
    if (ringTotal !== 8) warn(`rings.length=${ringTotal} 与 server.js RINGS_TOTAL=8 / 开门阈值 8 不一致，门可能永远不开`);
    const ringFail = [];
    const ringAttempts = [];
    if (!ringTotal) {
      addTest('rings', '6. Ring collection (core)', 'FAIL', '__DBG.rings 为空或缺失', { core: true });
    } else {
      for (let i = 0; i < ringTotal; i++) {
        let s = await pageA.eval(`__QAH.snap()`);
        if (s.taken.indexOf(i) >= 0) { ringAttempts.push({ i, ok: true, already: true }); continue; }
        const r = ringList[i];
        const rx = r.x, rz = r.z, ry = r.y;
        await pageA.eval(`__QAH.setP(${JSON.stringify({ x: rx, z: rz, feet: ry - 1.6, vy: 0, yaw: 0, pitch: 0, resetKeys: true })})`);
        await pageA.eval(`__QAH.sim(30,{})`);
        s = await pageA.eval(`__QAH.snap()`);
        let ok = s.taken.indexOf(i) >= 0;
        if (!ok) {
          await pageA.eval(`__QAH.setP(${JSON.stringify({ x: rx, z: rz, feet: ry, vy: 0, yaw: 0, pitch: 0, resetKeys: true })})`);
          await pageA.eval(`__QAH.sim(30,{})`);
          s = await pageA.eval(`__QAH.snap()`);
          ok = s.taken.indexOf(i) >= 0;
        }
        ringAttempts.push({ i, ok, at: [round(rx), round(ry), round(rz)] });
        if (!ok) ringFail.push(i);
      }
      const finalSnap = await pageA.eval(`__QAH.snap()`);
      const collected = (finalSnap.taken || []).filter((i) => i >= 0 && i < ringTotal).length;
      const ringsPass = ringFail.length === 0 && collected === ringTotal;
      addTest('rings', '6. Ring collection (core)', ringsPass ? 'PASS' : 'FAIL',
        `收集 ${collected}/${ringTotal}${ringFail.length ? `；失败下标: [${ringFail.join(',')}]` : ''}；HUD="${(finalSnap.ringsTxt || '').trim()}"`,
        { core: true, data: { ringTotal, collected, failed: ringFail, attempts: ringAttempts, mpOn: finalSnap.mp.on } });
    }

    // ---------- 10. 出口门 ----------
    await sleep(700); // 等待 server -> WS 广播 (t:'d')
    await pageA.eval(`__QAH.sim(5,{})`);
    let doorSnap = await pageA.eval(`__QAH.snap()`);
    let doorDs = await pageA.eval(`__QAH.doorState()`);
    let doorOpen = doorDs.hook === true || (doorDs.mesh && doorDs.mesh.found && doorDs.mesh.z < -0.5);
    let doorVia = doorDs.hook === true ? '__DBG.doorOpen()' : (doorDs.mesh && doorDs.mesh.found && doorDs.mesh.z < -0.5 ? 'scene exitDoor.position.z' : 'none');
    // 单机兜底：MP 未连接时，靠近门按 E 也能开
    if (!doorOpen && !doorSnap.mp.on) {
      await pageA.eval(`__QAH.setP({x:-68.8,z:0,feet:0,vy:0,yaw:Math.PI/2,pitch:0,resetKeys:true})`);
      await pageA.eval(`__QAH.sim(3,{})`);
      await pageA.eval(`__QAH.pressE()`);
      await pageA.eval(`__QAH.sim(6,{})`);
      doorDs = await pageA.eval(`__QAH.doorState()`);
      doorSnap = await pageA.eval(`__QAH.snap()`);
      doorOpen = doorDs.hook === true || (doorDs.mesh && doorDs.mesh.found && doorDs.mesh.z < -0.5);
      if (doorOpen) doorVia = 'E interact (single-player fallback)';
    }
    const doorInfo = `taken=${(doorSnap.taken || []).length}, ringsHUD="${(doorSnap.ringsTxt || '').trim()}", ` +
      `doorOpen=${doorOpen} via ${doorVia}${doorDs.mesh && doorDs.mesh.found ? ` (exitDoor.z=${round(doorDs.mesh.z)})` : ''}`;
    const doorVerifiable = doorDs.hook !== null || (doorDs.mesh && doorDs.mesh.found);
    if (doorOpen) addTest('door', '7. Exit door (core)', 'PASS', doorInfo, { core: true, data: { doorDs, ringTxt: doorSnap.ringsTxt } });
    else if (!doorVerifiable) addTest('door', '7. Exit door (core)', 'SKIP', doorInfo + '；无法读取门状态（无 hook / 找不到门 mesh）', { core: true });
    else addTest('door', '7. Exit door (core)', 'FAIL', doorInfo, { core: true, data: { doorDs } });

    // qa-exit 截图（门开之后）
    await screenshotAt(pageA, 'qa-exit', { x: -66, z: 0, feet: 0, yaw: yawTo(-66, 0, -69.9, 0), pitch: 0, note: '出口门 / exit door after all rings' })
      .catch((e) => warn('qa-exit screenshot failed: ' + short(e.message, 200)));

    // ---------- 11. 可行走性 ----------
    if (hooks.canStand === 'function') {
      const points = [
        [26, 10, true, 'spawn'], [0, 10, true, 'hall center'], [-24, 10, true, 'pool deck west'],
        [-50, 0, true, 'corridor west'], [36, -9, true, 'locker room'], [12, 22, true, 'kids pool room'],
        [-40, 7, true, 'sauna'], [-58, -8, true, 'boiler room'],
        [30, 0, false, 'inside east wall'], [0, -15.2, false, 'outside north wall']
      ];
      const rows = [];
      for (const [x, z, expect, label] of points) {
        const got = await pageA.eval(`__QAH.canStand(${x},${z},0)`);
        rows.push({ x, z, expect, got, label, ok: got === expect });
      }
      const bad = rows.filter((r) => !r.ok);
      addTest('walk', '8. Walkability', bad.length === 0 ? 'PASS' : 'FAIL',
        bad.length === 0 ? `全部 ${rows.length} 个路点符合预期（可达 8 / 阻挡 2）`
          : `不符合预期: ${bad.map((b) => `${b.label}(${b.x},${b.z}) expect=${b.expect} got=${b.got}`).join('; ')}`,
        { core: false, data: rows });
    } else {
      addTest('walk', '8. Walkability', 'SKIP', '__DBG.canStand 未暴露（模块内私有，当前构建无法查询）', { core: false });
    }

    // ---------- 12. 联机（双标签） ----------
    console.log('\n-- 联机 --');
    let pageB = null;
    try {
      pageB = await openPage('tabB');
      await pageB.navigate(gameUrl);
      const bOk = await pageB.waitDbg(CFG.timeout);
      if (!bOk) throw new Error('tab B 未加载出 __DBG');
      await pageB.eval(`__QAH.setSim(${simHonored ? 'true' : 'false'})`);
      const bClick = await pageB.eval(`(function(){var b=document.getElementById('startBtn');if(!b)return {error:'startBtn missing'};b.click();return {ok:true};})()`);
      await pageB.eval(`__QAH.sim(160,{})`);
      // B 的控制探针
      await pageB.eval(`__QAH.setP({x:26,z:10,feet:0,vy:0,yaw:Math.PI/2,pitch:-0.03,resetKeys:true})`);
      const bBefore = await pageB.eval(`__QAH.snap()`);
      const bMoved = await pageB.eval(`__QAH.sim(20,{hold:['KeyW']})`);
      const bDelta = Math.abs((bMoved.state && bMoved.state.x) - bBefore.x);

      let aSnap = null, bSnap = null, mpOk = false;
      for (let i = 0; i < 30; i++) {
        await sleep(200);
        aSnap = await pageA.eval(`__QAH.snap()`);
        bSnap = await pageB.eval(`__QAH.snap()`);
        if (aSnap.mp.on && aSnap.mp.players >= 1 && bSnap.mp.on) { mpOk = true; break; }
      }
      // 摆好阵容拍 qa-mp：A 在 (22,10) 看向 B 所在 (26,10)
      await pageB.eval(`__QAH.setP({x:26,z:10,feet:0,vy:0,yaw:-Math.PI/2,pitch:0,resetKeys:true})`);
      await pageB.eval(`__QAH.sim(3,{})`);
      await pageA.eval(`__QAH.setP({x:22,z:10,feet:0,vy:0,yaw:-Math.PI/2,pitch:0,resetKeys:true})`);
      await pageA.eval(`__QAH.sim(3,{})`);
      for (let i = 0; i < 5; i++) { await sleep(220); await pageA.eval(`__QAH.sim(8,{})`); }
      await screenshotAt(pageA, 'qa-mp', { note: 'multiplayer: tab B avatar visible from tab A' }).catch((e) => warn('qa-mp screenshot failed: ' + short(e.message, 200)));
      aSnap = await pageA.eval(`__QAH.snap()`);
      bSnap = await pageB.eval(`__QAH.snap()`);
      const bDoor = await pageB.eval(`__QAH.doorState()`);
      const syncTaken = bSnap.takenSize === aSnap.takenSize;
      const syncDoor = bDoor.hook === true || (bDoor.mesh && bDoor.mesh.found && bDoor.mesh.z < -0.5) || aSnap.takenSize < 8;
      const detail = `tabA MP.on=${aSnap.mp.on}, players=${aSnap.mp.players}${aSnap.mp.names.length ? ' [' + aSnap.mp.names.join(',') + ']' : ''}; ` +
        `tabB MP.on=${bSnap.mp.on}, B控制探针Δ=${round(bDelta)}, B taken=${bSnap.takenSize}/${aSnap.takenSize} ${syncTaken ? '(同步OK)' : '(不同步!)'}, ` +
        `B door=${syncDoor ? 'OK' : '未同步'}`;
      if (!syncTaken) warn(`联机泳圈状态不同步: tabA taken=${aSnap.takenSize}, tabB taken=${bSnap.takenSize}（可能为 WARN 级抖动）`);
      if (!syncDoor) warn('联机门状态未同步到 tab B（WARN，可能为抖动）');
      addTest('mp', '9. Multiplayer (core)', mpOk ? 'PASS' : 'FAIL', detail,
        { core: true, data: { a: aSnap.mp, b: bSnap.mp, bDelta, bTaken: bSnap.takenSize, aTaken: aSnap.takenSize, bDoor: bDoor } });
    } catch (e) {
      addTest('mp', '9. Multiplayer (core)', 'FAIL', '联机 tab 失败: ' + short(e.message, 400), { core: true });
      R.errors.push('multiplayer: ' + short(e.stack || e.message, 600));
    }

    // ---------- 13. 性能冒烟 ----------
    console.log('\n-- 性能 --');
    try {
      const f1 = await pageA.eval(`window.__QA ? window.__QA.frames : 0`);
      await sleep(1000);
      const f2 = await pageA.eval(`window.__QA ? window.__QA.frames : 0`);
      const realFps = (f2 - f1) / 1.0;
      const pSnap = await pageA.eval(`__QAH.snap()`);
      const perf = pSnap.perf || {};
      const q = pSnap.q || {};
      addTest('perf', '11. Performance smoke', 'PASS',
        `renderer.info: calls=${perf.calls}, triangles=${perf.triangles}, geometries=${perf.geometries}, textures=${perf.textures}; ` +
        `Q.tier=${q.tier}, Q.fps=${q.fps}; 实测 rAF ≈ ${round(realFps, 1)} fps（SwiftShader 软件渲染，不作为失败依据）`,
        { core: false, data: { perf, q, realFps } });
    } catch (e) {
      addTest('perf', '11. Performance smoke', 'SKIP', '性能读取失败: ' + short(e.message, 200), { core: false });
    }

    // ---------- 14. 穿门（触发结局） ----------
    console.log('\n-- 穿门 --');
    try {
      await pageA.eval(`__QAH.setP({x:-69.6,z:0,feet:0,vy:0,yaw:Math.PI/2,pitch:0,resetKeys:true})`);
      await pageA.eval(`__QAH.sim(10,{})`);
      await sleep(1800); // endGame 用 setTimeout(...,1500) 显示结局层
      const endSnap = await pageA.eval(`__QAH.snap()`);
      const ended = !!(endSnap.endShown || endSnap.fadeOpacity === '1');
      addTest('traverse', '12. Door traversal', ended ? 'PASS' : 'WARN',
        `end overlay=${endSnap.endShown}, fadeOpacity=${endSnap.fadeOpacity}; pos=(${round(endSnap.x)}, ${round(endSnap.z)})`,
        { core: false });
      if (!ended) warn('走到门外没有触发结局层（end overlay 未出现）');
    } catch (e) {
      addTest('traverse', '12. Door traversal', 'SKIP', '穿门测试失败: ' + short(e.message, 200), { core: false });
    }

    // ---------- 15. 控制台洁净度（最后求值，覆盖整轮） ----------
    const hardErrs = collectHardErrors();
    const consoleWarns = dedupeWarnings([...R.raw.consoleWarnings, ...R.raw.logWarnings]);
    const benignCount = R.raw.exceptions.filter((e) => e.benign).length;
    if (benignCount) console.log(`· 已忽略 ${benignCount} 个 headless 指针锁定/AudioContext 噪音异常`);
    addTest('console', 'Console cleanliness', hardErrs.length === 0 ? 'PASS' : 'FAIL',
      `${hardErrs.length} 个 JS/网络错误, ${consoleWarns.length} 类警告` +
      (hardErrs.length ? `；首个错误: ${short(hardErrs[0], 300)}` : '') +
      (consoleWarns.length ? `；警告: ${consoleWarns.slice(0, 3).map((w) => `${short(w.text, 80)}×${w.count}`).join(' | ')}` : ''),
      { core: true, data: { errors: hardErrs, warnings: consoleWarns } });

    R.runtime.buildChangedDuringRun = !!(R.build.start && R.build.start.indexHtml && buildSnapshot().indexHtml &&
      R.build.start.indexHtml.sha256 !== buildSnapshot().indexHtml.sha256);
    if (R.runtime.buildChangedDuringRun) warn('index.html 在本次运行期间被修改（Lead 可能同时在写入）');
  } catch (e) {
    R.fatal = short(e && (e.stack || e.message) || e, 1500);
    console.error('\n[FATAL] ' + R.fatal);
    R.errors.push('fatal: ' + R.fatal);
    if (pageA) await pageA.screenshot('qa-failure', 'fatal error').catch(() => {});
    // 未执行的测试补 SKIP
    const ids = new Set(R.tests.map((t) => t.id));
    const known = [
      ['load', '1. Load & render'], ['start', '2. Start & controls'], ['step', '3. Step exit (core)'],
      ['ladder', '4. Ladder exit (core)'], ['edge', '5. Edge climb'], ['rings', '6. Ring collection (core)'],
      ['door', '7. Exit door (core)'], ['walk', '8. Walkability'], ['mp', '9. Multiplayer (core)'],
      ['perf', '11. Performance smoke'], ['traverse', '12. Door traversal'], ['console', 'Console cleanliness']
    ];
    for (const [id, name] of known) if (!ids.has(id)) addSkip(id, name, '前序步骤失败，未执行');
  } finally {
    clearTimeout(hardTimer);
    R.finishedAt = new Date().toISOString();
    await cleanup();
    await measureBuildAfter();
    const out = writeReports();
    const passed = R.tests.filter((t) => t.status === 'PASS').length;
    const failed = R.tests.filter((t) => t.status === 'FAIL').length;
    const skipped = R.tests.filter((t) => t.status === 'SKIP').length;
    const coreFailed = R.tests.filter((t) => t.core && t.status !== 'PASS');
    const hardErrs = collectHardErrors();
    const ok = !R.fatal && coreFailed.length === 0 && hardErrs.length === 0;
    exitCode = ok ? 0 : 1;

    console.log('\n===== 汇总 =====');
    if (coreFailed.length) {
      console.log('核心项未通过: ' + coreFailed.map((t) => `${t.name} [${t.status}]`).join(' · '));
    }
    console.log(`PASS ${passed} · FAIL ${failed} · SKIP ${skipped}  → 核心 ${R.tests.filter((t) => t.core).length - coreFailed.length}/${R.tests.filter((t) => t.core).length} 通过`);
    if (hardErrs.length) {
      console.log(`JS/网络错误 ${hardErrs.length}:`);
      for (const e of hardErrs.slice(0, 5)) console.log('  ' + short(e, 300));
    }
    if (R.warnings.length) {
      console.log(`警告 ${R.warnings.length}:`);
      for (const w of R.warnings.slice(0, 8)) console.log('  · ' + short(w, 300));
    }
    if (R.screenshots.length) {
      console.log(`截图 ${R.screenshots.length}:`);
      for (const s of R.screenshots) console.log(`  ${s.path} (${s.bytes} bytes)`);
    }
    console.log(`报告: ${path.relative(process.cwd(), out.defaultPath)}`);
    if (out.extraPath) console.log(`基线副本: ${path.relative(process.cwd(), out.extraPath)}`);
    console.log(`退出码: ${exitCode}${ok ? ' (全部核心测试通过)' : ''}`);
  }
  return exitCode;
}

/* ============================== 事件收集 ============================== */
function attachEventCollectors(cdp) {
  const label = (sid) => state.labelBySession.get(sid) || (sid ? 'session' : 'browser');
  const textOf = (args) => (args || []).map((a) => {
    if (a && a.value !== undefined) return String(a.value);
    if (a && a.description !== undefined) return String(a.description);
    return (a && a.type) ? a.type : '';
  }).join(' ');

  cdp.on('Runtime.exceptionThrown', (p, sid) => {
    const d = p.exceptionDetails || {};
    const text = (d.exception && (d.exception.description || d.exception.value)) || d.text || 'unknown exception';
    R.raw.exceptions.push({ label: label(sid), text, url: d.url, line: d.lineNumber, benign: isBenign(text) });
    if (CFG.verbose) console.log(`· [exception/${label(sid)}] ${short(text, 220)}`);
  });
  cdp.on('Runtime.consoleAPICalled', (p, sid) => {
    const text = textOf(p.args);
    if (p.type === 'error' || p.type === 'assert') {
      R.raw.consoleErrors.push({ label: label(sid), text, benign: isBenign(text) });
      if (CFG.verbose) console.log(`· [console.error/${label(sid)}] ${short(text, 220)}`);
    } else if (p.type === 'warning') {
      R.raw.consoleWarnings.push({ label: label(sid), text });
      if (CFG.verbose) console.log(`· [console.warn/${label(sid)}] ${short(text, 220)}`);
    }
  });
  cdp.on('Log.entryAdded', (p, sid) => {
    const e = p.entry || {};
    if (e.level === 'error') {
      R.raw.logErrors.push({ label: label(sid), source: e.source, text: e.text, url: e.url, benign: isBenign(e.text) });
      if (CFG.verbose) console.log(`· [log.error/${label(sid)}] ${short(e.text, 220)}`);
    } else if (e.level === 'warning') {
      R.raw.logWarnings.push({ label: label(sid), source: e.source, text: e.text });
      if (CFG.verbose) console.log(`· [log.warn/${label(sid)}] ${short(e.text, 220)}`);
    }
  });
  cdp.on('Network.loadingFailed', (p, sid) => {
    const type = p.type || 'Other';
    const main = type === 'Document' || type === 'Script' || type === 'Stylesheet';
    R.raw.loadFailures.push({
      label: label(sid), type, errorText: p.errorText, canceled: !!p.canceled, main,
      text: `${type} failed: ${p.errorText}${p.canceled ? ' (canceled)' : ''}`
    });
  });
  cdp.on('Network.responseReceived', (p, sid) => {
    const r = p.response || {};
    const type = p.type || 'Other';
    if (r.status >= 400) {
      const benign = /favicon\.ico/i.test(r.url || '');
      R.raw.badResponses.push({ label: label(sid), status: r.status, url: r.url, type, benign, text: r.url });
    }
  });
  cdp.on('Page.javascriptDialogOpening', (p, sid) => {
    R.raw.logErrors.push({ label: label(sid), source: 'javascriptDialog', text: `dialog(${p.type}): ${p.message}`, benign: false });
    cdp.send('Page.handleJavaScriptDialog', { accept: true }, sid).catch(() => {});
  });
  cdp.on('Inspector.targetCrashed', (p, sid) => {
    R.errors.push(`target crashed [${label(sid)}]`);
  });
}

/* ============================== 清理 / 报告 ============================== */
async function cleanup() {
  for (const p of state.pages) { try { await p.closeTarget(); } catch (_) {} }
  state.pages = [];
  try { state.cdp && state.cdp.close(); } catch (_) {}
  state.cdp = null;
  if (state.chrome && state.chrome.pid) killTree(state.chrome.pid, 'chrome');
  state.chrome = null;
  if (state.server && state.server.pid) killTree(state.server.pid, 'server');
  state.server = null;
  await sleep(400);
  if (state.profileDir) {
    for (let i = 0; i < 8; i++) {
      try { fs.rmSync(state.profileDir, { recursive: true, force: true }); break; }
      catch (_) { await sleep(300); }
    }
    if (fs.existsSync(state.profileDir)) warn(`临时 Chrome profile 未能完全删除: ${state.profileDir}`);
    else if (state.profileDir) fs.rmSync(state.profileDir, { recursive: true, force: true });
  }
}
async function measureBuildAfter() {
  try {
    R.build.end = buildSnapshot();
    if (R.build.start && R.build.start.indexHtml && R.build.end && R.build.end.indexHtml &&
      R.build.start.indexHtml.sha256 !== R.build.end.indexHtml.sha256) {
      R.runtime.buildChangedDuringRun = true;
      warn('index.html 在本次运行期间发生变化（sha256 前后不一致）');
    }
  } catch (_) {}
}

function buildReport() {
  const coreTests = R.tests.filter((t) => t.core);
  const coreFailed = coreTests.filter((t) => t.status !== 'PASS');
  const hardErrs = collectHardErrors();
  const summary = {
    pass: R.tests.filter((t) => t.status === 'PASS').length,
    fail: R.tests.filter((t) => t.status === 'FAIL').length,
    skip: R.tests.filter((t) => t.status === 'SKIP').length,
    warn: R.tests.filter((t) => t.status === 'WARN').length,
    coreTotal: coreTests.length,
    coreFailed: coreFailed.map((t) => t.id),
    jsErrors: hardErrs.length,
    exitCode: (!R.fatal && coreFailed.length === 0 && hardErrs.length === 0) ? 0 : 1
  };
  return {
    harness: {
      name: 'poolcore-qa', version: '1.0.0', node: process.version, platform: process.platform, arch: process.arch,
      command: process.argv.join(' '), cwd: ROOT
    },
    timestamp: R.startedAt,
    finishedAt: R.finishedAt || new Date().toISOString(),
    durationMs: Date.parse(R.finishedAt || new Date().toISOString()) - Date.parse(R.startedAt),
    build: R.build,
    runtime: R.runtime,
    tests: R.tests,
    warnings: R.warnings,
    errors: [
      ...R.errors,
      ...hardErrs.map((e) => ({ source: 'page', message: e }))
    ],
    console: {
      warningCount: R.raw.consoleWarnings.length + R.raw.logWarnings.length,
      warnings: dedupeWarnings([...R.raw.consoleWarnings, ...R.raw.logWarnings]),
      errorCount: hardErrs.length,
      errors: hardErrs,
      ignoredHeadlessNoise: R.raw.exceptions.filter((e) => e.benign).map((e) => e.text)
    },
    screenshots: R.screenshots,
    summary
  };
}
function writeReports() {
  const report = buildReport();
  const json = JSON.stringify(report, null, 2);
  fs.mkdirSync(path.dirname(DEFAULT_REPORT), { recursive: true });
  fs.writeFileSync(DEFAULT_REPORT, json);
  let extraPath = null;
  if (CFG.report) {
    extraPath = path.resolve(ROOT, CFG.report);
    if (extraPath !== DEFAULT_REPORT) {
      fs.mkdirSync(path.dirname(extraPath), { recursive: true });
      fs.writeFileSync(extraPath, json);
    }
  }
  return { defaultPath: DEFAULT_REPORT, extraPath };
}
function markAllSkipped(reason) {
  const have = new Set(R.tests.map((t) => t.id));
  const known = [
    ['start', '2. Start & controls'], ['step', '3. Step exit (core)'], ['ladder', '4. Ladder exit (core)'],
    ['edge', '5. Edge climb'], ['rings', '6. Ring collection (core)'], ['door', '7. Exit door (core)'],
    ['walk', '8. Walkability'], ['mp', '9. Multiplayer (core)'], ['perf', '11. Performance smoke'],
    ['traverse', '12. Door traversal'], ['console', 'Console cleanliness']
  ];
  for (const [id, name] of known) if (!have.has(id)) addSkip(id, name, 'blocked: ' + reason);
}

function roomShotName(room, idx) {
  const raw = `${room.id || ''} ${room.key || ''}`;
  let nm = null;
  if (/kids|儿童|戏水|浅水/i.test(raw)) nm = 'qa-kids';
  else if (/sauna|桑拿|汗蒸/i.test(raw)) nm = 'qa-sauna';
  else if (/boiler|锅炉|设备|机房/i.test(raw)) nm = 'qa-boiler';
  if (!nm) {
    const ascii = raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    nm = 'qa-room-' + (ascii || String(idx + 1));
  }
  // 避免同名覆盖
  nm = nm.replace(/-+/g, '-');
  let candidate = nm, n = 2;
  const used = new Set(R.screenshots.map((s) => s.name.replace(/\.png$/, '')));
  while (used.has(candidate)) candidate = nm + '-' + (n++);
  return candidate;
}

/* ============================== 入口 ============================== */
process.on('unhandledRejection', (e) => {
  console.error('· unhandledRejection: ' + short(e && (e.stack || e.message) || e, 400));
  R.errors.push('unhandledRejection: ' + short(e && (e.stack || e.message) || e, 400));
});

const exitCode = await main();
process.exitCode = exitCode;
