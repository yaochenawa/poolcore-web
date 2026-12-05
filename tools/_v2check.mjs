
import * as THREE from './three.module.js';
import { buildTextures } from './textures.js';

/* ================= 基础 ================= */
const isTouch = ('ontouchstart' in window) && matchMedia('(pointer:coarse)').matches;
const demo = new URLSearchParams(location.search).has('demo');
const $ = id => document.getElementById(id);

const renderer = new THREE.WebGLRenderer({canvas:$('c'), antialias:true, powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch?1.75:2));
renderer.setSize(innerWidth,innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = !isTouch;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
const FOG_C = new THREE.Color(0xb6c9ce), FOG_UW = new THREE.Color(0x3f6b73);
const FOG_D = 0.030, FOG_DUW = 0.10;
scene.fog = new THREE.FogExp2(FOG_C, FOG_D);
scene.background = FOG_C.clone();

const camera = new THREE.PerspectiveCamera(70, innerWidth/innerHeight, 0.08, 220);
camera.rotation.order='YXZ';

addEventListener('resize',()=>{
  camera.aspect=innerWidth/innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth,innerHeight);
});

/* ================= 程序化贴图（细化） ================= */
const cnv=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
const cl=v=>Math.max(0,Math.min(255,v|0));
function mkTex(c,rx=1,ry=1){const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rx,ry);t.anisotropy=ANISO;return t;}

/* 高质量瓷砖贴图组：由 textures.js 程序化生成（含凹凸/高光贴图） */
const TEX = buildTextures({ quality: isTouch?'low':'high', aniso: ANISO, seed: 1999 });
const texScaleOf = k => (TEX[k] && TEX[k].scale) || 1;
function textCanvas(lines,{w=512,h=256,bg='#e7edee',fg='#2c4a58',size=44,ls=8,pad=28,mono=false}={}){
  const c=cnv(w,h),g=c.getContext('2d');
  g.fillStyle=bg;g.fillRect(0,0,w,h);
  g.strokeStyle='rgba(60,90,100,.5)';g.lineWidth=6;g.strokeRect(7,7,w-14,h-14);
  g.fillStyle=fg;g.textAlign='center';g.textBaseline='middle';
  const lh=size*1.5, y0=h/2-(lines.length-1)*lh/2;
  g.font=`${mono?'monospace':''}bold ${size}px "Microsoft YaHei",sans-serif`;
  lines.forEach((L,i)=>g.fillText(L, w/2, y0+i*lh));
  return c;
}
function exitSignCanvas(on){
  const c=cnv(512,160),g=c.getContext('2d');
  g.fillStyle='#101418';g.fillRect(0,0,512,160);
  if(on){g.shadowColor='#ff3b3b';g.shadowBlur=34;}
  g.fillStyle=on?'#ff5347':'#5e2a28';
  g.font='bold 92px "Microsoft YaHei",sans-serif';g.textAlign='center';g.textBaseline='middle';
  g.fillText('出口 EXIT',256,84);
  return c;
}
function clockCanvas(){
  const c=cnv(256,256),g=c.getContext('2d');
  g.fillStyle='#dfe7e8';g.beginPath();g.arc(128,128,124,0,6.29);g.fill();
  g.strokeStyle='#5d7278';g.lineWidth=10;g.stroke();
  g.fillStyle='#2c4048';
  for(let i=0;i<12;i++){const a=i/12*6.283;
    g.fillRect(128+Math.sin(a)*104-3,128-Math.cos(a)*104-3,6,6);}
  g.strokeStyle='#22343a';g.lineCap='round';
  g.lineWidth=10;g.beginPath();g.moveTo(128,128);g.lineTo(128+52*Math.sin(3.13),128-52*Math.cos(3.13));g.stroke();
  g.lineWidth=6;g.beginPath();g.moveTo(128,128);g.lineTo(128+88*Math.sin(0.61),128-88*Math.cos(0.61));g.stroke();
  g.fillStyle='rgba(70,95,100,.14)';g.beginPath();g.ellipse(150,160,60,40,0.5,0,6.29);g.fill();
  return c;
}
function depthCanvas(txt){
  const c=cnv(256,256),g=c.getContext('2d');
  g.clearRect(0,0,256,256);
  g.fillStyle='rgba(30,58,90,.85)';g.textAlign='center';g.textBaseline='middle';
  g.font='bold 150px "Arial",sans-serif';g.fillText(txt,128,118);
  g.font='bold 44px "Arial",sans-serif';g.fillText('DEPTH · M',128,218);
  return c;
}
function laneNumCanvas(n){
  const c=cnv(128,128),g=c.getContext('2d');
  g.clearRect(0,0,128,128);
  g.fillStyle='rgba(233,240,242,.92)';g.beginPath();g.arc(64,64,58,0,6.29);g.fill();
  g.strokeStyle='rgba(30,58,90,.8)';g.lineWidth=6;g.stroke();
  g.fillStyle='#1e3a5a';g.font='bold 74px "Arial",sans-serif';g.textAlign='center';g.textBaseline='middle';
  g.fillText(String(n),64,70);
  return c;
}
/* 儿童池墙绘：太阳、海浪、小黄鸭（199X 手绘感） */
function kidsMuralCanvas(){
  const c=cnv(1024,512),g=c.getContext('2d');
  const sky=g.createLinearGradient(0,0,0,512);
  sky.addColorStop(0,'#b9dfe4');sky.addColorStop(.6,'#d7edef');sky.addColorStop(1,'#a6cfd8');
  g.fillStyle=sky;g.fillRect(0,0,1024,512);
  g.fillStyle='#efd68d';g.beginPath();g.arc(150,112,62,0,6.29);g.fill();
  g.fillStyle='rgba(241,228,184,.5)';g.beginPath();g.arc(150,112,86,0,6.29);g.fill();
  g.fillStyle='rgba(255,255,255,.65)';
  for(const [x,y,r] of [[420,92,34],[458,84,44],[500,94,32],[780,150,28],[815,144,36]]){
    g.beginPath();g.arc(x,y,r,0,6.29);g.fill();
  }
  g.fillStyle='rgba(96,168,180,.5)';g.beginPath();g.moveTo(0,360);
  for(let x=0;x<=1024;x+=32)g.lineTo(x,360+Math.sin(x*0.025)*16);
  g.lineTo(1024,512);g.lineTo(0,512);g.closePath();g.fill();
  g.strokeStyle='rgba(72,140,156,.6)';g.lineWidth=8;g.lineCap='round';
  for(let k=0;k<3;k++){
    g.beginPath();
    for(let x=0;x<=1024;x+=20)g.lineTo(x,392+k*34+Math.sin(x*0.02+k)*10);
    g.stroke();
  }
  // 小黄鸭
  g.save();g.translate(690,330);g.rotate(-0.08);
  g.fillStyle='#e9c64d';g.beginPath();g.ellipse(0,48,96,60,0,0,6.29);g.fill();
  g.beginPath();g.arc(58,-6,44,0,6.29);g.fill();
  g.fillStyle='#d9773f';g.beginPath();g.moveTo(96,2);g.lineTo(136,16);g.lineTo(96,30);g.closePath();g.fill();
  g.fillStyle='#25221a';g.beginPath();g.arc(72,-16,6,0,6.29);g.fill();
  g.restore();
  g.fillStyle='rgba(255,255,255,.55)';
  for(const [x,y,r] of [[250,270,7],[282,238,10],[315,272,6],[380,300,8]]){g.beginPath();g.arc(x,y,r,0,6.29);g.fill();}
  g.fillStyle='#3d6b78';g.font='bold 46px "Microsoft YaHei",sans-serif';g.textAlign='center';g.textBaseline='middle';
  g.fillText('玩 水 要 小 心',512,455);
  return c;
}
/* 黄黑警示牌 */
function hazardCanvas(lines){
  const c=cnv(512,256),g=c.getContext('2d');
  g.fillStyle='#e6c24c';g.fillRect(0,0,512,256);
  g.fillStyle='#232323';
  for(let i=-256;i<512;i+=64){
    g.beginPath();g.moveTo(i,0);g.lineTo(i+30,0);g.lineTo(i+30+256,256);g.lineTo(i+256,256);g.closePath();g.fill();
  }
  g.fillStyle='rgba(240,224,140,.95)';g.fillRect(20,20,472,216);
  g.strokeStyle='#232323';g.lineWidth=7;g.strokeRect(20,20,472,216);
  g.fillStyle='#1b1b1b';g.textAlign='center';g.textBaseline='middle';
  g.font='bold 52px "Microsoft YaHei",sans-serif';
  const lh=64,y0=128-(lines.length-1)*lh/2;
  lines.forEach((L,i)=>g.fillText(L,256,y0+i*lh));
  return c;
}
/* 门牌 / 房间铭牌 */
function plateCanvas(cn,en,{bg='#24333a',fg='#dcebee'}={}){
  const c=cnv(512,160),g=c.getContext('2d');
  g.fillStyle=bg;g.fillRect(0,0,512,160);
  g.strokeStyle='rgba(220,235,238,.35)';g.lineWidth=4;g.strokeRect(8,8,496,144);
  g.fillStyle=fg;g.textAlign='center';g.textBaseline='middle';
  g.font='bold 54px "Microsoft YaHei",sans-serif';g.fillText(cn,256,64);
  g.font='22px Arial,sans-serif';g.fillStyle='rgba(220,235,238,.65)';g.fillText(en,256,116);
  return c;
}

/* ================= 布局常量 ================= */
const HALL={x1:-30,x2:30,z1:-15,z2:15,h:7.6};
const POOL={x1:-15,x2:15,z1:-7.5,z2:7.5,depth:2.6,waterY:-0.35};
const COR={x1:-70,x2:-30,z1:-2,z2:2,h:3.0};
const LOCK={x1:30,x2:42,z1:-15,z2:-3,h:3.1};
/* 新场景 */
const KID ={x1:1,x2:23,z1:15,z2:29,h:4.2,
  pool:{x1:7,x2:17,z1:18,z2:25,floor:-0.5,waterY:-0.10}};
const SAUNA={x1:-52,x2:-38,z1:2,z2:10,h:2.6};
const BOIL={x1:-66,x2:-52,z1:-12,z2:-2,h:3.4,
  pit:{x1:-60,x2:-56.5,z1:-9.8,z2:-6.2,floor:-0.55,waterY:-0.18}};
const DOORS={
  kids:  {z:15, x1:5,  x2:9,  h:2.7, axis:'z'},
  sauna: {z:2,  x1:-46,x2:-43,h:2.2, axis:'z'},
  boiler:{z:-2, x1:-59,x2:-56,h:2.2, axis:'z'},
};
const RINGS_TOTAL=12;
const LOOP_TRIGGER=-64, LOOP_DELTA=30;

/* ================= 材质（Phong 湿面 + 凹凸 + 高光 + 环境反射） ================= */
const MAT_OPT={
  wall:      {shin: 95,spec:0x465a60,refl:0.08,bump:0.035},
  deck:      {shin:130,spec:0x3a4d53,refl:0.16,bump:0.05 },
  poolWall:  {shin:120,spec:0x3f565c,refl:0.14,bump:0.035},
  poolFloor: {shin:150,spec:0x466069,refl:0.18,bump:0.05 },
  ceiling:   {shin: 35,spec:0x2b3538,refl:0.02,bump:0.025},
  corridor:  {shin: 90,spec:0x3d5157,refl:0.08,bump:0.035},
  coping:    {shin:110,spec:0x4a5d62,refl:0.14,bump:0.03 },
  kidsTile:  {shin:100,spec:0x4f6a70,refl:0.10,bump:0.025},
  wood:      {shin: 30,spec:0x2a211a,refl:0.02,bump:0.035},
  concrete:  {shin: 18,spec:0x222a2c,refl:0.015,bump:0.06},
  metalRust: {shin: 70,spec:0x5a6266,refl:0.05,bump:0.025},
};
let ENV=null; const MATS=[]; const MAT_CACHE=new Map();
function matFor(key,opts={}){
  const o=Object.assign({},MAT_OPT[key]||MAT_OPT.wall,opts);
  const ck=key+'|'+(o.side||0)+'|'+(o.emissive||0)+'|'+(o.shininess||0)+'|'+(o.opacity||1);
  if(MAT_CACHE.has(ck))return MAT_CACHE.get(ck);
  const ts=TEX[key];
  const m=new THREE.MeshPhongMaterial({
    map: ts?ts.map:null,
    color: ts?0xffffff:(o.color||0xaebfc4),
    shininess:o.shininess||o.shin,
    specular:new THREE.Color(o.spec),
    combine:THREE.MixOperation,
    reflectivity:o.refl
  });
  if(ts&&ts.bump){ m.bumpMap=ts.bump; m.bumpScale=o.bump; }
  if(ts&&ts.spec) m.specularMap=ts.spec;
  if(o.side!==undefined)m.side=o.side;
  if(o.emissive){m.emissive=new THREE.Color(o.emissive);m.emissiveIntensity=o.emissiveIntensity??1;}
  if(o.opacity!==undefined){m.transparent=true;m.opacity=o.opacity;}
  MATS.push(m);MAT_CACHE.set(ck,m);return m;
}
const matStrip=new THREE.MeshBasicMaterial({color:0xe9f6f8});
const matDark=new THREE.MeshPhongMaterial({color:0x18262b,shininess:30});
const matMetal=new THREE.MeshPhongMaterial({color:0x9fb4ba,shininess:160,specular:0x8aa2a8});
const matGlass=new THREE.MeshPhongMaterial({color:0x36494f,transparent:true,opacity:0.5,shininess:200,specular:0x99b4bb});
const matWood=new THREE.MeshPhongMaterial({color:0xa8917a,shininess:20});

/* 平面工具：UV 按世界尺寸烘焙，贴图可全场景共用（世界平铺，不拉伸） */
function plane(w,h,mat,x,y,z,ry=0,rx=0){
  const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),mat);
  m.position.set(x,y,z);m.rotation.x=rx;m.rotation.y=ry;scene.add(m);
  return m;
}
function tiledPlane(w,h,key,x,y,z,ry=0,rx=0,opts={}){
  const ts=TEX[key], mat=matFor(key,opts);
  const g=new THREE.PlaneGeometry(w,h);
  if(ts&&ts.scale&&!ts.unique){
    const uv=g.attributes.uv,sx=w/ts.scale,sy=h/ts.scale;
    for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*sx,uv.getY(i)*sy);
  }
  const m=new THREE.Mesh(g,mat);
  m.position.set(x,y,z);m.rotation.x=rx;m.rotation.y=ry;
  m.receiveShadow=true;scene.add(m);return m;
}
/* BoxGeometry 的 UV 按每个面真实尺寸缩放，避免瓷砖被拉长 */
function scaleBoxUV(g,w,h,d,s){
  const uv=g.attributes.uv, dims=[[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]];
  for(let f=0;f<6;f++)for(let i=0;i<4;i++){
    const k=f*4+i;
    uv.setXY(k,uv.getX(k)*dims[f][0]/s,uv.getY(k)*dims[f][1]/s);
  }
  uv.needsUpdate=true;
  return g;
}
function box(w,h,d,mat,x,y,z,cast=false){
  const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
  m.position.set(x,y,z);m.castShadow=cast;m.receiveShadow=true;scene.add(m);return m;
}
function boxTiled(w,h,d,key,x,y,z,cast=false,opts={}){
  const ts=TEX[key];
  const g=new THREE.BoxGeometry(w,h,d);
  if(ts&&ts.scale&&!ts.unique)scaleBoxUV(g,w,h,d,ts.scale);
  const m=new THREE.Mesh(g,matFor(key,opts));
  m.position.set(x,y,z);m.castShadow=cast;m.receiveShadow=true;scene.add(m);return m;
}
/* 两点之间的圆管（管道/扶手/栏杆） */
function pipeBetween(a,b,r,mat,seg=10){
  const d=new THREE.Vector3().subVectors(b,a), len=d.length();
  const g=new THREE.CylinderGeometry(r,r,len,seg,1,true);
  const m=new THREE.Mesh(g,mat);
  m.position.copy(a).addScaledVector(d,0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.clone().normalize());
  m.castShadow=false;m.receiveShadow=true;scene.add(m);return m;
}

/* ================= 碰撞体 ================= */
const colliders=[];
const steppers=[];
function addCol(x1,x2,z1,z2,minY=-3,maxY=9,step=false){
  const c={x1,x2,z1,z2,minY,maxY};colliders.push(c);
  if(step)steppers.push(c);return c;
}
function layoutFloor(x,z){
  if(x>POOL.x1&&x<POOL.x2&&z>POOL.z1&&z<POOL.z2)return -POOL.depth;
  if(x>KID.pool.x1&&x<KID.pool.x2&&z>KID.pool.z1&&z<KID.pool.z2)return KID.pool.floor;
  if(x>BOIL.pit.x1&&x<BOIL.pit.x2&&z>BOIL.pit.z1&&z<BOIL.pit.z2)return BOIL.pit.floor;
  return 0;
}
function zoneAt(x,z){
  if(x>KID.x1&&x<KID.x2&&z>KID.z1&&z<KID.z2)return '儿童池 · 戏水区';
  if(x>SAUNA.x1&&x<SAUNA.x2&&z>SAUNA.z1&&z<SAUNA.z2)return '桑拿房 · SAUNA';
  if(x>BOIL.x1&&x<BOIL.x2&&z>BOIL.z1&&z<BOIL.z2)return '锅炉房 · PUMP ROOM';
  if(x<COR.x2)return '西侧走廊 · CORRIDOR';
  if(x>LOCK.x1)return '更衣室 · LOCKER ROOM';
  return '泳池大厅 · MAIN HALL';
}
function groundAt(x,z,feet){
  let g=layoutFloor(x,z);
  for(const s of steppers){
    if(x>s.x1-0.12&&x<s.x2+0.12&&z>s.z1-0.12&&z<s.z2+0.12&&feet>s.maxY-0.68&&s.maxY>g)g=s.maxY;
  }
  return g;
}
const R=0.33;
function canStand(nx,nz,feet){
  const g=groundAt(nx,nz,feet);
  if(g-feet>0.55)return false;
  for(const c of colliders){
    if(feet+1.7<=c.minY||feet>=c.maxY)continue;
    if(c.maxY-feet<=0.55)continue;
    const cx=Math.max(c.x1,Math.min(nx,c.x2)),cz=Math.max(c.z1,Math.min(nz,c.z2));
    const dx=nx-cx,dz=nz-cz;
    if(dx*dx+dz*dz<R*R)return false;
  }
  return true;
}

/* ================= 场景搭建 ================= */
/* --- 主馆墙 --- */
tiledPlane(60,7.6,'wall',0,3.8, -15.01, 0);
/* 南墙：在 x 5..9 开出儿童池门洞，上方保留过梁 */
tiledPlane(35,7.6,'wall',-12.5,3.8, 15.01, Math.PI);
tiledPlane(21,7.6,'wall', 19.5,3.8, 15.01, Math.PI);
tiledPlane(4,4.9,'wall', 7,5.15, 15.01, Math.PI);
tiledPlane(5,7.6,'wall', 30.01,3.8,-12.5, -Math.PI/2);
tiledPlane(21.4,7.6,'wall', 30.01,3.8,4.3, -Math.PI/2);
tiledPlane(3.6,5.0,'wall', 30.01,5.1,-8.2, -Math.PI/2,{side:THREE.DoubleSide});
tiledPlane(13,7.6,'wall', -30.01,3.8,-8.5, Math.PI/2);
tiledPlane(13,7.6,'wall', -30.01,3.8, 8.5, Math.PI/2);
tiledPlane(4,4.8,'wall', -30.01,5.2,0, Math.PI/2,{side:THREE.DoubleSide});
addCol(-30.3,30.3,-15.4,-15);
addCol(-30.3,5,15,15.4); addCol(9,30.3,15,15.4); addCol(5,9,15,15.4,2.7,9);
addCol(30,30.4,-15,-10); addCol(30,30.4,-6.4,15);
addCol(-30.4,-30,-15,-2); addCol(-30.4,-30,2,15);

/* --- 地面 --- */
tiledPlane(60,7.5,'deck',0,-0.001,-11.25,0,-Math.PI/2);
tiledPlane(60,7.5,'deck',0,-0.001, 11.25,0,-Math.PI/2);
tiledPlane(15,15,'deck',-22.5,-0.001,0,0,-Math.PI/2);
tiledPlane(15,15,'deck', 22.5,-0.001,0,0,-Math.PI/2);

/* --- 泳池内部 --- */
/* 池底用一张覆盖 30x15m 的独幅马赛克贴图（含泳道线），UV 不重复 */
plane(30,15,matFor('poolFloor'),0,-2.6,0,0,-Math.PI/2).receiveShadow=true;
tiledPlane(30,2.6,'poolWall',0,-1.3,-7.49,0,0);
tiledPlane(30,2.6,'poolWall',0,-1.3, 7.49,Math.PI,0);
tiledPlane(15,2.6,'poolWall',-14.99,-1.3,0,Math.PI/2,0);
tiledPlane(15,2.6,'poolWall', 14.99,-1.3,0,-Math.PI/2,0);

/* 池沿压边（浅色石条） */
boxTiled(30.6,0.1,0.5,'coping',0,0.03,-7.75); boxTiled(30.6,0.1,0.5,'coping',0,0.03,7.75);
boxTiled(0.5,0.1,15.6,'coping',-15.25,0.03,0); boxTiled(0.5,0.1,15.6,'coping',15.25,0.03,0);
/* 水线带（池壁深蓝横条） */
{
  const matBand=new THREE.MeshPhongMaterial({color:0x1e3e63,shininess:110,specular:0x557799});
  box(30,0.14,0.02,matBand,0,-0.12,-7.48); box(30,0.14,0.02,matBand,0,-0.12,7.48);
  box(0.02,0.14,15,matBand,-14.98,-0.12,0); box(0.02,0.14,15,matBand,14.98,-0.12,0);
}
/* 池底深度标识 + 泳道号 */
{
  const d1=plane(1.6,1.6,new THREE.MeshBasicMaterial({map:mkTex(depthCanvas('2.6')),transparent:true}),-11.5,-2.594,0,0,-Math.PI/2);
  const d2=plane(1.6,1.6,new THREE.MeshBasicMaterial({map:mkTex(depthCanvas('2.6')),transparent:true}),11.5,-2.594,0,Math.PI,-Math.PI/2);
  for(let i=1;i<=4;i++){
    const p=plane(0.55,0.55,new THREE.MeshBasicMaterial({map:mkTex(laneNumCanvas(i)),transparent:true}),
      -10.5+i*4.2,-1.05,-7.47,0,0);
  }
}

/* --- 天花板 + 灯带 + 横梁 + 管道 --- */
tiledPlane(60,30,'ceiling',0,7.6,0,0,Math.PI/2);
{
  const matBeam=new THREE.MeshPhongMaterial({color:0x9aabae,shininess:40});
  for(const z of [-3.5,3.5]) box(60,0.28,0.5,matBeam,0,7.42,z);
  const pipeMat=new THREE.MeshPhongMaterial({color:0x8ba0a6,shininess:90,specular:0x779199});
  for(const [z,r] of [[-13.6,0.1],[-13.1,0.06],[13.4,0.09]]){
    const p=new THREE.Mesh(new THREE.CylinderGeometry(r,r,59,10),pipeMat);
    p.rotation.z=Math.PI/2;p.position.set(0,7.25,z);scene.add(p);
  }
}
const hallStrips=[];
const lampMat=new THREE.MeshPhongMaterial({color:0xb7c4c7,shininess:60});
for(const z of [-7,0,7]) for(const x of [-22,-11,0,11,22]){
  box(4.3,0.1,0.5,lampMat,x,7.47,z);                       // 灯槽外壳
  const s=new THREE.Mesh(new THREE.BoxGeometry(4,0.12,0.32),matStrip.clone());
  s.position.set(x,7.42,z);scene.add(s);hallStrips.push(s);
}

/* --- 主馆灯 --- */
scene.add(new THREE.HemisphereLight(0xd6e5e9,0x7e9299,0.5));
const hallLights=[];
let shadowLight=null;
for(const [x,z] of [[-18,8],[18,8],[-18,-8],[18,-8],[0,0],[0,12],[0,-12]]){
  const L=new THREE.PointLight(0xd9eef3,34,32,2);L.position.set(x,6.7,z);scene.add(L);
  hallLights.push({L,base:34});
}
if(!isTouch){
  const S=new THREE.PointLight(0xd9eef3,30,34,2);S.position.set(0,6.9,0);
  S.castShadow=true;S.shadow.mapSize.set(1024,1024);
  S.shadow.camera.near=0.5;S.shadow.camera.far=32;S.shadow.bias=-0.005;
  scene.add(S);hallLights.push({L:S,base:30});shadowLight=S;
}

/* --- 柱子 --- */
for(const [x,z] of [[-18,-10.5],[-6,-10.5],[6,-10.5],[18,-10.5],[-18,10.5],[-6,10.5],[6,10.5],[18,10.5]]){
  tiledPlane(0.8,7.6,'wall',x,3.8,z-0.41,0);
  tiledPlane(0.8,7.6,'wall',x,3.8,z+0.41,Math.PI);
  tiledPlane(0.8,7.6,'wall',x-0.41,3.8,z,Math.PI/2);
  tiledPlane(0.8,7.6,'wall',x+0.41,3.8,z,-Math.PI/2);
  addCol(x-0.4,x+0.4,z-0.4,z+0.4);
}

/* 泳池四壁碰撞：只到水面下 -0.6m，站在最上一级台阶时可以直接跨上岸 */
addCol(-15.25,-14.9,-7.7,7.7,-2.6,-0.6);
addCol(14.9,15.25,-7.7,7.7,-2.6,-0.6);
addCol(-14.9,14.9,-7.7,-7.4,-2.6,-0.6);
addCol(-14.9,14.9,7.4,7.7,-2.6,-0.6);

/* --- 泳池台阶（东端浅水台阶，可直接走出水面） --- */
{
  const steps=[[14,15,-0.45],[13,14,-0.9],[12,13,-1.35],[11.5,12,-1.8]];
  for(const [x1,x2,top] of steps){
    boxTiled(x2-x1,top+2.6,3,'poolWall',(x1+x2)/2,(top-2.6)/2,6);
    addCol(x1,x2,4.5,7.5,-2.6,top,true);
    // 防滑铜条
    box(x2-x1,0.03,3.02,matMetal,(x1+x2)/2,top+0.016,6);
  }
  // 台阶两侧扶手
  for(const z of [4.52,7.48]){
    pipeBetween(new THREE.Vector3(10.9,0.95,z),new THREE.Vector3(15.25,1.55,z),0.035,matMetal);
    for(const [px,py] of [[10.9,0.95],[13,1.25],[15.2,1.55]]){
      pipeBetween(new THREE.Vector3(px,py-0.55,z),new THREE.Vector3(px,py,z),0.03,matMetal);
    }
  }
}

/* --- 出发台 & 跳台 --- */
for(const z of [-4.5,-1.5,1.5,4.5]){
  const m=box(0.7,0.45,0.7,new THREE.MeshPhongMaterial({color:0xb8cdd2,shininess:80}),15.7,0.225,z,true);
  addCol(15.35,16.05,z-0.35,z+0.35,0,0.45,true);
}
{
  const matBoard=new THREE.MeshPhongMaterial({color:0x8fa8ae,shininess:70});
  box(0.8,0.4,1.4,matBoard,-16.6,0.2,0,true);
  box(0.6,0.8,1.4,matBoard,-15.9,0.4,0,true);
  box(2.8,0.14,1.1,matBoard,-14.2,0.73,0,true);
  for(const zz of [-0.45,0.45]){
    const cy=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,3.3,8),matMetal);
    cy.position.set(-13.5,-0.95,zz);scene.add(cy);
  }
  addCol(-17,-16.2,-0.7,0.7,0,0.4,true);
  addCol(-16.2,-15.6,-0.7,0.7,0,0.8,true);
  addCol(-15.6,-12.8,-0.55,0.55,0.6,0.8,true);
}

/* --- 泳池扶梯（四条，两侧都可上岸） --- */
const ladders=[[-6,-7.5,-1],[6,-7.5,-1],[-6,7.5,1],[6,7.5,1]];
for(const [x,z,out] of ladders){
  const g=new THREE.Group();
  const zi=z-out*0.2;                 // 靠水一侧
  for(const dx of [-0.28,0.28]){
    const t=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.045,1.9,10),matMetal);
    t.position.set(dx,-0.2,zi);g.add(t);
    const top=new THREE.Mesh(new THREE.TorusGeometry(0.2,0.045,8,14,Math.PI*0.55),matMetal);
    top.rotation.y=Math.PI/2;top.rotation.z=out>0?-Math.PI*0.28:Math.PI*0.72;
    top.position.set(dx,0.72,zi+out*0.18);g.add(top);
    const foot=new THREE.Mesh(new THREE.BoxGeometry(0.12,0.05,0.5),matMetal);
    foot.position.set(dx,0.03,z-out*0.3);g.add(foot);
  }
  for(let i=0;i<4;i++){
    const r=new THREE.Mesh(new THREE.CylinderGeometry(0.032,0.032,0.56,8),matMetal);
    r.rotation.z=Math.PI/2;r.position.set(0,-0.95+i*0.42,zi);g.add(r);
  }
  g.position.set(x,0,0);scene.add(g);
}

/* --- 救生员椅 --- */
{
  const g=new THREE.Group();const m=new THREE.MeshPhongMaterial({color:0xb9cfd4,shininess:60});
  const base=new THREE.Mesh(new THREE.BoxGeometry(1.2,2.2,1.2),m);base.position.y=1.1;base.castShadow=true;g.add(base);
  const seat=new THREE.Mesh(new THREE.BoxGeometry(1.3,0.12,1.3),m);seat.position.y=2.3;g.add(seat);
  const back=new THREE.Mesh(new THREE.BoxGeometry(1.3,0.9,0.12),m);back.position.set(0,2.8,-0.6);g.add(back);
  g.position.set(25,0,-12.5);scene.add(g);
  addCol(24.4,25.6,-13.1,-11.9);
}

/* --- 泳道绳 --- */
for(const z of [-4.5,-1.5,1.5,4.5]){
  const rope=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.07,29.6,8),
    new THREE.MeshPhongMaterial({color:0xc46a5a,shininess:60}));
  rope.rotation.z=Math.PI/2;rope.position.set(0,POOL.waterY+0.08,z);scene.add(rope);
  // 绳上浮球
  for(let i=0;i<10;i++){
    const b=new THREE.Mesh(new THREE.SphereGeometry(0.09,8,6),
      new THREE.MeshPhongMaterial({color:i%2?0xe8ecec:0xc46a5a,shininess:50}));
    b.position.set(-13.5+i*3,POOL.waterY+0.1,z);scene.add(b);
  }
}

/* --- 墙面救生圈 / 垃圾桶 / 入口地垫 --- */
{
  const lr=new THREE.Mesh(new THREE.TorusGeometry(0.42,0.11,10,24),
    new THREE.MeshPhongMaterial({color:0xd4574a,shininess:40}));
  lr.position.set(-10,2.4,-14.93);scene.add(lr);
  const lr2=new THREE.Mesh(new THREE.TorusGeometry(0.3,0.05,8,20),
    new THREE.MeshPhongMaterial({color:0xe8ecec}));
  lr2.position.copy(lr.position);lr2.position.z-=0.01;scene.add(lr2);
  const bin=new THREE.Mesh(new THREE.CylinderGeometry(0.28,0.24,0.75,10),
    new THREE.MeshPhongMaterial({color:0x3e5a52,shininess:70}));
  bin.position.set(27,0.38,12.5);bin.castShadow=true;scene.add(bin);
  addCol(26.6,27.4,12.1,12.9,0,0.8,true);
  box(3.4,0.02,2,matDark,27.3,0.012,8.6);
}
/* --- 长椅（泳池边） --- */
for(const [x,z,ry] of [[-24,10,0],[-24,-10,0]]){
  const g=new THREE.Group();
  const seat=box(4,0.1,0.55,matWood,x,0.45,z,true);
  for(const dx of [-1.7,1.7]) box(0.12,0.44,0.5,matMetal,x+dx,0.22,z);
  addCol(x-2,x+2,z-0.3,z+0.3,0,0.5,true);
}
/* --- 看台（东侧，可走上最高一排俯瞰泳池） --- */
{
  const matSteel=new THREE.MeshPhongMaterial({color:0x72858b,shininess:50});
  for(let i=0;i<4;i++){
    const x1=26.4+i*0.9, x2=x1+0.9, top=0.42+i*0.42;
    boxTiled(0.9,top,9.2,'concrete',(x1+x2)/2,top/2,0);
    box(0.92,0.08,9.2,matWood,(x1+x2)/2,top+0.04,0);
    addCol(x1,x2,-4.6,4.6,0,top,true);
    for(const z of [-4.2,0,4.2]) box(0.08,top,0.15,matSteel,x1+0.14,top/2,z);
  }
  for(const z of [-4.72,4.72]){
    pipeBetween(new THREE.Vector3(26.3,1.05,z),new THREE.Vector3(29.9,2.62,z),0.03,matMetal);
    for(const [px,py] of [[26.4,0.95],[28,1.72],[29.8,2.55]])
      pipeBetween(new THREE.Vector3(px,py-0.85,z),new THREE.Vector3(px,py,z),0.025,matMetal);
  }
  box(0.5,0.06,0.9,new THREE.MeshPhongMaterial({color:0xd9e3e4}),27.7,0.9,2.6);
  box(0.5,0.06,0.9,new THREE.MeshPhongMaterial({color:0xb7c6c9}),28.6,1.32,-1.8);
  const bottle=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.06,0.24,8),
    new THREE.MeshPhongMaterial({color:0x9fc7c9,shininess:120,transparent:true,opacity:.75}));
  bottle.position.set(29.4,1.8,-2.9);scene.add(bottle);
}

/* --- 标识牌 --- */
function signMesh(canvas,w,h,x,y,z,ry){
  const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),
    new THREE.MeshPhongMaterial({map:mkTex(canvas),shininess:60}));
  m.position.set(x,y,z);m.rotation.y=ry;scene.add(m);return m;
}
signMesh(textCanvas(['更衣室','LOCKER ROOM'],{w:512,h:256,size:56}),1.9,0.95,29.97,3.5,-8.2,-Math.PI/2);
signMesh(textCanvas(['市立游泳馆 · 泳池规定','一、请先冲淋后入水','二、不得跳水、潜水','三、池边禁止奔跑','四、酒后请勿入水','五、儿童须由成人陪同'],{w:512,h:640,size:44,bg:'#e5ebed'}),1.5,1.9,29.97,3.2,-13,-Math.PI/2);
signMesh(clockCanvas(),1.15,1.15,29.97,4.6,1.5,-Math.PI/2);
signMesh(textCanvas(['深水区 2.6m','DEEP WATER'],{w:512,h:256,size:58,fg:'#8b3a2f',bg:'#e9edef'}),1.8,0.9,-29.97,4.2,-9,Math.PI/2);
signMesh(textCanvas(['泳池 →'],{w:512,h:160,size:72,bg:'#dfe6e8'}),1.4,0.45,-35,1.9,1.94,Math.PI);

/* --- 入口玻璃门 --- */
{
  const g=new THREE.Group();
  for(const dx of [-0.95,0.95]){
    const d=new THREE.Mesh(new THREE.BoxGeometry(1.8,2.5,0.08),matGlass);
    d.position.set(dx,1.25,0);g.add(d);
    const bar=new THREE.Mesh(new THREE.CylinderGeometry(0.03,0.03,2.4,8),matMetal);
    bar.position.set(dx,1.25,0.06);g.add(bar);
  }
  g.position.set(29.9,0,9.9);g.rotation.y=-Math.PI/2;scene.add(g);
  signMesh(textCanvas(['入口 ENTRANCE'],{w:512,h:140,size:60,bg:'#dde5e7'}),1.6,0.44,29.97,3.4,9.9,-Math.PI/2);
}

/* --- 更衣室 --- */
tiledPlane(12,3.1,'corridor',36,1.55,-3.01,Math.PI,0);
tiledPlane(12,3.1,'corridor',36,1.55,-14.99,0,0);
tiledPlane(12,3.1,'corridor',42.01,1.55,-6,-Math.PI/2,0);
tiledPlane(3,3.1,'corridor',42.01,1.55,-13.5,-Math.PI/2,0);
tiledPlane(3,0.7,'corridor',42.01,2.75,-10.5,-Math.PI/2,0,{side:THREE.DoubleSide});
tiledPlane(12,12,'deck',36,-0.001,-9,0,-Math.PI/2);
tiledPlane(12,12,'ceiling',36,3.1,-9,0,Math.PI/2);
addCol(30,42.4,-3.4,-3); addCol(30,42.4,-15.4,-15);
addCol(42,42.4,-15,-12); addCol(42,42.4,-9,-3); addCol(42,42.5,-12,-9);
plane(3,2.4,new THREE.MeshBasicMaterial({color:0x05090b}),43.6,1.2,-10.5,-Math.PI/2);
/* 镜子 */
plane(3,1.1,new THREE.MeshPhongMaterial({color:0xb9ccd0,shininess:250,specular:0xaac4cc}),39.5,1.7,-14.9,0);
/* 淋浴喷头 */
for(const z of [-11,-12,-13]){
  const pipe=new THREE.Mesh(new THREE.CylinderGeometry(0.03,0.03,0.5,6),matMetal);
  pipe.position.set(41.8,2.5,z);scene.add(pipe);
  const head=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.1,0.08,8),matMetal);
  head.position.set(41.6,2.28,z);head.rotation.z=Math.PI/2.4;scene.add(head);
}
/* 锁柜 */
{
  const im=new THREE.InstancedMesh(new THREE.BoxGeometry(0.95,2.0,0.5),
    new THREE.MeshPhongMaterial({color:0xffffff,shininess:80,specular:0x667777}),14);
  const M=new THREE.Matrix4(),C=new THREE.Color();
  for(let i=0;i<9;i++){M.makeTranslation(31.2+i*1.1,1,-14.7);im.setMatrixAt(i,M);
    im.setColorAt(i,C.setHSL(0.53,0.16,0.5+((i%3)*0.04)));}
  for(let i=0;i<5;i++){const m=new THREE.Matrix4().makeRotationY(Math.PI/2);
    m.setPosition(41.7,1,-10.6-i*0.85);im.setMatrixAt(9+i,m);
    im.setColorAt(9+i,C.setHSL(0.53,0.16,0.46+((i%3)*0.04)));}
  im.castShadow=true;scene.add(im);
  addCol(30.7,41.2,-15,-14.4); addCol(41.4,42,-13.9,-9.7);
}
/* 长凳 */
{
  box(3,0.1,0.5,matWood,36,0.42,-7,true);
  for(const dx of [-1.2,1.2]) box(0.12,0.4,0.4,matMetal,36+dx,0.2,-7);
  addCol(34.5,37.5,-7.25,-6.75,0,0.47,true);
  box(3,0.1,0.5,matWood,36,0.42,-4.5,true);
  for(const dx of [-1.2,1.2]) box(0.12,0.4,0.4,matMetal,36+dx,0.2,-4.5);
  addCol(34.5,37.5,-4.75,-4.25,0,0.47,true);
}
signMesh(textCanvas(['更衣室 · 请保持地面干燥'],{w:512,h:128,size:52,bg:'#e3eaec'}),2,0.5,35.99,2.5,-3.06,Math.PI);
const lockLight=new THREE.PointLight(0xd6e8ee,20,16,2);lockLight.position.set(36,2.7,-9);scene.add(lockLight);
const lockStrip=new THREE.Mesh(new THREE.BoxGeometry(2.4,0.1,0.3),matStrip.clone());
lockStrip.position.set(36,3.02,-9);scene.add(lockStrip);

/* --- 走廊（两侧分别通往桑拿房 / 锅炉房） --- */
/* 北墙 z=2：在 x -46..-43 开出桑拿房门洞 */
tiledPlane(24,3,'corridor',-58,1.5,2.01,Math.PI,0);
tiledPlane(13,3,'corridor',-36.5,1.5,2.01,Math.PI,0);
tiledPlane(3,0.8,'corridor',-44.5,2.6,2.01,Math.PI,0);
/* 南墙 z=-2：在 x -59..-56 开出锅炉房门洞 */
tiledPlane(11,3,'corridor',-64.5,1.5,-2.01,0,0);
tiledPlane(26,3,'corridor',-43,1.5,-2.01,0,0);
tiledPlane(3,0.8,'corridor',-57.5,2.6,-2.01,0,0);
tiledPlane(40,4,'deck',-50,-0.001,0,0,-Math.PI/2);
tiledPlane(40,4,'ceiling',-50,3.0,0,0,Math.PI/2);
/* 地面引导线 */
plane(40,0.12,new THREE.MeshBasicMaterial({color:0x3e6e56}),-50,0.004,-1.3,0,-Math.PI/2);
/* 尽头墙 + 出口门 */
tiledPlane(4,3,'corridor',-70.01,1.5,-1.5,Math.PI/2,0);
tiledPlane(4,3,'corridor',-70.01,1.5,1.5,Math.PI/2,0);
tiledPlane(2,0.5,'corridor',-70.01,2.75,0,Math.PI/2,0);
addCol(-70.4,-70,-2,-1); addCol(-70.4,-70,1,2);
const doorCol=addCol(-70.5,-69.4,-1,1);
/* 走廊侧墙（为新门留洞） */
addCol(-70,-46,2,2.4); addCol(-43,-30,2,2.4); addCol(-46,-43,2,2.4,2.2,9);
addCol(-70,-59,-2.4,-2); addCol(-56,-30,-2.4,-2); addCol(-59,-56,-2.4,-2,2.2,9);
const corLights=[],corStrips=[];
for(const x of [-35,-45,-55,-65]){
  const L=new THREE.PointLight(0xd2e6ea,13,15,2);L.position.set(x,2.6,0);scene.add(L);
  corLights.push({L,base:13});
  box(0.5,0.08,2.5,lampMat,x,2.93,0);
  const s=new THREE.Mesh(new THREE.BoxGeometry(0.3,0.1,2.2),matStrip.clone());
  s.position.set(x,2.88,0);scene.add(s);corStrips.push(s);
}
/* 走廊侧门（带门框与把手） */
for(const x of [-40,-50,-60])for(const z of [-1.99,1.99]){
  const fm=new THREE.MeshPhongMaterial({color:0x51666e,shininess:50});
  box(1.3,0.12,0.16,fm,x,2.26,z);
  box(0.12,2.3,0.16,fm,x-0.65,1.1,z);
  box(0.12,2.3,0.16,fm,x+0.65,1.1,z);
  const d=new THREE.Mesh(new THREE.BoxGeometry(1.1,2.2,0.1),
    new THREE.MeshPhongMaterial({color:0x6f8a92,shininess:55}));
  d.position.set(x,1.1,z);scene.add(d);
  const h=new THREE.Mesh(new THREE.SphereGeometry(0.045,8,6),matMetal);
  h.position.set(x+0.38,1.05,z+(z>0?-0.08:0.08));scene.add(h);
}
/* 踢脚线（门洞处断开） */
{
  const matSk=new THREE.MeshPhongMaterial({color:0x5d7076,shininess:60});
  box(60,0.2,0.06,matSk,0,0.1,-14.97);
  box(35,0.2,0.06,matSk,-12.5,0.1,14.97); box(21,0.2,0.06,matSk,19.5,0.1,14.97);
  box(0.06,0.2,5,matSk,29.97,0.1,-12.5); box(0.06,0.2,21.4,matSk,29.97,0.1,4.3);
  box(0.06,0.2,13,matSk,-29.97,0.1,-8.5); box(0.06,0.2,13,matSk,-29.97,0.1,8.5);
  box(12,0.2,0.05,matSk,36,0.1,-3.05); box(12,0.2,0.05,matSk,36,0.1,-14.95);
  box(24,0.16,0.05,matSk,-58,0.08,1.99); box(13,0.16,0.05,matSk,-36.5,0.08,1.99);
  box(11,0.16,0.05,matSk,-64.5,0.08,-1.99); box(26,0.16,0.05,matSk,-43,0.08,-1.99);
}
/* 出口门 + 发光牌 */
const exitDoor=new THREE.Mesh(new THREE.BoxGeometry(0.12,2.4,1.8),
  new THREE.MeshPhongMaterial({color:0x51666e,shininess:60}));
exitDoor.position.set(-69.9,1.2,0);scene.add(exitDoor);
const exitSignMat=new THREE.MeshBasicMaterial({map:mkTex(exitSignCanvas(false))});
const exitSign=new THREE.Mesh(new THREE.PlaneGeometry(1.5,0.47),exitSignMat);
exitSign.position.set(-69.94,2.65,0);exitSign.rotation.y=Math.PI/2;scene.add(exitSign);
const exitGlow=new THREE.PointLight(0xff5347,0,7,2);exitGlow.position.set(-69.5,2.4,0);scene.add(exitGlow);
plane(2,2.5,new THREE.MeshBasicMaterial({color:0xf2f7f7}),-70.35,1.25,0,Math.PI/2);

/* ================= 扩展场景：儿童池 / 桑拿房 / 锅炉房 ================= */
const roomLights=[];
const extraInteracts=[];
const steamDefs=[];
const roomGlowDefs=[];
function addRoomLight(x,y,z,color,inten,dist=18){
  const L=new THREE.PointLight(color,inten,dist,2);
  L.position.set(x,y,z);scene.add(L);roomLights.push({L,base:inten});return L;
}
function doorFrame(x1,x2,h,z,mat){
  const fm=mat||new THREE.MeshPhongMaterial({color:0x4d636b,shininess:70});
  box(0.1,h,0.2,fm,x1-0.05,h/2,z);
  box(0.1,h,0.2,fm,x2+0.05,h/2,z);
  box(x2-x1+0.3,0.1,0.2,fm,(x1+x2)/2,h+0.05,z);
  box(x2-x1,0.04,0.34,matMetal,(x1+x2)/2,0.02,z);
}
/* 用一条曲线生成 U 形滑道曲面 */
function ribbonSlide(pts,width,mat){
  const curve=new THREE.CatmullRomCurve3(pts), segs=56, half=width/2;
  const pos=[],uv=[],idx=[];
  const prof=[[-1,0.34],[-1,0],[1,0],[1,0.34]];
  for(let i=0;i<=segs;i++){
    const t=i/segs,p=curve.getPointAt(t),tan=curve.getTangentAt(t);
    const side=new THREE.Vector3().crossVectors(tan,new THREE.Vector3(0,1,0)).normalize().multiplyScalar(half);
    for(const [sx,dy] of prof)pos.push(p.x+side.x*sx,p.y+dy,p.z+side.z*sx);
    const v=t*8;uv.push(0,v,0.2,v,0.8,v,1,v);
  }
  for(let i=0;i<segs;i++){
    const a=i*4,b=(i+1)*4;
    for(let k=0;k<3;k++)idx.push(a+k,b+k,a+k+1, a+k+1,b+k,b+k+1);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx);g.computeVertexNormals();
  const m=new THREE.Mesh(g,mat);m.castShadow=false;m.receiveShadow=true;scene.add(m);return m;
}

/* ---------- 儿童池 · 戏水区 ---------- */
{
  tiledPlane(22,14,'deck',12,-0.001,22,0,-Math.PI/2);
  tiledPlane(22,14,'ceiling',12,4.2,22,0,Math.PI/2);
  /* 与主馆共用的墙（儿童池一侧贴彩色瓷砖） */
  tiledPlane(4,4.2,'kidsTile',3,2.1,15.02,0,0);
  tiledPlane(14,4.2,'kidsTile',16,2.1,15.02,0,0);
  tiledPlane(4,1.5,'kidsTile',7,3.45,15.02,0,0);
  tiledPlane(14,4.2,'kidsTile',1.01,2.1,22,Math.PI/2,0);
  tiledPlane(14,4.2,'kidsTile',22.99,2.1,22,-Math.PI/2,0);
  tiledPlane(22,4.2,'kidsTile',12,2.1,28.99,Math.PI,0);
  addCol(0.6,1,15,29.4);addCol(23,23.4,15,29.4);addCol(0.6,23.4,29,29.4);
  /* 浅水池 */
  tiledPlane(10,7,'kidsTile',12,-0.5,21.5,0,-Math.PI/2);
  tiledPlane(10,0.5,'kidsTile',12,-0.25,18.01,0,0);
  tiledPlane(10,0.5,'kidsTile',12,-0.25,24.99,Math.PI,0);
  tiledPlane(7,0.5,'kidsTile',7.01,-0.25,21.5,Math.PI/2,0);
  tiledPlane(7,0.5,'kidsTile',16.99,-0.25,21.5,-Math.PI/2,0);
  boxTiled(11.2,0.1,0.5,'coping',12,0.03,17.75);
  boxTiled(11.2,0.1,0.5,'coping',12,0.03,25.25);
  boxTiled(0.5,0.1,8.2,'coping',6.75,0.03,21.5);
  boxTiled(0.5,0.1,8.2,'coping',17.25,0.03,21.5);
  /* 滑梯平台与台阶 */
  for(let i=0;i<5;i++){
    const top=0.44*(i+1), x1=17.3+i*0.44, x2=x1+0.44;
    boxTiled(0.44,top,2.4,'concrete',(x1+x2)/2,top/2,20.8);
    box(0.46,0.06,2.4,matMetal,(x1+x2)/2,top+0.03,20.8);
    addCol(x1,x2,19.6,22,0,top,true);
    box(0.06,1.0,0.06,matMetal,x1+0.05,top+0.5,19.65);
    box(0.06,1.0,0.06,matMetal,x1+0.05,top+0.5,21.95);
  }
  boxTiled(3,2.2,2.4,'concrete',21,1.1,20.8);
  box(3.04,0.08,2.44,matMetal,21,2.24,20.8);
  addCol(19.5,22.5,19.6,22,0,2.2,true);
  for(const z of [19.68,21.92])pipeBetween(new THREE.Vector3(19.6,2.9,z),new THREE.Vector3(22.5,2.9,z),0.03,matMetal);
  /* 滑道 */
  const slideMat=new THREE.MeshPhongMaterial({color:0xdfb84e,shininess:110,specular:0x9c8440,side:THREE.DoubleSide});
  ribbonSlide([
    new THREE.Vector3(19.6,2.16,20.8),
    new THREE.Vector3(18.6,2.02,21.1),
    new THREE.Vector3(17.4,1.62,21.6),
    new THREE.Vector3(16.1,1.05,22.1),
    new THREE.Vector3(14.9,0.5,22.4),
    new THREE.Vector3(13.8,0.06,22.2)
  ],0.92,slideMat);
  for(const [px,pz,h] of [[18.4,21.1,1.9],[16.6,21.9,1.4],[15.2,22.3,0.75]])
    pipeBetween(new THREE.Vector3(px,0,pz),new THREE.Vector3(px,h,pz),0.04,matMetal);
  /* 小黄鸭浮圈 */
  const duck=new THREE.Group();
  const matDuck=new THREE.MeshPhongMaterial({color:0xe6c04a,shininess:80});
  const body=new THREE.Mesh(new THREE.SphereGeometry(0.45,14,10),matDuck);body.scale.y=0.72;duck.add(body);
  const head=new THREE.Mesh(new THREE.SphereGeometry(0.26,12,10),matDuck);head.position.set(0.3,0.4,0.02);duck.add(head);
  const beak=new THREE.Mesh(new THREE.ConeGeometry(0.1,0.24,8),new THREE.MeshPhongMaterial({color:0xd7793a}));
  beak.rotation.z=-Math.PI/2;beak.position.set(0.58,0.36,0.02);duck.add(beak);
  for(const zz of [-0.11,0.15]){const e=new THREE.Mesh(new THREE.SphereGeometry(0.035,8,6),
    new THREE.MeshPhongMaterial({color:0x24201a}));e.position.set(0.43,0.47,zz);duck.add(e);}
  duck.position.set(10.2,KID.pool.waterY+0.12,22.0);duck.rotation.y=0.6;scene.add(duck);
  const ball=new THREE.Mesh(new THREE.SphereGeometry(0.26,14,10),
    new THREE.MeshPhongMaterial({color:0xd96b5a,shininess:90}));
  ball.position.set(15.2,KID.pool.waterY+0.18,19.4);scene.add(ball);
  /* 家长长椅 + 毛巾钩 */
  box(3,0.1,0.5,matWood,3.4,0.42,23.6,true);
  for(const dz of [-1.2,1.2])box(0.12,0.4,0.4,matMetal,3.4,0.2,23.6+dz);
  addCol(1.9,4.9,23.35,23.85,0,0.47,true);
  for(const z of [19,21,23,25])for(const dx of [0,0.6]){
    const hook=new THREE.Mesh(new THREE.SphereGeometry(0.04,8,6),matMetal);
    hook.position.set(1.06,1.55,z+dx);scene.add(hook);
  }
  const kidsRing=new THREE.Mesh(new THREE.TorusGeometry(0.34,0.09,10,24),
    new THREE.MeshPhongMaterial({color:0xd4574a,shininess:45}));
  kidsRing.position.set(1.08,1.9,20.4);kidsRing.rotation.y=Math.PI/2;scene.add(kidsRing);
  /* 墙绘与标识 */
  const mural=new THREE.Mesh(new THREE.PlaneGeometry(8.4,3.6),
    new THREE.MeshPhongMaterial({map:mkTex(kidsMuralCanvas()),shininess:20}));
  mural.position.set(12,2.15,28.97);mural.rotation.y=Math.PI;scene.add(mural);
  signMesh(textCanvas(['儿童池 · 水深 0.5 米','CHILDREN\'S POOL'],{w:512,h:200,size:46,fg:'#2f5d69',bg:'#e2eef0'}),1.5,0.6,7.8,1.7,15.03,0);
  signMesh(textCanvas(['禁止跳水','NO DIVING'],{w:512,h:200,size:58,fg:'#8b3a2f',bg:'#ece7e3'}),1.2,0.48,21.5,1.5,15.03,0);
  signMesh(plateCanvas('儿童池','CHILDREN\'S POOL'),1.8,0.56,7,3.3,14.97,Math.PI);
  doorFrame(5,9,2.7,15,matMetal);
  addRoomLight(12,3.7,21,0xd8eef0,17,20);
  addRoomLight(20.2,3.6,17.2,0xd2eaee,13,16);
  addRoomLight(8,1.7,19,0xf1d8a8,7,10);
  roomGlowDefs.push([12,3.98,21,4.6,1.5],[20.2,3.9,17.2,3.4,1.2]);
  steamDefs.push({x:15.6,y:0.6,z:22.2,n:5,s:0.5,rise:0.18},{x:12,y:0.2,z:21.5,n:4,s:0.4,rise:0.12});
  extraInteracts.push(
    {x:14.2,z:22.2,r:1.8,label:()=>'按 E 摸摸滑梯',
      fn(){showMsg('滑道是干的，可闭馆之后，谁还在玩？',3000);sfx.squeak();}},
    {x:10.2,z:22.0,r:1.7,label:()=>'按 E 推一下小黄鸭',
      fn(){showMsg('小黄鸭漂开了几厘米，又慢慢漂了回来。',2800);sfx.splash(false);}},
    {x:7,z:21.5,r:2.0,label:()=>'按 E 看看水池',
      fn(){showMsg('水面很浅，底下干干净净。',2400);sfx.drip();}}
  );
}

/* ---------- 桑拿房 ---------- */
{
  tiledPlane(14,8,'wood',-45,-0.001,6,0,-Math.PI/2);
  tiledPlane(14,8,'wood',-45,2.6,6,0,Math.PI/2);
  tiledPlane(6,2.6,'wood',-49,1.3,2.02,0,0);
  tiledPlane(5,2.6,'wood',-40.5,1.3,2.02,0,0);
  tiledPlane(3,0.4,'wood',-44.5,2.4,2.02,0,0);
  tiledPlane(8,2.6,'wood',-51.99,1.3,6,Math.PI/2,0);
  tiledPlane(8,2.6,'wood',-38.01,1.3,6,-Math.PI/2,0);
  tiledPlane(14,2.6,'wood',-45,1.3,9.99,Math.PI,0);
  addCol(-52.4,-52,2,10.4);addCol(-38,-37.6,2,10.4);addCol(-52.4,-37.6,10,10.4);
  /* 两级木长凳 */
  for(const [x1,x2,top] of [[-50.6,-49.6,0.5],[-51.6,-50.6,1.0]]){
    boxTiled(0.95,top,5.4,'wood',(x1+x2)/2,top/2,6.2);
    box(0.98,0.07,5.4,matWood,(x1+x2)/2,top+0.035,6.2);
    addCol(x1,x2,3.5,8.9,0,top,true);
    for(const z of [3.8,6.2,8.6])box(0.08,top,0.12,matWood,x1+0.15,top/2,z);
  }
  box(0.14,1.15,5.4,matWood,-51.85,0.62,6.2);
  boxTiled(0.8,1.0,3.6,'wood',-39.6,0.5,8.6);            // 炉座
  addCol(-40.1,-39.1,8.0,9.2,0,1.0,true);
  const kiuas=new THREE.Mesh(new THREE.CylinderGeometry(0.48,0.54,0.86,14),
    new THREE.MeshPhongMaterial({color:0x333a3b,shininess:90,specular:0x556063}));
  kiuas.position.set(-39.6,1.43,8.6);scene.add(kiuas);
  for(let i=0;i<10;i++){
    const s=new THREE.Mesh(new THREE.SphereGeometry(0.11+Math.random()*0.05,7,5),
      new THREE.MeshPhongMaterial({color:0x4c4a46,shininess:30}));
    s.position.set(-39.6+(Math.random()-0.5)*0.55,1.88+Math.random()*0.12,8.6+(Math.random()-0.5)*0.55);
    scene.add(s);
  }
  const stoveGlow=new THREE.PointLight(0xff8342,9,7,2);stoveGlow.position.set(-39.6,2.0,8.6);scene.add(stoveGlow);
  roomLights.push({L:stoveGlow,base:9});
  const bucket=new THREE.Mesh(new THREE.CylinderGeometry(0.17,0.14,0.3,10),
    new THREE.MeshPhongMaterial({color:0x8a6a48,shininess:40}));
  bucket.position.set(-40.6,0.15,7.5);scene.add(bucket);
  /* 温度计 / 标识 */
  const gauge=new THREE.Mesh(new THREE.CircleGeometry(0.26,20),
    new THREE.MeshBasicMaterial({map:mkTex(textCanvas(['82°C'],{w:256,h:256,size:96,bg:'#efe7d6',fg:'#6e3a22'})),transparent:true}));
  gauge.position.set(-37.99,1.85,5.8);gauge.rotation.y=-Math.PI/2;scene.add(gauge);
  signMesh(textCanvas(['桑拿房 · 82°C','SAUNA'],{w:512,h:200,size:50,bg:'#e8dcc4',fg:'#5d3a22'}),1.5,0.6,-44.5,1.5,2.03,0);
  signMesh(plateCanvas('桑拿房','SAUNA',{bg:'#3a2a1e',fg:'#e3cfa8'}),1.7,0.53,-44.5,2.55,1.97,Math.PI);
  doorFrame(-46,-43,2.2,2,new THREE.MeshPhongMaterial({color:0x5a3f28,shininess:35}));
  addRoomLight(-45,2.3,6,0xffb877,13,15);
  addRoomLight(-40.2,1.9,7.2,0xff9a55,7,8);
  roomGlowDefs.push([-39.6,2.15,8.6,1.26,0.8]);
  steamDefs.push({x:-39.6,y:2.0,z:8.6,n:7,s:0.75,rise:0.28},{x:-45,y:2.3,z:6.5,n:4,s:0.55,rise:0.15});
  extraInteracts.push(
    {x:-39.6,z:8.6,r:2.0,label:()=>'按 E 往石头上浇水',
      fn(){showMsg('水泼在滚烫的石头上，蒸汽一下子涌了出来。',3200);steamBurst(-39.6,2.0,8.6,26);sfx.steam();}},
    {x:-49,z:7.8,r:1.9,label:()=>'按 E 坐一会儿',
      fn(){showMsg('木板还是温的。有人刚离开。',3000);sfx.drip();}},
    {x:-37.95,z:5.8,r:1.6,label:()=>'按 E 看看温度计',
      fn(){showMsg('82°C。指针在轻轻发抖。',2400);sfx.buzz();}}
  );
}

/* ---------- 锅炉房 · 泵房 ---------- */
{
  tiledPlane(14,10,'concrete',-59,-0.001,-7,0,-Math.PI/2);
  tiledPlane(14,10,'concrete',-59,3.4,-7,0,Math.PI/2);
  tiledPlane(7,3.4,'concrete',-62.5,1.7,-2.02,Math.PI,0);
  tiledPlane(4,3.4,'concrete',-54,1.7,-2.02,Math.PI,0);
  tiledPlane(3,1.2,'concrete',-57.5,2.8,-2.02,Math.PI,0);
  tiledPlane(10,3.4,'concrete',-65.99,1.7,-7,Math.PI/2,0);
  tiledPlane(10,3.4,'concrete',-52.01,1.7,-7,-Math.PI/2,0);
  tiledPlane(14,3.4,'concrete',-59,1.7,-11.99,0,0);
  addCol(-66.4,-66,-12,-2);addCol(-52,-51.6,-12,-2);addCol(-66.4,-51.6,-12.4,-12);
  /* 污水池 */
  tiledPlane(3.5,3.6,'concrete',-58.25,-0.55,-8,0,-Math.PI/2);
  tiledPlane(3.5,0.55,'concrete',-58.25,-0.275,-9.79,0,0);
  tiledPlane(3.5,0.55,'concrete',-58.25,-0.275,-6.21,Math.PI,0);
  tiledPlane(3.6,0.55,'concrete',-60.01,-0.275,-8,Math.PI/2,0);
  tiledPlane(3.6,0.55,'concrete',-56.49,-0.275,-8,-Math.PI/2,0);
  for(const [w,d,x,z] of [[4.1,0.3,-58.25,-9.85],[4.1,0.3,-58.25,-6.15],[0.3,4.1,-60.15,-8],[0.3,4.1,-56.35,-8]])
    box(w,0.12,d,matDark,x,0.06,z);
  const hazard=new THREE.Mesh(new THREE.PlaneGeometry(1.4,0.7),
    new THREE.MeshBasicMaterial({map:mkTex(hazardCanvas(['小心','DANGER'])),side:THREE.DoubleSide}));
  hazard.position.set(-55.6,0.55,-9.4);hazard.rotation.y=-0.7;scene.add(hazard);
  /* 锅炉本体 */
  const boiler=new THREE.Mesh(new THREE.CylinderGeometry(1.25,1.25,2.6,20),
    new THREE.MeshPhongMaterial({color:0x5f6b67,shininess:60,specular:0x88928d}));
  boiler.position.set(-63,1.3,-9.0);boiler.castShadow=true;scene.add(boiler);
  const dome=new THREE.Mesh(new THREE.SphereGeometry(1.25,20,10,0,Math.PI*2,0,Math.PI/2),
    new THREE.MeshPhongMaterial({color:0x59645f,shininess:50}));
  dome.position.set(-63,2.6,-9.0);scene.add(dome);
  for(const y of [0.25,1.1,1.95]){
    const band=new THREE.Mesh(new THREE.TorusGeometry(1.27,0.06,8,24),
      new THREE.MeshPhongMaterial({color:0x3c4440,shininess:120}));
    band.rotation.x=Math.PI/2;band.position.set(-63,y,-9.0);scene.add(band);
  }
  const gaugeFace=new THREE.Mesh(new THREE.CircleGeometry(0.22,20),
    new THREE.MeshBasicMaterial({map:mkTex(textCanvas(['BAR'],{w:128,h:128,size:40,bg:'#e7e2cf',fg:'#3a2a1e'})),transparent:true}));
  gaugeFace.position.set(-61.74,1.8,-8.7);gaugeFace.rotation.y=-Math.PI/2;scene.add(gaugeFace);
  addCol(-64.4,-61.6,-10.4,-7.6,0,2.6,true);
  /* 锅炉侧梯 */
  for(const z of [-9.55,-8.45]){
    const rail=new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.035,2.9,8),matMetal);
    rail.position.set(-61.55,1.45,z);scene.add(rail);
  }
  for(let i=0;i<6;i++){
    const rung=new THREE.Mesh(new THREE.CylinderGeometry(0.028,0.028,1.1,8),matMetal);
    rung.rotation.z=Math.PI/2;rung.position.set(-61.55,0.25+i*0.46,-9.0);scene.add(rung);
  }
  /* 水泵与管道 */
  const pump=new THREE.Mesh(new THREE.CylinderGeometry(0.55,0.62,1.1,14),
    new THREE.MeshPhongMaterial({color:0x6d7b76,shininess:80,specular:0x99a5a0}));
  pump.position.set(-54.2,0.55,-4.6);pump.castShadow=true;scene.add(pump);
  addCol(-54.9,-53.5,-5.3,-3.9,0,1.1,true);
  const pipeMat=new THREE.MeshPhongMaterial({color:0x778780,shininess:110,specular:0x9baaa4});
  pipeBetween(new THREE.Vector3(-54.2,1.1,-4.6),new THREE.Vector3(-54.2,3.15,-4.6),0.09,pipeMat);
  pipeBetween(new THREE.Vector3(-54.2,3.15,-4.6),new THREE.Vector3(-66,3.15,-4.6),0.09,pipeMat);
  pipeBetween(new THREE.Vector3(-54.2,0.4,-4.6),new THREE.Vector3(-52,0.4,-4.6),0.08,pipeMat);
  pipeBetween(new THREE.Vector3(-63,3.1,-9.0),new THREE.Vector3(-63,3.4,-9.0),0.22,pipeMat);
  pipeBetween(new THREE.Vector3(-66,2.7,-7.6),new THREE.Vector3(-52,2.7,-7.6),0.1,pipeMat);
  pipeBetween(new THREE.Vector3(-66,2.35,-10.2),new THREE.Vector3(-63,2.35,-10.2),0.07,pipeMat);
  pipeBetween(new THREE.Vector3(-63,2.35,-10.2),new THREE.Vector3(-63,2.6,-10.2),0.07,pipeMat);
  for(const [x,y,z,ry] of [[-52.02,1.5,-7.4,-Math.PI/2],[-52.02,1.5,-5.8,-Math.PI/2]]){
    const wheel=new THREE.Mesh(new THREE.TorusGeometry(0.26,0.04,8,20),matMetal);
    wheel.position.set(x,y,z);wheel.rotation.y=ry;scene.add(wheel);
    const hub=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,0.18,8),matMetal);
    hub.rotation.z=Math.PI/2;hub.position.set(x-0.08,y,z);scene.add(hub);
  }
  const red=new THREE.PointLight(0xff4a3a,5,9,2);red.position.set(-53.1,3.05,-11.4);scene.add(red);
  roomLights.push({L:red,base:5});
  addRoomLight(-59,3.0,-7,0xbfe6e6,13,17);
  addRoomLight(-63,2.9,-9,0x9fd6d8,9,12);
  roomGlowDefs.push([-59,3.35,-7,4.0,1.3],[-53.1,3.25,-11.4,1.3,0.7]);
  signMesh(plateCanvas('锅炉房','PUMP ROOM',{bg:'#2b2723',fg:'#e3d7b8'}),1.7,0.53,-57.5,2.55,-1.97,0);
  signMesh(hazardCanvas(['高压危险','KEEP OUT']),1.2,0.6,-65.97,2.4,-9,Math.PI/2);
  signMesh(textCanvas(['排污池 · 请勿靠近','WASTE WATER'],{w:512,h:180,size:44,fg:'#6b3a20',bg:'#e6cd94'}),1.3,0.46,-55.6,1.1,-9.6,0.7);
  doorFrame(-59,-56,2.2,-2,new THREE.MeshPhongMaterial({color:0x4a5250,shininess:60}));
  steamDefs.push({x:-63,y:2.8,z:-9.2,n:6,s:0.7,rise:0.22},{x:-57.2,y:2.6,z:-4.8,n:5,s:0.6,rise:0.18});
  extraInteracts.push(
    {x:-61.6,z:-9.0,r:2.6,label:()=>P.feet<1.2?'按 E 爬上锅炉':'',
      fn(){if(P.feet<1.2){P.x=-63;P.z=-9;P.feet=2.62;P.vy=0;P.grounded=true;
        showMsg('你踩着锈蚀的梯子爬上锅炉顶。整座建筑在脚底下低鸣。',3400);sfx.clank();}}},
    {x:-52.3,z:-7.4,r:1.7,label:()=>'按 E 拧开阀门',
      fn(){showMsg('阀门松动了一点，管道里传来一阵闷响。',3000);steamBurst(-53,2.2,-7.4,20);sfx.clank();sfx.steam();}},
    {x:-58.25,z:-8,r:2.2,label:()=>'按 E 看看污水池',
      fn(){showMsg('水面浮着一层油光。别把手伸进去。',2800);sfx.drip();}},
    {x:-54.2,z:-4.6,r:1.8,label:()=>'按 E 摸摸水泵',
      fn(){showMsg('水泵是冷的，但里面有什么在转。',2600);sfx.thud();}}
  );
}

/* ================= 环境反射（_cube capture：静态场景完成后、水面加入前） ================= */
const cubeRT=new THREE.WebGLCubeRenderTarget(256,{generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter});
const cubeCam=new THREE.CubeCamera(0.1,150,cubeRT);
cubeCam.position.set(0,2.2,0);
scene.add(cubeCam);
cubeCam.update(renderer,scene);
scene.remove(cubeCam);
ENV=cubeRT.texture;
for(const m of MATS){ m.envMap=ENV; m.needsUpdate=true; }

/* 焦散引用(低配分级可关) */
const causWalls=[];
let causFloor=null;

/* ================= 水体 ================= */
const waterUniforms={
  t:{value:0},fogColor:{value:FOG_C.clone()},fogD:{value:FOG_D}
};
const waterMat=new THREE.ShaderMaterial({
  uniforms:waterUniforms,transparent:true,side:THREE.DoubleSide,depthWrite:false,
  vertexShader:`
    uniform float t;varying vec3 vW;varying vec3 vV;
    void main(){
      vec3 p=position;
      p.z+=sin(p.x*0.9+t*1.25)*0.035+sin(p.y*1.6+t*1.8)*0.028
          +sin((p.x+p.y)*2.3-t*2.4)*0.014+sin(p.x*3.7-p.y*2.9+t*3.1)*0.008;
      vec4 w=modelMatrix*vec4(p,1.);vW=w.xyz;
      vec4 mv=viewMatrix*w;vV=-mv.xyz;
      gl_Position=projectionMatrix*mv;
    }`,
  fragmentShader:`
    uniform float t;uniform vec3 fogColor;uniform float fogD;
    varying vec3 vW;varying vec3 vV;
    float n2(vec2 q){return sin(q.x)*cos(q.y);}
    void main(){
      vec3 V=normalize(vV);vec2 q=vW.xz;
      vec3 N=normalize(vec3(
        n2(q*1.35+t*vec2(1.05,0.65))*0.34+n2(q*2.8-t*vec2(0.55,1.25))*0.22
        +n2(q*5.2+t*vec2(1.9,-1.1))*0.10,
        1.0,
        n2(q*1.6+t*vec2(0.85,-0.75))*0.34+n2(q*3.2+t*vec2(1.35,0.45))*0.22
        +n2(q*4.7-t*vec2(1.6,0.9))*0.10));
      float fr=pow(1.0-abs(dot(N,V)),3.0);
      vec3 deep=vec3(0.30,0.44,0.44);
      vec3 sky =vec3(0.80,0.88,0.89);
      vec3 col=mix(deep,sky,fr);
      col=mix(col,vec3(0.44,0.58,0.55),0.25);
      vec3 L=normalize(vec3(0.15,1.0,0.1));
      float sp=pow(max(dot(reflect(-L,N),V),0.0),90.0);
      float sp2=pow(max(dot(reflect(-L,N),V),0.0),10.0);
      col+=sp*vec3(0.95,1.0,1.0)*1.1+sp2*vec3(0.5,0.6,0.62)*0.28;
      float d=length(vV);float f=1.0-exp(-fogD*fogD*d*d);
      col=mix(col,fogColor,clamp(f,0.,1.));
      gl_FragColor=vec4(col,mix(0.46,0.9,fr));
    }`
});
const water=new THREE.Mesh(new THREE.PlaneGeometry(30,15,96,48),waterMat);
water.rotation.x=-Math.PI/2;water.position.set(0,POOL.waterY,0);
water.renderOrder=5;scene.add(water);
/* 儿童池浅水 */
const kidWater=new THREE.Mesh(new THREE.PlaneGeometry(10,7,44,30),waterMat);
kidWater.rotation.x=-Math.PI/2;kidWater.position.set(12,KID.pool.waterY,21.5);
kidWater.renderOrder=5;scene.add(kidWater);
/* 锅炉房污水池 */
const wasteMat=new THREE.MeshPhongMaterial({color:0x283a33,shininess:190,specular:0x6f8a78,
  transparent:true,opacity:0.84,envMap:ENV,reflectivity:0.22,combine:THREE.MixOperation});
const wasteWater=new THREE.Mesh(new THREE.PlaneGeometry(3.5,3.6,18,18),wasteMat);
wasteWater.rotation.x=-Math.PI/2;wasteWater.position.set(-58.25,BOIL.pit.waterY,-8);
wasteWater.renderOrder=4;scene.add(wasteWater);

/* 焦散（更细更亮） */
const causMat=new THREE.ShaderMaterial({
  uniforms:{t:{value:0},fogD:{value:FOG_D}},
  transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
  vertexShader:`varying vec2 vUv;varying vec3 vV;
    void main(){vUv=uv;vec4 mv=modelViewMatrix*vec4(position,1.);vV=-mv.xyz;
    gl_Position=projectionMatrix*mv;}`,
  fragmentShader:`
    uniform float t;uniform float fogD;varying vec2 vUv;varying vec3 vV;
    float ca(vec2 q){float a=sin(q.x+sin(q.y*1.3+t*0.7));float b=sin(q.y*1.1+sin(q.x*1.1-t*0.6));return a*b;}
    void main(){
      float c=ca(vUv*26.0)+ca(vUv*38.0+3.1)*0.65+ca(vUv*17.0-1.7)*0.5;
      c=pow(max(0.0,c/2.15*0.5+0.5),5.0)*0.55;
      float d=length(vV);float f=exp(-fogD*fogD*d*d);
      gl_FragColor=vec4(vec3(0.72,0.9,0.95)*c*f,1.0);
    }`
});
{
  const f=new THREE.Mesh(new THREE.PlaneGeometry(30,15),causMat);
  f.rotation.x=-Math.PI/2;f.position.set(0,-2.59,0);f.renderOrder=3;scene.add(f);
  const w1=new THREE.Mesh(new THREE.PlaneGeometry(30,2.6),causMat);
  w1.position.set(0,-1.3,-7.44);w1.renderOrder=3;scene.add(w1);
  const w2=w1.clone();w2.position.z=7.44;w2.rotation.y=Math.PI;scene.add(w2);
  const w3=new THREE.Mesh(new THREE.PlaneGeometry(15,2.6),causMat);
  w3.rotation.y=Math.PI/2;w3.position.set(-14.94,-1.3,0);w3.renderOrder=3;scene.add(w3);
  const w4=w3.clone();w4.rotation.y=-Math.PI/2;w4.position.x=14.94;scene.add(w4);
  causFloor=f;causWalls.push(w1,w2,w3,w4);
  const kf=new THREE.Mesh(new THREE.PlaneGeometry(10,7),causMat);
  kf.rotation.x=-Math.PI/2;kf.position.set(12,KID.pool.floor+0.008,21.5);kf.renderOrder=3;scene.add(kf);
  causWalls.push(kf);
}

/* ================= 画质提升：光晕 / 水线泡沫 / 尘埃 ================= */
function glowTexture(){
  const c=cnv(128,128),g=c.getContext('2d');
  const gr=g.createRadialGradient(64,64,4,64,64,62);
  gr.addColorStop(0,'rgba(238,250,252,.95)');gr.addColorStop(0.4,'rgba(214,238,242,.35)');
  gr.addColorStop(1,'rgba(214,238,242,0)');
  g.fillStyle=gr;g.fillRect(0,0,128,128);
  return mkTex(c);
}
const glowTex=glowTexture();
const glowSprites=[];
function addGlow(x,y,z,sx,sy){
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,transparent:true,opacity:0.34,
    blending:THREE.AdditiveBlending,depthWrite:false}));
  s.position.set(x,y,z);s.scale.set(sx,sy,1);scene.add(s);glowSprites.push(s);return s;
}
for(const z of [-7,0,7]) for(const x of [-22,-11,0,11,22]) addGlow(x,7.34,z,5.4,1.8);
for(const x of [-35,-45,-55,-65]) addGlow(x,2.84,0,2.6,1.2);
addGlow(36,2.94,-9,3.6,1.3);
for(const [x,y,z,sx,sy] of roomGlowDefs)addGlow(x,y,z,sx,sy);

/* ---- 蒸汽粒子（桑拿房 / 锅炉房） ---- */
const steamGroup=new THREE.Group();scene.add(steamGroup);
const steamParts=[];
for(const d of steamDefs){
  for(let i=0;i<d.n;i++){
    const s=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,transparent:true,opacity:0,
      color:0xdfe9ea,depthWrite:false,blending:THREE.NormalBlending}));
    s.position.set(d.x+(Math.random()-0.5)*0.7,d.y+Math.random()*0.4,d.z+(Math.random()-0.5)*0.7);
    const sc=d.s*(0.6+Math.random()*0.7);s.scale.set(sc,sc,1);
    scene.add(s);
    steamParts.push({s,def:d,y0:s.position.y,x0:s.position.x,z0:s.position.z,
      ph:Math.random()*6.28,rise:d.rise*(0.7+Math.random()*0.7),sc});
  }
}
const steamBursts=[];
function steamBurst(x,y,z,n=20){
  for(let i=0;i<n;i++){
    const s=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,transparent:true,opacity:0.35,
      color:0xe6eff0,depthWrite:false,blending:THREE.NormalBlending}));
    const sc=0.5+Math.random()*1.1;s.scale.set(sc,sc,1);
    s.position.set(x+(Math.random()-0.5)*0.9,y+Math.random()*0.3,z+(Math.random()-0.5)*0.9);
    scene.add(s);
    steamBursts.push({s,life:1.4+Math.random()*1.8,t:0,
      vx:(Math.random()-0.5)*0.35,vy:0.5+Math.random()*0.8,vz:(Math.random()-0.5)*0.35,sc});
  }
}

/* 水线泡沫带 */
const foamMat=new THREE.MeshBasicMaterial({color:0xeaf6f8,transparent:true,opacity:0.22,depthWrite:false});
{
  const f1=plane(29.4,0.22,foamMat,0,POOL.waterY+0.02,-7.26,0,-Math.PI/2);
  const f2=plane(29.4,0.22,foamMat,0,POOL.waterY+0.02,7.26,0,-Math.PI/2);
  const f3=plane(0.22,14.4,foamMat,-14.76,POOL.waterY+0.02,0,0,-Math.PI/2);
  const f4=plane(0.22,14.4,foamMat,14.76,POOL.waterY+0.02,0,0,-Math.PI/2);
  for(const f of [f1,f2,f3,f4])f.renderOrder=6;
  const k1=plane(9.4,0.18,foamMat,12,KID.pool.waterY+0.015,18.24,0,-Math.PI/2);
  const k2=plane(9.4,0.18,foamMat,12,KID.pool.waterY+0.015,24.76,0,-Math.PI/2);
  for(const f of [k1,k2])f.renderOrder=6;
}

/* 空气中尘埃微粒 */
const motes=(()=>{
  const n=isTouch?150:260;
  const pos=new Float32Array(n*3);
  for(let i=0;i<n;i++){
    pos[i*3]=(Math.random()*2-1)*29;
    pos[i*3+1]=0.3+Math.random()*6.9;
    pos[i*3+2]=(Math.random()*2-1)*14;
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
  const m=new THREE.Points(geo,new THREE.PointsMaterial({color:0xe8f4f6,size:0.04,
    transparent:true,opacity:0.5,depthWrite:false}));
  scene.add(m);return m;
})();

/* ================= 自适应画质(防卡顿) ================= */
const Q={start:isTouch?2:0,tier:isTouch?2:0,acc:0,n:0,fps:60,cool:3,good:0,grainEvery:3};
const waterSegs=[[96,48],[72,36],[48,24],[36,20]];
const prTab=[[2,1.6],[1.4,1.15],[1.05,0.95],[0.85,0.75]];
function applyTier(t){
  Q.tier=t;
  renderer.setPixelRatio(prTab[t][isTouch?1:0]);
  renderer.setSize(innerWidth,innerHeight);
  const sg=waterSegs[t];
  water.geometry.dispose();
  water.geometry=new THREE.PlaneGeometry(30,15,sg[0],sg[1]);
  if(shadowLight)shadowLight.castShadow=(t<=1);
  for(const w of causWalls)w.visible=(t<=1);
  if(causFloor)causFloor.visible=(t<=2);
  motes.visible=(t<=1);
  for(const s of glowSprites)s.visible=(t<=2);
  for(const p of steamParts)p.s.visible=(t<=2);
  for(const b of steamBursts)b.s.visible=(t<=2);
  Q.grainEvery=[3,4,6,0][t];
}
applyTier(Q.start);

/* ================= 泳圈 ================= */
function ringTexture(){
  const c=cnv(256,64),g=c.getContext('2d');
  const cols=['#c9503f','#e8ecec'];
  for(let i=0;i<8;i++){g.fillStyle=cols[i%2];g.fillRect(i*32,0,32,64);}
  return mkTex(c);
}
const ringTex=ringTexture();
const ringGeo=new THREE.TorusGeometry(0.42,0.15,16,40);
const ringMat=new THREE.MeshPhongMaterial({map:ringTex,shininess:70,emissive:0x28454e});
const ringDefs=[
  [24,0.9,4],[0,POOL.waterY+0.05,0],[-6,-2.15,-2],[36,0.85,-7],
  [-47,1.0,0],[-61,1.0,0.8],[-26,0.9,-12],[-13.2,-0.15,0],
  /* 新场景：儿童池水面 / 滑梯平台 / 桑拿长凳 / 锅炉顶 */
  [12,KID.pool.waterY+0.1,21.8],[20.9,2.9,20.8],[-51.0,1.74,6.8],[-63,3.32,-9.0]
];
const rings=[];
ringDefs.forEach((p,i)=>{
  const m=new THREE.Mesh(ringGeo,ringMat);
  m.position.set(...p);m.rotation.x=Math.PI/2;
  scene.add(m);rings.push({m,base:p[1],got:false,phase:i*1.7});
});

/* ================= 人影(单机事件) ================= */
const figure=new THREE.Group();
{
  const bm=new THREE.MeshBasicMaterial({color:0x090d0f,transparent:true,opacity:0});
  const body=new THREE.Mesh(new THREE.CapsuleGeometry(0.22,1.15,4,10),bm);body.position.y=0.95;figure.add(body);
  const head=new THREE.Mesh(new THREE.SphereGeometry(0.16,12,10),bm);head.position.y=1.78;figure.add(head);
  figure.userData.mat=bm;figure.visible=false;scene.add(figure);
}

/* ================= 联机：远程玩家 ================= */
const MP={ws:null,on:false,id:null,name:null,color:'#8fb8c9',taken:new Set(),players:new Map(),lastSend:0};
const MP_COLORS=['#8fb8c9','#c9a68f','#9fc9a1','#c99fb5','#a49fc9','#c9c08f','#8fc9c4','#c98f8f'];
function nameSprite(name,color){
  const c=cnv(256,64),g=c.getContext('2d');
  g.font='bold 30px "Microsoft YaHei",sans-serif';g.textAlign='center';g.textBaseline='middle';
  g.fillStyle='rgba(10,20,24,.55)';
  const tw=g.measureText(name).width;
  g.fillRect(128-tw/2-14,6,tw+28,52);
  g.fillStyle=color;g.fillText(name,128,33);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
  const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthTest:true}));
  s.scale.set(1.5,0.375,1);return s;
}
function makeAvatar(name,color){
  const g=new THREE.Group();
  const bm=new THREE.MeshBasicMaterial({color:0x0a1114,transparent:true,opacity:0.92});
  const body=new THREE.Mesh(new THREE.CapsuleGeometry(0.22,1.15,4,10),bm);body.position.y=0.95;g.add(body);
  const head=new THREE.Mesh(new THREE.SphereGeometry(0.16,12,10),bm);head.position.y=1.78;g.add(head);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(0.34,0.09,10,24),
    new THREE.MeshPhongMaterial({color,shininess:60,emissive:new THREE.Color(color).multiplyScalar(0.25)}));
  ring.rotation.x=Math.PI/2;ring.position.y=0.8;g.add(ring);
  const tag=nameSprite(name,color);tag.position.y=2.25;g.add(tag);
  g.userData.tag=tag;scene.add(g);return g;
}
function mpConnect(){
  if(MP.ws)return;
  try{ MP.ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws'); }
  catch(e){ return; }
  MP.ws.onopen=()=>{ MP.ws.send(JSON.stringify({t:'j',name:MP.name})); };
  MP.ws.onmessage=e=>{ let m;try{m=JSON.parse(e.data);}catch(_){return;} mpHandle(m); };
  MP.ws.onclose=()=>{ MP.on=false;MP.ws=null;
    for(const [,p] of MP.players)scene.remove(p.g);
    MP.players.clear();updWho();
    if(started&&!ended)showMsg('联机断开了。你又是一个人了。',3000);
    setTimeout(mpConnect,5000); };
  MP.ws.onerror=()=>{ try{MP.ws.close();}catch(_){} };
}
function updWho(){
  const n=MP.players.size+1;
  $('who').innerHTML=MP.on?`在馆 ${n} 人<br><span style="opacity:.75">你是 ${MP.name}</span>`:'单人模式';
}
function mpHandle(m){
  if(m.t==='w'){
    MP.on=true;MP.id=m.id;MP.color=m.c||MP.color;
    for(const idx of (m.taken||[]))applyRing(idx,-1,m.n||0,true);
    if(m.door)openExitDoor(true);
    for(const p of (m.players||[]))addRemote(p);
    updWho();
  }else if(m.t==='join'){
    addRemote(m.p);showMsg(`${m.p.name} 进入了泳池馆。`,2600);updWho();
  }else if(m.t==='s'){
    const p=MP.players.get(m.i);if(!p)return;
    p.tgt={x:m.x,y:m.y,z:m.z,yaw:m.yaw,sw:m.sw};p.has=true;
  }else if(m.t==='r'){
    applyRing(m.i,m.by,m.n,false);
  }else if(m.t==='d'){
    openExitDoor(false);
    showMsg('远处传来铁门滑开的声响。',3600);
  }else if(m.t==='l'){
    const p=MP.players.get(m.i);
    if(p){scene.remove(p.g);MP.players.delete(m.i);showMsg(`${p.name} 离开了。`,2600);updWho();}
  }
}
function addRemote(p){
  if(MP.players.has(p.id)||p.id===MP.id)return;
  const g=makeAvatar(p.name,p.c);
  MP.players.set(p.id,{g,name:p.name,tgt:null,has:false});
  updWho();
}
function applyRing(i,by,n,silent){
  if(MP.taken.has(i))return;
  MP.taken.add(i);
  const r=rings[i];
  if(r&&!r.got){r.got=true;r.m.visible=false;}
  const cnt=n||(MP.taken.size);
  $('rings').textContent=`◍ ${cnt} / ${RINGS_TOTAL}`;
  if(!silent){
    const who=by===MP.id?'你':(mpName(by)||'有谁');
    showMsg(`${who}拾起了泳圈。${cnt<RINGS_TOTAL?'还剩 '+(RINGS_TOTAL-cnt)+' 只。':'……全部都齐了。'}`,3200);
    if(by!==MP.id)sfx.chime();
    onRingEvents(cnt);
  }
}
function mpName(id){ const p=MP.players.get(id); return p?p.name:null; }
function openExitDoor(silent){
  if(doorOpen)return;
  doorOpen=true;sfx.creak();
  exitDoor.position.z=-1.6;
  const i=colliders.indexOf(doorCol);if(i>=0)colliders.splice(i,1);
  exitGlow.intensity=6;
  if(!silent){exitSignMat.map=mkTex(exitSignCanvas(true));exitSignMat.needsUpdate=true;
    exitGlow.intensity=2.2;sfx.drone(0.05,3);}
}
function mpSendState(){
  if(!MP.on||!controlsOn||ended)return;
  const now=performance.now();
  if(now-MP.lastSend<90)return;
  MP.lastSend=now;
  MP.ws.send(JSON.stringify({t:'s',x:+P.x.toFixed(2),y:+camera.position.y.toFixed(2),z:+P.z.toFixed(2),
    yaw:+P.yaw.toFixed(3),sw:P.inWater?1:0}));
}

/* ================= 音频 ================= */
let AC=null,master,muffle,echoIn,droneGain,roomGain;
function noiseBuf(sec=1){
  const b=AC.createBuffer(1,AC.sampleRate*sec,AC.sampleRate),d=b.getChannelData(0);
  for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;return b;
}
function initAudio(){
  if(AC)return;AC=new (window.AudioContext||window.webkitAudioContext)();
  master=AC.createGain();master.gain.value=0.9;
  muffle=AC.createBiquadFilter();muffle.type='lowpass';muffle.frequency.value=19000;
  master.connect(muffle);muffle.connect(AC.destination);
  const d=AC.createDelay(1);d.delayTime.value=0.31;
  const lp=AC.createBiquadFilter();lp.type='lowpass';lp.frequency.value=1500;
  echoIn=AC.createGain();echoIn.connect(d);d.connect(lp);lp.connect(master);
  const fb=AC.createGain();fb.gain.value=0.42;lp.connect(fb);fb.connect(d);
  const nb=AC.createBuffer(1,AC.sampleRate*4,AC.sampleRate),ch=nb.getChannelData(0);
  let last=0;for(let i=0;i<ch.length;i++){last=(last+0.02*(Math.random()*2-1))/1.02;ch[i]=last*3.2;}
  const src=AC.createBufferSource();src.buffer=nb;src.loop=true;
  const nlp=AC.createBiquadFilter();nlp.type='lowpass';nlp.frequency.value=420;
  roomGain=AC.createGain();roomGain.gain.value=0.05;
  src.connect(nlp);nlp.connect(roomGain);roomGain.connect(master);src.start();
  const hum=AC.createOscillator();hum.frequency.value=100;
  const hg=AC.createGain();hg.gain.value=0.011;hum.connect(hg);hg.connect(master);hum.start();
  const o1=AC.createOscillator(),o2=AC.createOscillator();
  o1.type='sawtooth';o2.type='sawtooth';o1.frequency.value=54;o2.frequency.value=54.7;
  const dlp=AC.createBiquadFilter();dlp.type='lowpass';dlp.frequency.value=230;
  droneGain=AC.createGain();droneGain.gain.value=0;
  o1.connect(dlp);o2.connect(dlp);dlp.connect(droneGain);droneGain.connect(master);
  o1.start();o2.start();
}
function env(g,v,a,dur){const t=AC.currentTime;g.gain.setValueAtTime(0.0001,t);
  g.gain.exponentialRampToValueAtTime(v,t+a);g.gain.exponentialRampToValueAtTime(0.0001,t+dur);}
function playNoise({dur=0.1,vol=0.3,type='bandpass',f0=800,f1=null,q=1,echo=0.25,a=0.01}={}){
  if(!AC)return;const s=AC.createBufferSource();s.buffer=noiseBuf(dur+0.05);
  const flt=AC.createBiquadFilter();flt.type=type;flt.Q.value=q;
  const t=AC.currentTime;flt.frequency.setValueAtTime(f0,t);
  if(f1)flt.frequency.exponentialRampToValueAtTime(f1,t+dur);
  const g=AC.createGain();env(g,vol,a,dur);
  s.connect(flt);flt.connect(g);g.connect(master);
  if(echo>0){const e=AC.createGain();e.gain.value=echo;g.connect(e);e.connect(echoIn);}
  s.start();s.stop(t+dur+0.1);
}
function tone({f0=440,f1=null,dur=0.3,vol=0.15,type='sine',echo=0.3}={}){
  if(!AC)return;const o=AC.createOscillator();o.type=type;
  const t=AC.currentTime;o.frequency.setValueAtTime(f0,t);
  if(f1)o.frequency.exponentialRampToValueAtTime(f1,t+dur);
  const g=AC.createGain();env(g,vol,0.012,dur);
  o.connect(g);g.connect(master);
  if(echo>0){const e=AC.createGain();e.gain.value=echo;g.connect(e);e.connect(echoIn);}
  o.start();o.stop(t+dur+0.1);
}
const sfx={
  step:(wet)=>playNoise({dur:0.085,vol:wet?0.24:0.17,f0:wet?700+Math.random()*500:420+Math.random()*380,q:1.2,echo:0.32}),
  splash:(big)=>{playNoise({dur:big?0.6:0.3,vol:big?0.5:0.3,type:'lowpass',f0:3600,f1:380,echo:0.4,a:0.02});
    tone({f0:180,f1:60,dur:0.35,vol:0.12,type:'sine',echo:0.2});},
  chime:()=>{tone({f0:740,dur:0.5,vol:0.12,echo:0.5});setTimeout(()=>tone({f0:1110,dur:0.7,vol:0.09,echo:0.55}),120);},
  thud:()=>{tone({f0:64,f1:34,dur:0.8,vol:0.3,type:'sine',echo:0.35});playNoise({dur:0.06,vol:0.1,f0:200,type:'lowpass'});},
  buzz:()=>playNoise({dur:0.05,vol:0.06,f0:2400,q:6,echo:0}),
  drip:()=>tone({f0:1750,f1:640,dur:0.07,vol:0.07,echo:0.7}),
  heart:()=>{tone({f0:58,f1:40,dur:0.22,vol:0.4,type:'sine',echo:0});
    setTimeout(()=>tone({f0:52,f1:38,dur:0.28,vol:0.32,type:'sine',echo:0}),260);},
  creak:()=>playNoise({dur:0.7,vol:0.12,f0:160,f1:90,q:8,echo:0.3,a:0.15}),
  whoosh:()=>playNoise({dur:0.9,vol:0.1,type:'highpass',f0:300,f1:1400,echo:0.4,a:0.3}),
  steam:()=>playNoise({dur:1.15,vol:0.13,type:'highpass',f0:650,f1:2600,echo:0.45,a:0.22}),
  clank:()=>{tone({f0:132,f1:52,dur:0.55,vol:0.17,type:'square',echo:0.55});
    playNoise({dur:0.08,vol:0.1,f0:900,q:4,echo:0.3});},
  squeak:()=>tone({f0:880,f1:1680,dur:0.2,vol:0.05,type:'triangle',echo:0.35}),
  bubble:()=>{playNoise({dur:0.25,vol:0.06,type:'bandpass',f0:420,f1:900,q:3,echo:0.2});},
  drone:(v,sec)=>{if(!AC)return;const t=AC.currentTime;droneGain.gain.cancelScheduledValues(t);
    droneGain.gain.linearRampToValueAtTime(v,t+sec);}
};

/* ================= 玩家 ================= */
const P={x:26,z:10,feet:0,vy:0,yaw:Math.PI/2,pitch:-0.03,grounded:true,
  inWater:false,underwater:false,surface:false,stepAcc:0,bobT:0};
let started=false,ended=false,paused=false,controlsOn=false;
let startTime=0;
const taken=MP.taken;
const keys={};
addEventListener('keydown',e=>{keys[e.code]=true;
  if(e.code==='KeyE')tryInteract();
  if(e.code==='Space')e.preventDefault();});
addEventListener('keyup',e=>keys[e.code]=false);

/* 触屏：左半屏浮动摇杆(跟手) + 右半屏滑动视角 */
const stick={x:0,z:0},touchLook={lx:0,ly:0};
let touchE=false;
if(isTouch){
  $('touch').style.display='block';
  const base=$('stickBase'),knob=$('stickKnob');
  let moveId=null,lookId=null;
  const setStick=(dx,dy)=>{knob.style.transform=`translate(${dx}px,${dy}px)`;stick.x=dx/46;stick.z=dy/46;};
  addEventListener('touchstart',e=>{
    if(!started||paused||ended)return;
    for(const t of e.changedTouches){
      if(t.target&&t.target.closest&&t.target.closest('.tbtn'))continue;
      if(t.clientX<innerWidth*0.45&&moveId===null){
        moveId=t.identifier;
        base.style.left=(t.clientX-56)+'px';
        base.style.top=(t.clientY-56)+'px';
        base.style.bottom='auto';
        setStick(0,0);
      }else if(lookId===null&&t.clientX>=innerWidth*0.35){
        lookId=t.identifier;touchLook.lx=t.clientX;touchLook.ly=t.clientY;
      }
    }
  },{passive:true});
  addEventListener('touchmove',e=>{
    for(const t of e.changedTouches){
      if(t.identifier===moveId){
        const r=base.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
        let dx=t.clientX-cx,dy=t.clientY-cy;
        const len=Math.hypot(dx,dy),m=Math.min(len,48);
        if(len>0){dx=dx/len*m;dy=dy/len*m;}
        setStick(dx,dy);
      }else if(t.identifier===lookId){
        P.yaw-=(t.clientX-touchLook.lx)*0.006;
        P.pitch=Math.max(-1.45,Math.min(1.45,P.pitch-(t.clientY-touchLook.ly)*0.006));
        touchLook.lx=t.clientX;touchLook.ly=t.clientY;
      }
    }
    if(e.cancelable)e.preventDefault();
  },{passive:false});
  const endTouch=e=>{
    for(const t of e.changedTouches){
      if(t.identifier===moveId){moveId=null;setStick(0,0);
        base.style.left='26px';base.style.top='auto';base.style.bottom='34px';}
      if(t.identifier===lookId)lookId=null;
    }
  };
  addEventListener('touchend',endTouch);
  addEventListener('touchcancel',endTouch);
  const bind=(id,down,up)=>{const el=$(id);
    el.addEventListener('touchstart',e=>{e.preventDefault();e.stopPropagation();down();},{passive:false});
    el.addEventListener('touchend',e=>{e.preventDefault();up&&up();},{passive:false});};
  bind('btnE',()=>tryInteract());
  bind('btnUp',()=>touchE=true,()=>touchE=false);
  const dn={v:false};bind('btnDn',()=>dn.v=true,()=>dn.v=false);
  keys._dn=dn;
  bind('btnPause',()=>showPause());
}

/* 指针锁定 */
const canvas=$('c');
function lockPointer(){
  try{const p=canvas.requestPointerLock?.();if(p&&typeof p.catch==='function')p.catch(()=>{});}catch(_){}
}
canvas.addEventListener('click',()=>{if(started&&!ended&&!isTouch&&!paused)lockPointer();});
let everLocked=false;
document.addEventListener('pointerlockchange',()=>{
  if(document.pointerLockElement){everLocked=true;return;}
  if(everLocked&&started&&!ended&&!demo)showPause();   // 仅在曾锁定过时才视为主动暂停
});
addEventListener('mousemove',e=>{
  if(document.pointerLockElement===canvas){
    P.yaw-=e.movementX*0.0022;
    P.pitch=Math.max(-1.45,Math.min(1.45,P.pitch-e.movementY*0.0022));
  }else if(dragLook&&controlsOn&&!paused){
    P.yaw-=e.movementX*0.0032;
    P.pitch=Math.max(-1.45,Math.min(1.45,P.pitch-e.movementY*0.0032));
  }
});
let dragLook=false;
canvas.addEventListener('mousedown',()=>{if(started&&!document.pointerLockElement)dragLook=true;});
addEventListener('mouseup',()=>dragLook=false);

/* ================= UI 辅助 ================= */
let msgTimer=0;
function showMsg(t,dur=3200){$('msg').innerHTML=t;$('msg').style.opacity=1;
  clearTimeout(msgTimer);msgTimer=setTimeout(()=>$('msg').style.opacity=0,dur);}
function showPause(){paused=true;$('pause').classList.remove('hide');document.exitPointerLock?.();}
$('resumeBtn').addEventListener('click',()=>{
  paused=false;$('pause').classList.add('hide');
  if(!isTouch)lockPointer();});
function showHint(t){const h=$('hint');if(t){h.textContent=t;h.style.opacity=0.9;}else h.style.opacity=0;}

/* ================= 互动 ================= */
let doorOpen=false;
const interacts=[
  {x:-69.9,z:0,r:2.4,label:()=>doorOpen?null:(taken.size>=RINGS_TOTAL?'按 E 推开门':null),
    fn(){if(taken.size>=RINGS_TOTAL&&!doorOpen){
        if(MP.on){showMsg('门在等你。等所有泳圈都浮起来。',2800);}
        else openExitDoor(false);}
      else if(taken.size<RINGS_TOTAL)showMsg(`门锁着。还差 ${RINGS_TOTAL-taken.size} 只泳圈。`);}},
  {x:29.9,z:9.9,r:2.2,label:()=>'按 E 看看玻璃门',
    fn(){showMsg('玻璃门外全是雾。回不去了。');sfx.thud();}},
  {x:43,z:-10.5,r:2.4,label:()=>'按 E 看看淋浴间',
    fn(){showMsg('滴水声。里面没有人。');sfx.drip();}},
  ...extraInteracts
];
/* 池边最近点（用于任意位置爬上岸） */
function poolEdgeInfo(){
  if(!(P.x>POOL.x1&&P.x<POOL.x2&&P.z>POOL.z1&&P.z<POOL.z2))return null;
  const dl=P.x-POOL.x1,dr=POOL.x2-P.x,dn=P.z-POOL.z1,ds=POOL.z2-P.z;
  const m=Math.min(dl,dr,dn,ds);
  let nx=0,nz=0;
  if(m===dl)nx=-1;else if(m===dr)nx=1;else if(m===dn)nz=-1;else nz=1;
  return {dist:m,nx,nz};
}
function nearLadder(){
  return ladders.some(([x,z])=>Math.hypot(P.x-x,P.z-z)<1.6);
}
function tryClimbOut(){
  if(!(P.x>POOL.x1&&P.x<POOL.x2&&P.z>POOL.z1&&P.z<POOL.z2))return false;
  if(P.feet>-0.3)return false;
  const e=poolEdgeInfo();if(!e)return false;
  if(e.dist>1.35&&!nearLadder())return false;
  if(P.feet<-1.75){showMsg('水有点深。先按空格上浮到水面，再爬上岸。',2600);return true;}
  const out=0.72;
  if(e.nx)P.x=e.nx<0?POOL.x1-out:POOL.x2+out;
  if(e.nz)P.z=e.nz<0?POOL.z1-out:POOL.z2+out;
  P.feet=0.02;P.vy=0;P.grounded=true;
  sfx.splash(false);sfx.step(true);
  showMsg('你撑着池沿，翻上了岸。',1900);
  return true;
}
function tryInteract(){
  if(!controlsOn||ended)return;
  if(tryClimbOut())return;
  for(const it of interacts){
    if(Math.hypot(P.x-it.x,P.z-it.z)<it.r){it.fn();return;}
  }
}

/* ================= 事件 ================= */
let figArmed=false,figHallArmed=false,blackoutT=0,ambientT=20;
function onRingEvents(n){
  const M=['','拾起了一只泳圈。','远处，有什么东西落进了水里。',
    '儿童池那边，传来塑料玩具的吱呀声。',
    '更衣室的方向，传来规律的滴水声。',
    '蒸汽里，好像有人刚刚坐过。',
    '这条走廊……比刚才更长了。',
    '灯闪了一下。是不是有人在别处走动？',
    '对岸好像站着一个人。',
    '锅炉房的水泵自己启动了。',
    '走廊尽头，亮起了红色的字。',
    '还差最后一只。',
    '全部齐了。出口的门开了。'];
  if(M[n])showMsg(M[n],3600);
  if(n===2)sfx.splash(true);
  if(n===4)flickerAll(1.6);
  if(n===6)figArmed=true;
  if(n===8){blackout();figHallArmed=true;}
  if(n===10){exitSignMat.map=mkTex(exitSignCanvas(true));exitSignMat.needsUpdate=true;
    exitGlow.intensity=2.2;sfx.drone(0.05,3);}
  if(n===12){exitSignMat.map=mkTex(exitSignCanvas(true));exitSignMat.needsUpdate=true;
    exitGlow.intensity=3.0;sfx.drone(0.05,3);}
}
function flickerAll(sec){
  let el=0;const iv=setInterval(()=>{
    el+=0.07;
    const on=Math.random()>0.4;
    setLights(on?1:0.06);
    sfx.buzz();
    if(el>sec){clearInterval(iv);setLights(1);}
  },70);
}
let black=false;
function blackout(){
  black=true;setLights(0.02);sfx.drone(0.09,0.6);
  sfx.heart();setTimeout(()=>sfx.heart(),900);setTimeout(()=>sfx.heart(),1800);
  setTimeout(()=>{flickerAll(1.2);black=false;},2400);
}
function setLights(k){
  for(const h of hallLights)h.L.intensity=h.base*k;
  for(const c of corLights)c.L.intensity=c.base*k;
  for(const r of roomLights)r.L.intensity=r.base*k;
  lockLight.intensity=20*k;
  for(const s of hallStrips)s.material.color.setScalar(0.05+0.95*k);
  for(const s of corStrips)s.material.color.setScalar(0.05+0.95*k);
  lockStrip.material.color.setScalar(0.05+0.95*k);
  scene.fog.color.copy(FOG_C).multiplyScalar(0.25+0.75*k);
}
function showFigure(x,z,dur=2.6){
  figure.position.set(x,layoutFloor(x,z),z);
  figure.visible=true;figure.userData.on=true;figure.userData.t0=performance.now();
  figure.userData.dur=dur*1000;sfx.whoosh();sfx.thud();
}

/* ================= 主循环 ================= */
const clock=new THREE.Clock();
let introT=0,introFrom=null;
const grainC=$('grainC');
const grainCtx=grainC.getContext('2d');
let grainF=0;
{ /* 噪点只画一次，之后仅平移抖动(零像素开销) */
  const gid=grainCtx.createImageData(256,256);
  const d=gid.data;
  for(let i=0;i<d.length;i+=4){const v=(Math.random()*255)|0;d[i]=d[i+1]=d[i+2]=v;d[i+3]=24;}
  grainCtx.putImageData(gid,0,0);
}
function jitterGrain(){
  grainC.style.transform=`translate3d(${-(Math.random()*128)|0}px,${-(Math.random()*128)|0}px,0)`;
}

let lastZone='',locTimer=0;
function updatePlayer(dt){
  let ix=0,iz=0;
  if(keys.KeyW||keys.ArrowUp)iz+=1; if(keys.KeyS||keys.ArrowDown)iz-=1;
  if(keys.KeyA||keys.ArrowLeft)ix-=1; if(keys.KeyD||keys.ArrowRight)ix+=1;
  ix+=stick.x;iz-=stick.z;
  const len=Math.hypot(ix,iz);if(len>1){ix/=len;iz/=len;}
  const run=keys.ShiftLeft||keys.ShiftRight;
  const wasInWater=P.inWater;

  /* 游泳判定按“脚下方池底/台阶的深度”而不是整个泳池深度：
     站上台阶后立刻变回行走，才能自然走出水面 */
  const g0=groundAt(P.x,P.z,P.feet);
  const inPool=P.x>POOL.x1&&P.x<POOL.x2&&P.z>POOL.z1&&P.z<POOL.z2;
  const swimming=inPool&&(POOL.waterY-g0)>1.15&&P.feet<POOL.waterY-0.22;
  const speed=swimming?1.9:(run?5.3:3.2);
  const fx=-Math.sin(P.yaw),fz=-Math.cos(P.yaw),rx=Math.cos(P.yaw),rz=-Math.sin(P.yaw);
  let mx=(fx*iz+rx*ix)*speed*dt, mz=(fz*iz+rz*ix)*speed*dt;

  const oldX=P.x;
  const mlen=Math.hypot(mx,mz);
  const nst=Math.max(1,Math.ceil(mlen/0.2));   // 子步移动防高速穿墙
  for(let si=0;si<nst;si++){
    const sx=mx/nst,sz=mz/nst;
    if(canStand(P.x+sx,P.z,P.feet))P.x+=sx;
    if(canStand(P.x,P.z+sz,P.feet))P.z+=sz;
  }
  if(taken.size<RINGS_TOTAL&&oldX>=LOOP_TRIGGER&&P.x<LOOP_TRIGGER){P.x+=LOOP_DELTA;}

  /* 移动后重新判定（可能已经跨上台阶/离开水面） */
  const g1=groundAt(P.x,P.z,P.feet);
  const inPool2=P.x>POOL.x1&&P.x<POOL.x2&&P.z>POOL.z1&&P.z<POOL.z2;
  const swimming2=inPool2&&(POOL.waterY-g1)>1.15&&P.feet<POOL.waterY-0.22;
  const up=keys.Space||touchE;
  const dn=keys.KeyC||(keys.ArrowDown&&inPool2)||keys._dn?.v;

  if(swimming2){
    P.grounded=false;
    const floatY=POOL.waterY-0.52;
    if(up)P.vy+=3.4*dt;
    else if(dn)P.vy-=3.0*dt;
    else P.vy+=(floatY-P.feet)*1.9*dt;                  // 静水悬浮
    P.vy*=Math.exp(-3.0*dt);
    P.feet+=P.vy*dt;
    const floor=groundAt(P.x,P.z,P.feet);
    if(P.feet<=floor){P.feet=floor;P.vy=0;P.grounded=true;}
    const cap=POOL.waterY-0.42;                          // 不允许冒出水面太多
    if(P.feet>cap){P.feet=cap;P.vy=0;}
    P.surface=!P.grounded&&P.feet>floatY-0.06;
  }else{
    P.surface=false;
    P.vy-=(P.feet<POOL.waterY-0.02?9:15)*dt;             // 浅水里下沉更慢
    const prevFeet=P.feet,wasAir=!P.grounded;
    P.feet+=P.vy*dt;
    const g2=groundAt(P.x,P.z,Math.max(P.feet,prevFeet));
    if(P.feet<=g2){
      if(wasAir&&P.vy<-5)sfx.thud();
      P.feet=g2;P.vy=0;P.grounded=true;
    }else if(g2-P.feet<0.001){P.feet=g2;P.vy=0;P.grounded=true;}
    else P.grounded=false;
  }

  P.inWater=inPool2&&P.feet<POOL.waterY-0.05;
  if(P.inWater&&!wasInWater)sfx.splash(P.vy<-1.5);
  if(!P.inWater&&wasInWater&&P.grounded)sfx.step(true);

  const hsp=Math.hypot(mx,mz)/Math.max(dt,1e-4);
  if(P.grounded&&hsp>0.5){
    P.stepAcc+=hsp*dt;
    const stride=run?2.6:2.0;
    if(P.stepAcc>stride){P.stepAcc=0;sfx.step(P.inWater);}
    P.bobT+=dt*(run?11:7.5);
  }

  const eyeBase=P.inWater?1.48:1.62;
  const eyeY=P.feet+eyeBase+(P.grounded?Math.sin(P.bobT)*0.035:0)
    +(P.surface?Math.sin(performance.now()/590)*0.045:0);
  camera.position.set(P.x,eyeY,P.z);
  camera.rotation.y=P.yaw;camera.rotation.x=P.pitch;

  const uw=inPool2&&eyeY<POOL.waterY-0.02;
  if(uw!==P.underwater){
    P.underwater=uw;
    $('wtint').style.opacity=uw?1:0;
    if(AC)muffle.frequency.setTargetAtTime(uw?460:19000,AC.currentTime,0.15);
  }
  if(P.underwater){
    scene.fog.color.copy(FOG_UW);scene.fog.density=FOG_DUW;
    scene.background.copy(FOG_UW);
    waterUniforms.fogColor.value.copy(FOG_UW);waterUniforms.fogD.value=FOG_DUW;
  }else if(!black){
    scene.fog.color.copy(FOG_C);scene.fog.density=FOG_D;
    scene.background.copy(FOG_C);
    waterUniforms.fogColor.value.copy(FOG_C);waterUniforms.fogD.value=FOG_D;
  }

  if(doorOpen&&P.x<-69.2&&!ended)endGame();

  /* 区域名淡入淡出 */
  const zone=zoneAt(P.x,P.z);
  if(zone!==lastZone){
    lastZone=zone;
    const el=$('loc');el.textContent=zone;el.style.opacity=1;
    clearTimeout(locTimer);locTimer=setTimeout(()=>{el.style.opacity=0;},4200);
  }

  let hint=null;
  for(const it of interacts){
    if(Math.hypot(P.x-it.x,P.z-it.z)<it.r){
      const l=it.label();if(l){hint=l;break;}
    }
  }
  if(doorOpen&&Math.hypot(P.x+69.9,P.z)<2.4)hint='门开了 →';
  if(!hint&&P.inWater){
    const e=poolEdgeInfo();
    if(P.feet<-1.75)hint='空格 上浮 · C 下潜';
    else if(e&&(e.dist<1.35||nearLadder()))hint='按 E 撑上池沿';
    else if(P.surface)hint='空格 上浮 · C 下潜 · 靠近池边按 E 上岸';
    else hint='空格 上浮 · C 下潜';
  }
  showHint(hint);
  $('btnE').style.opacity=hint?1:0.35;
  const swimBtns=P.inWater?1:0;
  $('btnUp').style.opacity=swimBtns;$('btnDn').style.opacity=swimBtns;
}

function endGame(){
  ended=true;controlsOn=false;
  $('fade').style.opacity=1;
  sfx.drone(0,1);if(AC)roomGain.gain.setTargetAtTime(0.012,AC.currentTime,0.5);
  const sec=Math.floor((performance.now()-startTime)/1000);
  const mm=String(Math.floor(sec/60)).padStart(2,'0'),ss=String(sec%60).padStart(2,'0');
  $('stats').textContent=`用时 ${mm}:${ss} · 泳圈 ${taken.size} / ${RINGS_TOTAL} · 199X`;
  setTimeout(()=>{$('end').classList.remove('hide');$('hud').style.display='none';},1500);
}

let lockFlick=0,dripT=3,kidSqueakT=8,boilClankT=6,roomSteamT=7;
function tick(){
  const dt=(window.__DT!==undefined)?window.__DT:Math.min(clock.getDelta(),0.033);
  const t=clock.elapsedTime;

  if(!started||introT<1){
    if(!started){
      const a=t*0.05;
      camera.position.set(Math.sin(a)*23,6.2,Math.cos(a)*13);
      camera.lookAt(0,-1,0);
    }else if(introT<1){
      if(!introFrom)introFrom={p:camera.position.clone(),q:camera.quaternion.clone()};
      introT+=dt/1.6;const k=introT>=1?1:introT*introT*(3-2*introT);
      const tp=new THREE.Vector3(P.x,P.feet+1.62,P.z);
      camera.position.lerpVectors(introFrom.p,tp,k);
      const tq=new THREE.Quaternion().setFromEuler(new THREE.Euler(P.pitch,P.yaw,0,'YXZ'));
      camera.quaternion.slerpQuaternions(introFrom.q,tq,k);
      if(introT>=1){controlsOn=true;showCard();}
    }
  }else if(controlsOn&&!paused&&!ended){
    updatePlayer(dt);
    mpSendState();
  }

  waterUniforms.t.value=t;causMat.uniforms.t.value=t;
  foamMat.opacity=0.16+0.1*(0.5+0.5*Math.sin(t*1.4));
  motes.rotation.y=t*0.008;

  /* 蒸汽循环 */
  for(const p of steamParts){
    const cyc=(t*0.16+p.ph*0.31)%1;
    p.s.position.y=p.y0+cyc*1.8;
    p.s.position.x=p.x0+Math.sin(t*0.55+p.ph)*0.26;
    p.s.position.z=p.z0+Math.cos(t*0.47+p.ph)*0.26;
    p.s.material.opacity=Math.sin(cyc*Math.PI)*0.15;
    const sc=p.sc*(0.8+cyc*0.8);p.s.scale.set(sc,sc,1);
  }
  for(let i=steamBursts.length-1;i>=0;i--){
    const b=steamBursts[i];b.t+=dt;
    b.s.position.x+=b.vx*dt;b.s.position.y+=b.vy*dt;b.s.position.z+=b.vz*dt;
    b.vy*=0.985;
    const k=Math.max(0,1-b.t/b.life);
    b.s.material.opacity=k*0.34;
    const sc=b.sc*(1+(1-k)*0.9);b.s.scale.set(sc,sc,1);
    if(b.t>=b.life){scene.remove(b.s);b.s.material.dispose();steamBursts.splice(i,1);}
  }
  /* 房间灯呼吸：锅炉房红灯 / 桑拿炉火 */
  for(const r of roomLights){
    const hex=r.L.color.getHex();
    if(hex===0xff4a3a)r.L.intensity=r.base*(0.72+0.28*Math.sin(t*2.1));
    else if(hex===0xff8342)r.L.intensity=r.base*(0.82+0.18*Math.sin(t*7.3)+0.06*Math.sin(t*23.1));
  }

  /* 泳圈动画与收集 */
  for(let i=0;i<rings.length;i++){
    const r=rings[i];
    if(r.got)continue;
    r.m.position.y=r.base+Math.sin(t*1.3+r.phase)*0.06;
    r.m.rotation.z=t*0.5+r.phase;
    if(controlsOn&&!ended){
      const d=Math.hypot(P.x-r.m.position.x,P.z-r.m.position.z,
        camera.position.y-r.m.position.y);
      if(d<1.6){
        if(MP.on&&!MP.taken.has(i)){ MP.ws.send(JSON.stringify({t:'r',i})); }
        else if(!MP.on){ applyRing(i,MP.id,0,false); }
        r.m.visible=false;r.got=true;
      }
    }
  }

  /* 远程玩家插值 */
  for(const [,p] of MP.players){
    if(!p.has||!p.tgt)continue;
    const k=1-Math.exp(-10*dt);
    p.g.position.x+=(p.tgt.x-p.g.position.x)*k;
    p.g.position.z+=(p.tgt.z-p.g.position.z)*k;
    const wy=p.tgt.sw?p.tgt.y-1.45:p.tgt.y-1.62;
    p.g.position.y+=(wy-p.g.position.y)*k;
    let dy=p.tgt.yaw-p.g.rotation.y;
    dy=Math.atan2(Math.sin(dy),Math.cos(dy));
    p.g.rotation.y+=dy*k;
    p.g.children[0].position.y=0.95+(p.tgt.sw?0.35:0)+Math.sin(t*2+p.g.position.x)*0.03;
    p.g.children[1].position.y=p.g.children[0].position.y+0.83;
  }

  /* 更衣室灯光闪烁 */
  if(started){
    lockFlick-=dt;
    if(lockFlick<=0){
      lockFlick=0.08+Math.random()*3.5;
      if(Math.random()<0.55){
        lockLight.intensity=3+Math.random()*17;
        lockStrip.material.color.setScalar(0.3+Math.random()*0.7);
        if(Math.random()<0.4)sfx.buzz();
        setTimeout(()=>{if(!black){lockLight.intensity=20;lockStrip.material.color.setScalar(1);}},90+Math.random()*160);
      }
    }
    dripT-=dt;
    if(dripT<=0){dripT=1.6+Math.random()*4.5;
      if(Math.hypot(P.x-38,P.z+9)<14)sfx.drip();}
    kidSqueakT-=dt;
    if(kidSqueakT<=0){kidSqueakT=8+Math.random()*10;
      if(Math.hypot(P.x-12,P.z-21)<13)sfx.squeak();}
    boilClankT-=dt;
    if(boilClankT<=0){boilClankT=5+Math.random()*7;
      if(Math.hypot(P.x+59,P.z+7)<14){sfx.clank();if(Math.random()<0.5)sfx.thud();}}
    roomSteamT-=dt;
    if(roomSteamT<=0){roomSteamT=8+Math.random()*9;
      if(Math.hypot(P.x-39.6,P.z-8.6)<9||Math.hypot(P.x+59,P.z+7)<10)sfx.steam();}
    ambientT-=dt;
    if(ambientT<=0){ambientT=35+Math.random()*40;
      const ev=Math.random();
      if(ev<0.4)sfx.thud();
      else if(ev<0.7)flickerAll(0.7);
      else sfx.drone(0.045,2.5);
    }
  }

  /* 人影 */
  if(figure.userData.on){
    const el=performance.now()-figure.userData.t0;
    const m=figure.userData.mat;
    if(el<500)m.opacity=el/500;
    else if(el>figure.userData.dur-500)m.opacity=Math.max(0,(figure.userData.dur-el)/500);
    else m.opacity=1;
    if(el>figure.userData.dur){figure.visible=false;figure.userData.on=false;}
    if(controlsOn&&Math.hypot(P.x-figure.position.x,P.z-figure.position.z)<7){
      figure.visible=false;figure.userData.on=false;sfx.whoosh();}
  }
  if(figArmed&&controlsOn&&P.x<-31&&P.x>-60&&!figure.userData.on){
    figArmed=false;showFigure(Math.max(P.x-16,-66),0,3.0);
  }
  if(figHallArmed&&controlsOn&&!figure.userData.on&&Math.abs(P.x)<20&&P.z<0){
    figHallArmed=false;showFigure(P.x>0?-12:12,-11,2.4);
  }

  if(isTouch&&!started)$('rotate').classList.toggle('ar',innerHeight>innerWidth);

  /* 自适应画质采样 */
  Q.acc+=dt;Q.n++;
  if(Q.acc>=1.5){
    Q.fps=Q.n/Q.acc;Q.acc=0;Q.n=0;
    if(Q.cool>0)Q.cool--;
    else if(Q.fps<42&&Q.tier<3){applyTier(Q.tier+1);Q.cool=2;}
    else if(Q.fps>57&&Q.tier>Q.start){Q.good++;if(Q.good>=3){applyTier(Q.tier-1);Q.cool=2;Q.good=0;}}
    else Q.good=0;
  }

  if(Q.grainEvery&&grainF++%Q.grainEvery===0)jitterGrain();
  if(!window.__NORENDER)renderer.render(scene,camera);
}
renderer.setAnimationLoop(tick);

/* ================= 开始 ================= */
function showCard(){
  $('card').style.opacity=1;
  setTimeout(()=>$('card').style.opacity=0,3800);
}
function startGame(){
  if(started)return;
  initAudio();try{AC&&AC.resume();}catch(_){}
  MP.name=($('nameInput').value.trim()||('泳客-'+String(1+Math.floor(Math.random()*99)).padStart(2,'0'))).slice(0,8);
  mpConnect();
  started=true;startTime=performance.now();introT=0;introFrom=null;
  $('title').classList.add('hide');
  $('hud').style.display='block';
  updWho();
  if(!isTouch)lockPointer();
  setTimeout(()=>showMsg('……好安静。只有水声。',4000),1900);
  setTimeout(()=>{if(taken.size===0)showMsg('水面、儿童池和走廊里，好像浮着彩色的环。',4200);},26000);
}
function skipIntro(){introT=1;introFrom=null;controlsOn=true;showCard();}
$('startBtn').addEventListener('click',startGame);
if(demo){$('title').classList.add('hide');}
window.__DBG={
  P,camera,MP,taken,rings,ringDefs,renderer,scene,THREE,Q,keys,tick,
  POOL,KID,SAUNA,BOIL,COR,LOCK,DOORS,RINGS_TOTAL,
  layoutFloor,groundAt,canStand,zoneAt,interacts,tryInteract,poolEdgeInfo,startGame,skipIntro,
  steamBursts,lights:roomLights,rooms:{kids:KID,sauna:SAUNA,boiler:BOIL},
  get state(){return {started,controlsOn,paused,ended,doorOpen,zone:zoneAt(P.x,P.z)};},
  get doorOpen(){return doorOpen;},get controlsOn(){return controlsOn;},get started(){return started;}
};

