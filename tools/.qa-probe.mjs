// temp probe: headless chrome + CDP + server + WebGL + rAF
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('C:\\Users\\yaochen\\Desktop\\池核');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 8811, DPORT = 9311;
fs.writeFileSync(path.join(ROOT, 'tools', '.probe.log'), 'start\n');

function get(url) {
  return new Promise((res, rej) => {
    const req = http.get(url, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res({ status: r.statusCode, body: d })); });
    req.on('error', rej); req.setTimeout(2000, () => { req.destroy(); rej(new Error('timeout')); });
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => { fs.appendFileSync(path.join(ROOT, 'tools', '.probe.log'), a.join(' ') + '\n'); console.log(...a); };

const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
srv.stdout.on('data', d => log('SRV', d.toString().trim().split('\n').slice(-1)[0]));
srv.stderr.on('data', d => log('SRVERR', d.toString().trim()));

let chrome;
let cdp;
const cleanup = () => {
  try { if (cdp) cdp.close(); } catch {}
  if (chrome?.pid) spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { windowsHide: true });
  if (srv?.pid) spawnSync('taskkill', ['/PID', String(srv.pid), '/T', '/F'], { windowsHide: true });
};

(async () => {
  for (let i = 0; i < 40; i++) { try { const r = await get(`http://127.0.0.1:${PORT}/`); if (r.status === 200) { log('server up'); break; } } catch {} await sleep(150); }
  const prof = path.join(ROOT, 'tools', '.qa-probe-profile');
  fs.rmSync(prof, { recursive: true, force: true });
  chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${DPORT}`, `--user-data-dir=${prof}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-component-update', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--window-size=1280,720', '--hide-scrollbars', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', 'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  chrome.stderr.on('data', d => { const s = d.toString().trim(); if (s) log('CHROME', s.slice(0, 200)); });
  let wsUrl;
  for (let i = 0; i < 60; i++) {
    try { const r = await get(`http://127.0.0.1:${DPORT}/json/version`); wsUrl = JSON.parse(r.body).webSocketDebuggerUrl; break; } catch {}
    await sleep(200);
  }
  log('ws', wsUrl);
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = e => rej(new Error('wserr')); });
  let id = 0; const pend = new Map(); const evs = [];
  ws.onmessage = m => { const msg = JSON.parse(m.data); if (msg.id && pend.has(msg.id)) { const p = pend.get(msg.id); pend.delete(msg.id); msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result); } else if (msg.method) evs.push(msg); };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); });
  cdp = { close: () => ws.close() };
  log('version', JSON.stringify(await send('Browser.getVersion')));
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => send(m, p, sessionId);
  await s('Page.enable'); await s('Runtime.enable'); await s('Log.enable'); await s('Console.enable'); await s('Network.enable');
  await s('Page.addScriptToEvaluateOnNewDocument', { source: `window.__PROBE={frames:0}; const _raf=window.requestAnimationFrame.bind(window); window.requestAnimationFrame=(cb)=>_raf(t=>{window.__PROBE.frames++;return cb(t);});` });
  await s('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
  const ev = async (expr, awaitPromise = false) => { const r = await s('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise }); return r.result?.value; };
  let dbg = null;
  for (let i = 0; i < 100; i++) { dbg = await ev('typeof window.__DBG!=="undefined"'); if (dbg) break; await sleep(200); }
  log('dbg', dbg);
  const info = await ev(`(()=>{const D=window.__DBG;const gl=D.renderer.getContext();return {frames:window.__PROBE.frames,rev:gl.getParameter(gl.VERSION),rend:gl.getParameter(gl.RENDERER),calls:D.renderer.info.render.calls,tris:D.renderer.info.render.triangles,px:D.renderer.getPixelRatio(),size:[innerWidth,innerHeight]};})()`);
  log('info', JSON.stringify(info));
  await sleep(1000);
  log('frames-after-1s', await ev('window.__PROBE.frames'), 'Qn', await ev('__DBG.Q.n'), 'fps', await ev('__DBG.Q.fps'));
  await s('Page.bringToFront');
  const shot = await s('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.writeFileSync(path.join(ROOT, 'shots', 'qa-probe.png'), Buffer.from(shot.data, 'base64'));
  log('shot bytes', fs.statSync(path.join(ROOT, 'shots', 'qa-probe.png')).size);
  // click start, wait intro
  log('click', await ev(`document.getElementById('startBtn').click(); 'ok'`));
  for (let i = 0; i < 40; i++) {
    await sleep(200);
    const st = await ev(`(()=>{const D=window.__DBG;return {dt:Math.abs(D.camera.position.x-D.P.x)+Math.abs(D.camera.position.z-D.P.z),frames:window.__PROBE.frames,Qn:D.Q.n,px:D.P.x,feet:D.P.feet};})()`);
    if (i % 5 === 0) log('wait', JSON.stringify(st));
    if (st.dt < 0.02 && st.frames > 20) { log('controls likely on at', i, JSON.stringify(st)); break; }
  }
  log('exceptions', JSON.stringify(evs.filter(e => e.method === 'Runtime.exceptionThrown').map(e => JSON.stringify(e.params.exceptionDetails).slice(0, 300))));
  log('consoleErrs', JSON.stringify(evs.filter(e => e.method === 'Runtime.consoleAPICalled' && (e.params.type === 'error' || e.params.type === 'warning')).map(e => e.params.type + ':' + JSON.stringify(e.params.args?.map(a => a.value ?? a.description)).slice(0, 300))));
  log('logs', JSON.stringify(evs.filter(e => e.method === 'Log.entryAdded').map(e => e.params.entry.level + ':' + e.params.entry.source + ':' + e.params.entry.text.slice(0, 200))));
  log('loadfail', JSON.stringify(evs.filter(e => e.method === 'Network.loadingFailed').map(e => JSON.stringify(e.params)).slice(0, 5)));
  cleanup();
})().catch(e => { log('FATAL', e.stack); cleanup(); process.exit(1); });
