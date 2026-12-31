import {actor} from './art.mjs'
import {bossDefs} from '../shared/engine.mjs'
import {prefs} from './tide.mjs'

export const clock=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')
const tau=Math.PI*2
const tile=document.createElement('canvas')
tile.width=tile.height=192
const water=tile.getContext('2d')
let random=394
const noise=()=>((random=Math.imul(random,1664525)+1013904223>>>0)/4294967296)
for(let y=0;y<192;y+=4)for(let x=0;x<192;x+=4){
 water.fillStyle=['#11344c','#11344c','#14354e','#12364e','#10344b'][Math.floor(noise()*5)]
 water.fillRect(x,y,4,4)
}
for(let i=0;i<160;i++){
 const x=Math.floor(noise()*186),y=Math.floor(noise()*182)
 water.fillStyle=i%5?'#173e54':'#22526a'
 water.fillRect(x,y,Math.ceil(noise()*10),2)
 water.fillRect(x+5,y-2,3,2)
 if(i%14===0){water.fillStyle='#0d2c42';water.fillRect(x,y+3,10,3);water.fillRect(x+3,y+1,3,7)}
}
// Drowned village roofs, open tide channels and foam. The seabed never blocks travel.
for(let i=0;i<4;i++){
 const x=18+Math.floor(noise()*128),y=19+Math.floor(noise()*135)
 for(let j=0;j<6;j++){
   water.fillStyle=['#103048','#0e2e46','#163c52'][j%3]
   water.fillRect(x+j*3,y+j*2,27-j*2,4)
 }
 water.fillStyle='#194259';water.fillRect(x+2,y+1,4,2)
 water.fillStyle='#0b283f';water.fillRect(x+5,y-2,3,6)
}
for(let j=0;j<7;j++){
 const x=Math.floor(noise()*131),y=Math.floor(noise()*172)
 for(let i=0;i<17;i++){
   water.fillStyle=i%4?'#19495e':'#296b7a'
   water.fillRect(x+i*3,y+Math.round(4*Math.sin(i*.31)),3,i%4?2:1)
 }
}
const lamp=water.createRadialGradient(96,96,2,96,96,94)
lamp.addColorStop(0,'#ffaf4c4f');lamp.addColorStop(.4,'#f49a3425');lamp.addColorStop(1,'#ffb64200')
const pool=document.createElement('canvas')
pool.width=pool.height=192
const light=pool.getContext('2d')
light.fillStyle=lamp;light.fillRect(0,0,192,192)
const ramp=['#ffbb39','#59f6e1','#7abcff','#bf98ff','#fc9349','#67f5a4','#f7e87a','#d897ff','#94eaff','#ff9d79']
function floorTile(c,t){
 const {x,y,w,h,kind}=t
 c.fillStyle='#0b1d33';c.fillRect(x-3,y-3,w+6,h+8)
 c.fillStyle='#32576b';c.fillRect(x,y,w,h-4)
 if(kind==='pier'){
   for(let j=0;j<h;j+=9){
     c.fillStyle='#865344';c.fillRect(x,y+j,w,7)
     c.fillStyle='#c5835d';c.fillRect(x+1,y+j,w-1,2)
     c.fillStyle='#442939';c.fillRect(x+4,y+j+2,2,2);c.fillRect(x+w-6,y+j+2,2,2)
   }
 }else{
   c.fillStyle='#608397';c.fillRect(x,y,w,4)
   for(let i=0;i<w-4;i+=14){
     c.fillStyle='#263d56';c.fillRect(x+i,y+h-12,12,10)
     c.fillStyle=kind==='wall'?'#ff8452':'#478189'
     c.fillRect(x+i,y+3,10,i%3?5:12)
   }
   if(kind==='ruin'){
     c.fillStyle='#1d2945';c.fillRect(x+w/2-10,y+7,20,25)
     c.fillStyle='#feb042';c.fillRect(x+w/2-4,y+11,8,10)
     c.fillStyle='#fff7ae';c.fillRect(x+w/2-2,y+12,4,6)
   }
 }
}
function buoy(c,x,y,t){
 const bob=Math.round(Math.sin(t*.004+y)*1.6)
 c.fillStyle='#4788a1';c.fillRect(x-10,y+4,18,1);c.fillRect(x-5,y+6,13,1)
 y+=bob
 c.fillStyle='#101329';c.fillRect(x-5,y-5,11,10);c.fillRect(x-3,y-12,7,9)
 c.fillStyle='#ff7841';c.fillRect(x-4,y-4,9,4)
 c.fillStyle='#ffe8a7';c.fillRect(x-4,y,9,2);c.fillRect(x-1,y-10,3,4)
 c.fillStyle='#fff2a888'
 for(let i=0;i<4;i++)c.fillRect(x-4+(i+bob)%4,y+8+i*3,7-i,1)
}
function effect(c,f){
 const {kind,shape,x,y,r,x2,y2,angle:a,arc:b,hostile,warning}=f
 const color=kind==='heal'?'#8bff95':kind==='shield'?'#9ca8ff':warning?'#ffb743':hostile?'#ff4a66':ramp[f.skill]||'#7bfdeb'
 const k=f.ttl/f.duration
 if(f.job==='mine'||f.job==='fire'||f.job==='meteor'||f.job==='bomb'){
   c.fillStyle=color
   for(let i=0;i<7;i++)c.fillRect(x+(i-3)*r/5,y+6-((i*17+f.ttl)%18),3,7)
 }
 c.save();c.strokeStyle=c.fillStyle=color
 c.lineWidth=warning||kind==='siege'?3:2
 c.beginPath()
 if(shape==='line'){
   c.moveTo(x,y);c.lineTo(x2,y2)
   c.lineWidth=Math.max(2,r*2);c.lineCap='round'
   c.globalAlpha=warning?.24:hostile?.65:.23;c.stroke()
   c.lineWidth=2
 }else if(shape==='triangle'){
   c.moveTo(x,y);c.lineTo(x2,y2);c.lineTo(f.x3,f.y3);c.closePath()
 }else if(shape==='arc'){
   c.moveTo(x,y);c.arc(x,y,r,a-b/2,a+b/2);c.closePath()
 }else if(shape==='ring'&&b){
   c.arc(x,y,r,a+b/2,a+tau-b/2)
   c.lineWidth=kind==='siege'?9:3
 }else c.arc(x,y,r,0,tau)
 if(shape!=='line'&&shape!=='ring'){
   c.globalAlpha=hostile?.17:.04+.12*prefs.light/100;c.fill()
 }
 c.globalAlpha=hostile?.97:.46+prefs.light/200
 if(warning){c.setLineDash([8,4]);c.lineDashOffset=-Math.floor(k*24)}
 c.stroke()
 if(shape==='arc'&&!hostile){
   c.beginPath()
   c.lineWidth=4;c.globalAlpha*=.8
   c.arc(x,y,r-3,a-b/2,a+b/2)
   c.stroke()
 }
 if(shape==='circle'&&warning){
   c.setLineDash([]);c.beginPath();c.arc(x,y,r*k,0,tau);c.stroke()
 }
 if(!hostile&&prefs.light>25&&r>14&&shape!=='line'){
   c.fillStyle='#fffbcc'
   for(let j=0;j<5;j++){
     const ang=a+(shape==='arc'?(j-2)*b/5:j*tau/5)
     c.fillRect(Math.round(x+r*Math.cos(ang)*k),Math.round(y+r*Math.sin(ang)*k),3,3)
   }
 }
 c.restore()
}
function edge(c,angle,radius,color){
 const x=Math.cos(angle),y=Math.sin(angle),d=Math.min(165/Math.abs(x),radius/Math.abs(y))
 c.save();c.translate(x*d,y*d);c.rotate(angle)
 c.fillStyle=color;c.beginPath();c.moveTo(7,0);c.lineTo(-6,-6);c.lineTo(-3,0);c.lineTo(-6,6);c.fill();c.restore()
}
export function scene(c,s,t,stick,flash){
 const W=360,H=c.canvas.height/2,p=s.player
 c.setTransform(2,0,0,2,0,0);c.imageSmoothingEnabled=false
 const shake=flash*prefs.shake*.075
 const cx=Math.round(W/2-p.x+shake*Math.sin(t)),cy=Math.round(H/2-p.y+shake*Math.cos(t))
 c.save()
 c.translate(cx,cy)
 for(let x=Math.floor(-cx/192)*192;x<W-cx;x+=192)
 for(let y=Math.floor(-cy/192)*192;y<H-cy;y+=192)c.drawImage(tile,x,y)
 for(let i=0;i<36;i++){
   const x=Math.floor((Math.sin(t*.002+i)*6+i*83-p.x%360+360)%360)
   const y=Math.floor((i*91-p.y%H+H)%H)
   c.fillStyle=i%5?'#255973':'#358294';c.fillRect(x-cx,y-cy,i%6+1,2)
 }
 for(const item of s.terrain){
   const {x,y,w,h}=item
   if(x+w+32<-cx||y+h+32<-cy||x>W-cx+32||y>H-cy+32)continue
   c.fillStyle='#225269';c.fillRect(x-5,y-5,w+10,h+12)
   for(let i=0;i<w;i+=6){
     const wave=Math.round(2*Math.sin(t*.002+i))
     c.fillStyle=i%5?'#398c95':'#72b4b4';c.fillRect(x+i,y+h+7+wave,4,2)
   }
   floorTile(c,item)
   if(item.kind==='pier'||item.kind==='ruin'){
     c.drawImage(pool,x+w/2-56,y-45,112,112)
     for(const a of [x,x+w-7]){
       c.fillStyle='#152239';c.fillRect(a,y-5,8,12);c.fillRect(a-2,y-7,12,3)
       c.fillStyle='#ff7739';c.fillRect(a+1,y-4,6,7)
       c.fillStyle='#fff898';c.fillRect(a+2,y-4,3,5)
     }
   }
   if(item.kind==='rock'){
     for(let j=1;j<=3;j++){
       c.fillStyle='#77424a';c.fillRect(x+8*j,y+10,3,j*5)
       c.fillStyle='#f47c60';c.fillRect(x+8*j,y+7,3,5);c.fillRect(x+8*j-2,y+10,7,2)
     }
   }
 }
 for(let i=0;i<8;i++){
   const x=(i*127+440-p.x%440)%440-40
   const y=(i*181+(H+64)-p.y%(H+64))%(H+64)-32
   if(Math.abs(x-180)>58||Math.abs(y-H/2)>80)buoy(c,x-cx,y-cy,t)
 }
 c.drawImage(pool,Math.round(p.x)-96,Math.round(p.y)-96)
 for(const d of s.drops){
   const x=Math.round(d.x),y=Math.round(d.y)
   c.fillStyle='#091c35';c.fillRect(x-4,y-4,8,8)
   c.fillStyle=d.kind==='heal'?'#ff5263':'#37eecd';c.fillRect(x-3,y-3,6,6)
   c.fillStyle='#eeffcf';c.fillRect(x-2,y-2,2,2)
   if(d.kind==='heal'){c.fillRect(x-6,y-1,12,2);c.fillRect(x-1,y-6,2,12)}
 }
 for(const f of s.effects)if(!f.hostile)effect(c,f)
 function foe(e,boss=false){
   const x=Math.round(e.x),y=Math.round(e.y)
   if(Math.abs(x-p.x)>180+e.r||Math.abs(y-p.y)>H/2+e.r){
     if(boss||e.action==='warn'||e.action==='attack')edge(c,e.angle+Math.PI,H/2-101,'#ff7a58')
     return
   }
   c.fillStyle='#06152ca1';c.fillRect(x-e.r,y+e.r-3,2*e.r,6)
   if(e.shield||e.action==='stun'||e.weak||e.burn){
     c.strokeStyle=e.shield?'#99cfef':e.action==='stun'?'#73eaff':e.weak?'#dc9efa':'#ff9d3f'
     c.lineWidth=2;c.beginPath();c.arc(x,y,e.r+1,0,tau);c.stroke()
   }
   c.globalAlpha=e.action==='hide'?.18:1
   const pulse=e.action==='warn'?Math.sin(t*.04)*3:0
   actor(c,boss?24+e.type:e.type,x,y-2,Math.round(2.8*e.r+pulse),t,e.action==='move',Math.cos(e.angle)>0)
   c.globalAlpha=1
   if(e.action==='guard'||e.type===4){
     c.beginPath();c.strokeStyle='#75dff2';c.lineWidth=3;c.arc(x,y,e.r+2,e.angle-1.1,e.angle+1.1);c.stroke()
   }
   if(e.action==='warn'){
     c.fillStyle='#ffbd58';c.fillRect(x-2,y-e.r-12,4,6);c.fillRect(x-2,y-e.r-5,4,2)
   }
   if(e.hp<e.maxHp&&!boss){c.fillStyle='#280f28';c.fillRect(x-9,y+e.r+1,18,2);c.fillStyle='#ff7860';c.fillRect(x-9,y+e.r+1,18*e.hp/e.maxHp,2)}
 }
 for(const e of s.enemies)foe(e)
 if(s.boss)foe(s.boss,true)
 for(const f of s.effects)if(f.hostile){
   effect(c,f)
   if(f.warning&&(Math.abs(f.x-p.x)>176||Math.abs(f.y-p.y)>H/2-65))edge(c,Math.atan2(f.y-p.y,f.x-p.x),H/2-92,'#ffab44')
 }
 for(const b of s.shots){
   const x=Math.round(b.x),y=Math.round(b.y),r=Math.round(b.r)
   if(b.hostile){
     if(Math.abs(x-p.x)>180||Math.abs(y-p.y)>H/2){
       if((p.x-x)*b.vx+(p.y-y)*b.vy>0)edge(c,Math.atan2(y-p.y,x-p.x),H/2-90,'#ff6377')
       continue
     }
     c.fillStyle='#5a163b';c.fillRect(x-r-1,y-r-1,r*2+2,r*2+2)
     c.fillStyle='#ff3a50';c.fillRect(x-r,y-r,r*2,r*2)
     c.fillStyle='#fff5a2';c.fillRect(x-2,y-2,4,4)
   }else{
     c.fillStyle=ramp[b.skill]||'#fbe26b';c.fillRect(x-r,y-r,r*2,r*2)
     c.fillStyle='#fffcea';c.fillRect(x-1,y-1,3,3)
   }
 }
 c.translate(Math.round(p.x),Math.round(p.y))
 if(s.nextBoss.inTicks<=300)edge(c,s.nextBoss.angle,H/2-119,'#ffdb59')
 c.strokeStyle='#58ffff';c.lineWidth=1.5;c.beginPath();c.ellipse(0,8,13,5,0,0,tau);c.stroke()
 if(p.invulnerable && p.invulnerable%6>3)c.globalAlpha=.72
 actor(c,0,0,-2,34,t,p.moving,Math.cos(p.angle)>0);c.globalAlpha=1
 c.save()
 c.rotate(p.angle)
 if(s.weapon===0){
   c.fillStyle='#e8a33e';c.fillRect(6,2,12,2);c.fillStyle='#fff1ac';c.fillRect(17,-1,2,8);c.fillRect(14,-1,4,2)
 }else if(s.weapon===1){
   c.fillStyle='#212336';c.fillRect(5,0,16,6);c.fillStyle='#ffc756';c.fillRect(10,0,11,3)
 }else{
   c.fillStyle='#ffc054';c.fillRect(9,2,6,5);c.fillRect(8,7,8,2);c.fillStyle='#fff5a8';c.fillRect(10,3,2,3)
 }
 c.restore()
 if(p.shield){c.strokeStyle='#c1faff';c.beginPath();c.arc(0,0,17,0,tau);c.stroke()}
 if(flash){c.fillStyle='#ff3a3422';c.fillRect(-180,-H/2,360,H)}
 c.restore()
 if(stick) {
   const {x,y,dx,dy}=stick
   c.beginPath();c.arc(x,y,32,0,tau);c.strokeStyle='#ddfff693';c.lineWidth=2;c.stroke()
   c.beginPath();c.arc(x+dx*.31,y+dy*.31,11,0,tau);c.fillStyle='#dafff683';c.fill()
 }
}
export function demo(c,w,t){
 c.imageSmoothingEnabled=false;c.fillStyle='#102f47';c.fillRect(0,0,152,64)
 const f=t%1800/1800
 for(let i=0;i<15;i++){c.fillStyle='#26546d';c.fillRect((i*17+Math.floor(t/180))%152,i*23%64,6,1)}
 actor(c,0,33,33,34,t,true,true)
 for(let j=-1;j<=1;j++)actor(c,j+2,111-j*j*19,32+j*19,28,t*(1-f*.15))
 c.strokeStyle='#ffcf61';c.lineWidth=3;c.beginPath()
 if(!w){c.arc(33,32,f>.5?76:65,-1.06,1.06);c.moveTo(33,32);c.lineTo(33+68*Math.cos(f*2-1),32+68*Math.sin(f*2-1))}
 if(w===1)for(let i=0;i<4;i++){const x=36+((f*4+i*.23)%1)*75;c.fillStyle=i%2?'#ffb357':'#fff7d1';c.fillRect(x,31+i%2,6,3)}
 if(w===2){c.arc(111,32,14+f*17,0,tau);for(let j=0;j<8;j++){c.fillStyle=j%2?'#ff8338':'#ffe778';c.fillRect(95+4*j,45-(t*.08+j*15)%28,4,10)}}
 c.stroke()
}
