#!/usr/bin/env node
/*
 * 池核 POOLCORE · 总控台服务器
 * --------------------------------
 * 用法:  node server.js [--tunnel]
 *   --tunnel  同时启动 cloudflared 快速隧道并打印公网地址
 * 功能: 静态文件服务 + WebSocket 联机（同端口 /ws，零依赖）
 * 退出: 关闭窗口或 Ctrl+C —— 网站与隧道一并停止
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execSync } = require('child_process');

const PORT = Number(process.env.PORT || 8790);
const ROOT = __dirname;
const TUNNEL = process.argv.includes('--tunnel');
const CLOUDFLARED = process.env.CLOUDFLARED || 'D:\\github\\cloudflared.exe';

/* ---------------- WebSocket（RFC6455 最小实现） ---------------- */
const clients = new Set(); // 全部已握手的 socket
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function wsFrame(sock, opcode, payload) {
  if (!sock.writable) return;
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode; header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode; header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  try { sock.write(Buffer.concat([header, payload])); } catch (_) {}
}
function wsSend(sock, obj) {
  wsFrame(sock, 0x1, Buffer.from(JSON.stringify(obj), 'utf8'));
}
function wsBroadcast(obj, exceptSock) {
  const data = Buffer.from(JSON.stringify(obj), 'utf8');
  for (const s of clients) {
    if (s === exceptSock || !s.writable) continue;
    wsFrame(s, 0x1, data);
  }
}
function wsOnData(sock, chunk) {
  sock._buf = sock._buf ? Buffer.concat([sock._buf, chunk]) : chunk;
  for (;;) {
    const b = sock._buf;
    if (b.length < 2) return;
    const opcode = b[0] & 0x0f;
    const fin = (b[0] & 0x80) !== 0;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) {
      if (b.length < 4) return;
      len = b.readUInt16BE(2); off = 4;
    } else if (len === 127) {
      if (b.length < 10) return;
      const big = b.readBigUInt64BE(2);
      if (big > 65536n) { sock.destroy(); return; }
      len = Number(big); off = 10;
    }
    if (len > 65536) { sock.destroy(); return; }
    const mlen = masked ? 4 : 0;
    if (b.length < off + mlen + len) return;
    let payload = b.slice(off + mlen, off + mlen + len);
    if (masked) {
      const mask = b.slice(off, off + 4);
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    }
    sock._buf = b.slice(off + mlen + len);
    sock._alive = true;
    if (opcode === 0x8) { // close
      wsFrame(sock, 0x8, Buffer.alloc(0));
      sock.end(); return;
    } else if (opcode === 0x9) { // ping -> pong
      wsFrame(sock, 0xA, payload);
    } else if (opcode === 0xA) { // pong
    } else if (opcode === 0x1 || opcode === 0x2) {
      if (!fin) { sock._frag = sock._frag ? Buffer.concat([sock._frag, payload]) : payload; continue; }
      handleMessage(sock, payload);
    } else if (opcode === 0x0) {
      sock._frag = sock._frag ? Buffer.concat([sock._frag, payload]) : payload;
      if (fin) { const f = sock._frag; sock._frag = null; handleMessage(sock, f); }
    }
  }
}

/* ---------------- 房间状态 ---------------- */
const players = new Map(); // id -> {id,name,c,sock,x,y,z,yaw,sw}
let nextId = 1;
const taken = new Set();   // 已收集泳圈下标 0..11
let doorOpen = false;
const RINGS_TOTAL = 12;

function handleMessage(sock, payload) {
  let m;
  try { m = JSON.parse(payload.toString('utf8')); } catch (_) { return; }
  if (!m || typeof m !== 'object') return;
  const pid = sock._pid;
  if (m.t === 'j' && !pid) {
    if (players.size >= 16) { wsSend(sock, { t: 'full' }); sock.end(); return; }
    const id = nextId++;
    const name = String(m.name || '').replace(/[^\u4e00-\u9fa5\w-]/g, '').slice(0, 8) || ('泳客-' + String(id).padStart(2, '0'));
    const c = MP_COLORS[(id - 1) % MP_COLORS.length];
    const p = { id, name, c, sock, x: 0, y: 1.6, z: 0, yaw: 0, sw: 0 };
    players.set(id, p); sock._pid = id;
    const others = [];
    for (const q of players.values()) if (q.id !== id) others.push({ id: q.id, name: q.name, c: q.c });
    wsSend(sock, { t: 'w', id, c, taken: [...taken], door: doorOpen, players: others });
    wsBroadcast({ t: 'join', p: { id, name, c } }, sock);
    log(`${name} 进入了泳池馆 (当前 ${players.size} 人)`);
    return;
  }
  const p = pid && players.get(pid);
  if (!p) return;
  if (m.t === 's') {
    p.x = clampN(m.x, -120, 120); p.y = clampN(m.y, -5, 12); p.z = clampN(m.z, -120, 120);
    p.yaw = clampN(m.yaw, -8, 8); p.sw = m.sw ? 1 : 0;
    wsBroadcast({ t: 's', i: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, sw: p.sw }, sock);
  } else if (m.t === 'r') {
    const i = m.i | 0;
    if (i >= 0 && i < RINGS_TOTAL && !taken.has(i)) {
      taken.add(i);
      const n = taken.size;
      wsBroadcast({ t: 'r', i, by: p.id, n });
      log(`${p.name} 拾起泳圈 ${i} (${n}/${RINGS_TOTAL})`);
      if (n >= RINGS_TOTAL && !doorOpen) {
        doorOpen = true;
        wsBroadcast({ t: 'd' });
        log('出口的门开了');
      }
    }
  }
}
function clampN(v, a, b) { v = Number(v); if (!isFinite(v)) return a; return Math.min(b, Math.max(a, v)); }
function cleanupSocket(sock) {
  clients.delete(sock);
  const id = sock._pid;
  if (id && players.has(id)) {
    const p = players.get(id);
    players.delete(id);
    wsBroadcast({ t: 'l', id });
    log(`${p.name} 离开了 (剩余 ${players.size} 人)`);
  }
}
const MP_COLORS = ['#8fb8c9', '#c9a68f', '#9fc9a1', '#c99fb5', '#a49fc9', '#c9c08f', '#8fc9c4', '#c98f8f'];

// 心跳保活
setInterval(() => {
  for (const s of [...clients]) {
    if (!s._alive && s._lastPing) { try { s.destroy(); } catch (_) {} continue; }
    s._alive = false; s._lastPing = true;
    wsFrame(s, 0x9, Buffer.alloc(0));
  }
}, 25000);

/* ---------------- HTTP 静态文件 ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm'
};
function serve(req, res) {
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch (_) { res.writeHead(400); res.end(); return; }
  if (urlPath === '/') urlPath = '/index.html';
  const file = path.normalize(path.join(ROOT, urlPath));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('404'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
}

const server = http.createServer(serve);
server.on('upgrade', (req, socket) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname !== '/ws') { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  socket._buf = null; socket._alive = true; socket._lastPing = false;
  clients.add(socket);
  socket.on('data', (c) => wsOnData(socket, c));
  socket.on('close', () => cleanupSocket(socket));
  socket.on('error', () => { try { socket.destroy(); } catch (_) {} cleanupSocket(socket); });
  socket.on('end', () => cleanupSocket(socket));
});

/* ---------------- 日志 ---------------- */
function ts() { return new Date().toLocaleTimeString('zh-CN', { hour12: false }); }
function log(msg) { console.log(`[${ts()}] ${msg}`); }

/* ---------------- cloudflared 隧道 ---------------- */
let cfChild = null;
let shuttingDown = false;
function startTunnel() {
  if (!fs.existsSync(CLOUDFLARED)) {
    console.log(`[!] 未找到 cloudflared (${CLOUDFLARED})，跳过公网隧道（仅局域网/本机可访问）`);
    console.log(`    可设置环境变量 CLOUDFLARED 指定路径后重试`);
    return;
  }
  let attempts = 0;
  const launch = () => {
    if (shuttingDown) return;
    attempts++;
    const proto = (attempts % 2 === 1) ? 'quic' : 'http2';
    log(`隧道连接中 (第 ${attempts} 次 · ${proto})……`);
    let shown = false;
    cfChild = spawn(CLOUDFLARED,
      ['tunnel', '--url', `http://127.0.0.1:${PORT}`, '--no-autoupdate',
       '--edge-ip-version', '4', '--protocol', proto],
      { windowsHide: true });
    const feed = (d) => {
      const s = d.toString();
      process.stdout.write('  ' + s.trim().split(/\r?\n/).slice(-1)[0] + '\n');
      const m = s.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m && !shown) {
        shown = true;
        console.log('');
        console.log('  ================================================');
        console.log('     公网地址 (无需登录注册，直接分享给朋友):');
        console.log('');
        console.log(`     ${m[0]}`);
        console.log('');
        console.log('     同一网址打开 = 同一座泳池馆 (联机)');
        console.log('  ================================================');
        console.log('');
      }
    };
    cfChild.stdout.on('data', feed);
    cfChild.stderr.on('data', feed);
    cfChild.on('exit', (code) => {
      cfChild = null;
      if (shuttingDown) return;
      log(`隧道断开 (code=${code})，10 秒后自动重连……`);
      setTimeout(launch, 10000);
    });
  };
  launch();
}

/* ---------------- 启动 ---------------- */
server.on('listening', () => {
  console.log('');
  console.log('  ┌──────────────────────────────────────┐');
  console.log('  │      池 核  P O O L C O R E          │');
  console.log('  │        1 9 9 X  总控台               │');
  console.log('  └──────────────────────────────────────┘');
  console.log('');
  log(`本地服务已启动  http://127.0.0.1:${PORT}`);
  log(`联机服务已就绪  (同端口 /ws · 当前 0 人在馆)`);
  if (TUNNEL) startTunnel();
  console.log('');
  console.log('  关闭本窗口或按 Ctrl+C = 网站停止');
  console.log('');
});
listen();
let listenRetries = 6;
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    if (listenRetries > 0) {
      listenRetries--;
      log(`端口 ${PORT} 被占用 —— 正在自动结束旧进程……`);
      const killed = killPortOwners(PORT);
      if (!killed) log('  未找到可结束的监听进程，稍后重试……');
      setTimeout(listen, 1800);
    } else {
      console.error(`[!] 多次尝试后端口 ${PORT} 仍被占用，请手动关闭旧的池核窗口后重试。`);
      process.exit(1);
    }
  } else { console.error(e); }
});

/* 找出并结束占用端口的监听进程（跳过自己） */
function killPortOwners(port) {
  try {
    const out = execSync('netstat -ano -p tcp', { windowsHide: true }).toString();
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(/^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/i);
      if (m && Number(m[1]) === port) pids.add(Number(m[2]));
    }
    let killed = 0;
    for (const pid of pids) {
      if (pid === process.pid || pid === 0) continue;
      let name = '';
      try {
        const tl = execSync(`tasklist /FI "PID eq ${pid}" /FO CSV /NH`, { windowsHide: true }).toString();
        name = (tl.split('"')[1] || '').trim();
      } catch (_) {}
      try {
        execSync(`taskkill /PID ${pid} /F /T`, { windowsHide: true, stdio: 'pipe' });
        killed++;
        log(`  已结束旧进程 ${name || 'PID ' + pid} (PID ${pid})`);
      } catch (_) {}
    }
    return killed;
  } catch (_) { return 0; }
}
function listen() { server.listen(PORT, '127.0.0.1'); }

/* ---------------- 退出清理 ---------------- */
function shutdown() {
  log('正在停止……');
  shuttingDown = true;
  for (const s of [...clients]) { try { s.destroy(); } catch (_) {} }
  if (cfChild) { try { cfChild.kill(); } catch (_) {} }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1200);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('exit', () => { if (cfChild) try { cfChild.kill(); } catch (_) {} });
