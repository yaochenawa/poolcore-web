/* Lead 开发期验证：启动服务器 + headless Chrome，检查运行时错误、出水路径、泳圈与场景截图。
   用法: node tools/_lead-verify.mjs [page]  (默认 index.stub.html) */
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 8814, DPORT = 9314;
const PAGE = process.argv[2] || 'index.stub.html';
const SHOTS = path.join(ROOT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const log = (...a) => console.log(...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = url => new Promise((res, rej) => {
  const q = http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res({ status: r.statusCode, body: d })); });
  q.on('error', rej); q.setTimeout(2500, () => { q.destroy(); rej(new Error('timeout')); });
});

const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let chrome, ws, cdp;
const kill = () => {
  try { ws?.close(); } catch {}
  if (chrome?.pid) spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { windowsHide: true });
  if (srv?.pid) spawnSync('taskkill', ['/PID', String(srv.pid), '/T', '/F'], { windowsHide: true });
};
process.on('exit', kill);

(async () => {
  for (let i = 0; i < 50; i++) { try { const r = await get(`http://127.0.0.1:${PORT}/${PAGE}`); if (r.status === 200) break; } catch {} await sleep(150); }
  const prof = path.join(ROOT, 'tools', '.lead-profile');
  fs.rmSync(prof, { recursive: true, force: true });
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DPORT}`, `--user-data-dir=${prof}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720', '--hide-scrollbars',
    '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });

  let wsUrl;
  for (let i = 0; i < 80; i++) { try { const r = await get(`http://127.0.0.1:${DPORT}/json/version`); wsUrl = JSON.parse(r.body).webSocketDebuggerUrl; break; } catch {} await sleep(200); }
  if (!wsUrl) throw new Error('chrome ws not ready');
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws error')); });
  let id = 0; const pend = new Map(); const evs = [];
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pend.has(msg.id)) { const p = pend.get(msg.id); pend.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); }
    else if (msg.method) evs.push(msg);
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  cdp = { close: () => ws.close() };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => send(m, p, sessionId);
  await s('Page.enable'); await s('Runtime.enable'); await s('Log.enable'); await s('Console.enable'); await s('Network.enable');
  const ev = async expr => { const r = await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result?.value; };
  const shot = async name => {
    const r = await s('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64'));
    log('  shot', name);
  };

  await s('Page.navigate', { url: `http://127.0.0.1:${PORT}/${PAGE}?demo` });
  let ok = false;
  for (let i = 0; i < 100; i++) { ok = await ev('typeof window.__DBG!=="undefined"'); if (ok) break; await sleep(200); }
  log('DBG ready:', ok);
  const errs = () => evs.filter(e => e.method === 'Runtime.exceptionThrown').map(e => {
    try { return e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text; } catch { return '?'; }
  });
  if (!ok) {
    log('EXCEPTIONS', JSON.stringify(errs(), null, 2));
    log('LOGS', JSON.stringify(evs.filter(e => e.method === 'Log.entryAdded').map(e => e.params.entry.text).slice(0, 20), null, 2));
    log('NETFAIL', JSON.stringify(evs.filter(e => e.method === 'Network.loadingFailed').map(e => e.params.errorText).slice(0, 10)));
    throw new Error('page did not boot');
  }
  await sleep(1200);
  await s('Page.bringToFront');
  await shot('lead-demo.png');

  log('start:', await ev(`(()=>{__DBG.startGame();__DBG.skipIntro();return __DBG.state;})()`));
  await sleep(600);
  const state = () => ev('(()=>{const D=__DBG,P=D.P;return {x:+P.x.toFixed(2),z:+P.z.toFixed(2),feet:+P.feet.toFixed(2),inWater:P.inWater,surface:P.surface,grounded:P.grounded,taken:D.taken.size,state:D.state,mp:D.MP.players.size,zone:D.zoneAt(P.x,P.z)};})()');
  log('state0', await state());
  log('render', await ev('JSON.stringify({calls:__DBG.renderer.info.render.calls,tris:__DBG.renderer.info.render.triangles,prog:__DBG.renderer.info.programs.length,tier:__DBG.Q.tier})'));

  /* 场景截图（在收集泳圈前） */
  async function view(name, x, z, feet, yaw, pitch = 0) {
    await ev(`(()=>{const P=__DBG.P;P.x=${x};P.z=${z};P.feet=${feet};P.vy=0;P.yaw=${yaw};P.pitch=${pitch};P.grounded=false;return 1;})()`);
    await sleep(450);
    await shot(name);
  }
  await view('lead-hall.png', 25, 10, 0, Math.PI / 2, -0.06);
  await view('lead-pool.png', 12, 6, -0.87, Math.PI / 2, -0.04);
  await view('lead-kids.png', 9.4, 20.5, 0, -Math.PI / 2, 0.02);
  await view('lead-kids2.png', 19, 17.5, 0, Math.PI, 0.05);
  await view('lead-sauna.png', -45, 4.2, 0, Math.PI, 0.0);
  await view('lead-boiler.png', -55.5, -5.2, 0, Math.PI / 2, 0.02);
  await view('lead-corridor.png', -40, 0, 0, Math.PI / 2, 0);
  await view('lead-bleachers.png', 23.5, 0, 0, -Math.PI / 2, 0.06);
  await view('lead-underwater.png', 0.5, 0.5, -2.3, Math.PI / 2, -0.02);

  /* 出水测试 */
  await ev(`(()=>{const P=__DBG.P;P.x=13.4;P.z=6;P.feet=-0.87;P.vy=0;P.yaw=-Math.PI/2;P.pitch=0;__DBG.keys.KeyW=true;return 1;})()`);
  await sleep(2600);
  await ev('__DBG.keys.KeyW=false');
  log('STEP-EXIT', await state());

  await ev(`(()=>{const P=__DBG.P;P.x=0;P.z=7.05;P.feet=-0.9;P.vy=0;P.grounded=false;return 1;})()`);
  await sleep(120);
  await ev('__DBG.tryInteract()');
  await sleep(300);
  log('EDGE-EXIT', await state());

  await ev(`(()=>{const P=__DBG.P;P.x=-6;P.z=-7.0;P.feet=-0.9;P.vy=0;P.grounded=false;return 1;})()`);
  await sleep(120);
  await ev('__DBG.tryInteract()');
  await sleep(300);
  log('LADDER-EXIT', await state());

  /* 泳圈收集 */
  const ringFeet = [0, -1.0, -2.55, 0, 0, 0, 0, -0.9, -0.5, 2.2, 1.0, 2.62];
  for (let i = 0; i < 12; i++) {
    const p = await ev(`(()=>{const r=__DBG.rings[${i}].m.position;return [r.x,r.y,r.z];})()`);
    await ev(`(()=>{const P=__DBG.P;P.x=${p[0]};P.z=${p[2]};P.feet=${ringFeet[i]};P.vy=0;P.grounded=false;return 1;})()`);
    await sleep(450);
  }
  await sleep(700);
  log('RINGS', await state(), await ev('__DBG.rings.map(r=>r.got)'));
  log('door', await ev('({open:__DBG.state.doorOpen,size:__DBG.taken.size})'));

  log('EXCEPTIONS', JSON.stringify(errs(), null, 2));
  const warn = evs.filter(e => e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error').map(e => e.params.args?.map(a => a.value ?? a.description).join(' '));
  log('CONSOLE-ERRORS', JSON.stringify(warn, null, 2));
  log('LOGS', JSON.stringify(evs.filter(e => e.method === 'Log.entryAdded' && e.params.entry.level === 'error').map(e => e.params.entry.text).slice(0, 20), null, 2));
  log('done');
  kill();
  process.exit(0);
})().catch(e => { log('FATAL', e.stack); kill(); process.exit(1); });
