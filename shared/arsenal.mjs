import { PI,TAU,aim,dist,delta,norm,towards,q,cos,sin,nearest,move,displace,
  fx,line,lineDistance,projectile,radial,blast,hurt,strikePlayer } from './world.mjs'

const alive = e=>e.hp>0 && e.action!=='hide'
const closest = (p,targets,r=Infinity)=>nearest(p,targets,r,alive)
const point = p=>({x:p.x,y:p.y})
const byId = (targets,id)=>targets.find(e=>e.id===id && alive(e))

function strongest(list,origin,r) {
  let best=null
  for(const e of list) if(alive(e) && dist(e,origin)<=r && (!best || e.hp>best.hp)) best=e
  return best
}

function crowd(list,origin,r) {
  let best=null, high=0
  for(const e of list) {
    if(!alive(e) || dist(e,origin)>r) continue
    let n=0
    for(const a of list) if(dist(e,a)<=61) n++
    if(n>high || (n===high && dist(origin,e)<dist(origin,best))) {
      high=n
      best=e
    }
  }
  if(!best) return null
  let x=0,y=0,n=0
  for(const a of list) if(dist(best,a)<=61) {x+=a.x;y+=a.y;n++}
  return {x:q(x/n),y:q(y/n)}
}

function ready(s,id,period) {
  if(s.ready[id]>s.ticks) return false
  s.ready[id]=s.ticks+period
  return true
}
function traveled(s,id,length) {
  s.distance[id]=q(s.distance[id]+s.player.traveled)
  if(s.distance[id]<length) return false
  s.distance[id]=q(s.distance[id]-length)
  return true
}
function beam(s,list,start,end,r,damage,id) {
  line(s,'skill',start,end,r,8,{skill:id})
  for(const e of list) if(lineDistance(start,end,e)<=r+e.r) hurt(s,e,damage,start,id)
}
function cut(s,list,a,arc,r,damage,id) {
  const p=s.player
  fx(s,id<0?'base':'skill','arc',p,r,8,{angle:a,arc,skill:id})
  for(const e of list) if(dist(p,e)<=e.r+r && Math.abs(delta(aim(p,e),a))<=arc/2) {
    if(!hurt(s,e,damage,p,id) || id!==-1 || !s.skills[5]) continue
    if(e.wound>0 && s.skills[5]>=2) {
      hurt(s,e,32,p,5)
      fx(s,'burst','ring',e,21,9,{skill:5})
      if(s.skills[5]===3) {
        for(const other of list) if(other!==e && dist(e,other)<=68) {
          other.wound=120
          line(s,'skill',e,other,2,9,{skill:5})
        }
      }
    }
    e.wound=120
    fx(s,'skill','arc',e,e.r+3,12,{angle:a,arc:PI,skill:5})
  }
}

function basic(s,list,near) {
  const p=s.player,k=s.skills
  if(!near || s.baseAt>s.ticks) return
  const a=aim(p,near)
  p.angle=a
  if(s.weapon===0) {
    if(dist(p,near)>82+near.r) return
    cut(s,list,a,3.84,82,28,-1)
    s.baseAt=s.ticks+18
    if(k[0]) cut(s,list,q(a+PI),k[0]>=2?4.014:1.92,82,20,0)
    if(k[0]===3) {
      for(const side of [-1,1]) projectile(s,towards(p,a+side*2.007,82),a,7,23,{skill:0,kind:'blade',ttl:32})
    }
  } else if(s.weapon===1) {
    projectile(s,p,a,10,16,{kind:'bullet',ttl:33})
    fx(s,'base','arc',p,22,4,{angle:a,arc:0.32})
    s.burst=(s.burst+1)%3
    s.baseAt=s.ticks+(s.burst?4:12)
  } else {
    blast(s,list,near,42,24,-1,'base',8)
    s.baseAt=s.ticks+19
    if(k[9]) fx(s,'skill','ring',near,k[9]>=2?66:42,15,{skill:9,job:'echo',target:near.id})
  }
}

function counter(s,list) {
  const p=s.player
  blast(s,list,p,78,32,4)
  p.lastDamage=s.ticks
  if(s.skills[4]>=2) p.braced=36
  p.counter=false
}

function melee(s,list,near) {
  const p=s.player,k=s.skills,t=s.ticks
  if(k[1]) {
    const r=k[1]===3?q(73-25*cos(t*TAU/90)):48
    for(let i=0;i<Math.min(2,k[1]);i++) {
      const a=q(t*0.143+i*PI),pos=towards(p,a,r)
      fx(s,'skill','line',towards(p,a-0.3,r),7,3,{skill:1,x2:pos.x,y2:pos.y,angle:a})
      for(const e of list) if(dist(e,pos)<=e.r+10 && !(e.orbitUntil>t)) {
        hurt(s,e,20,pos,1)
        e.orbitUntil=t+9
      }
    }
  }
  if(k[2] && ready(s,2,90)) {
    blast(s,list,p,60,28,2)
    if(k[2]>=2) fx(s,'skill','ring',p,96,9,{skill:2,job:'wave'})
  }
  if(k[3] && traveled(s,3,54)) {
    const start=s.trail || towards(p,p.moveAngle,-54)
    blast(s,list,start,35,19,3)
    line(s,'skill',start,p,8,16,{skill:3,job:'trail'})
    s.trail=point(p)
  }
  if(k[4]===3 && t-p.lastDamage>=120) counter(s,list)
  if(k[6] && s.ready[6]<=t) {
    let far=null
    for(const e of list) if(alive(e) && dist(p,e)<=220 && (!far || dist(p,e)>dist(p,far))) far=e
    if(far) {
      const a=aim(p,far)
      projectile(s,p,a,9,34,{kind:'blade',r:9,skill:6,reach:dist(p,far),hits:[],ttl:95})
      s.ready[6]=t+73
    }
  }
  if(k[7] && near && ready(s,7,43)) {
    projectile(s,p,p.moveAngle,8,41,{kind:'blade',skill:7,r:10,hits:[],ttl:40})
  }
  if(k[8] && ready(s,8,90)) {
    fx(s,'shield','arc',p,52,45,{skill:8,angle:p.angle,arc:k[8]>=2?4.014:1.92,job:'barrier'})
  }
  if(k[9] && s.ready[9]<=t) {
    const e=strongest(list,p,154)
    if(e) {
      s.combo=k[9]>=2 && s.duel===e.id ? Math.min(3,s.combo+1):0
      s.duel=e.id
      line(s,'skill',p,e,7,8,{skill:9})
      hurt(s,e,53,p,9)
      if(k[9]===3 && s.combo===3) blast(s,list,e,65,25,9)
      s.ready[9]=t+48-8*s.combo
    }
  }
}

function pierce(s,list,p,a) {
  const end=towards(p,a,280)
  line(s,'skill',p,end,5,9,{skill:1,angle:a})
  const path=list.filter(e=>alive(e) && lineDistance(p,end,e)<=e.r+5)
  path.sort((a,b)=>dist(p,a)-dist(p,b))
  let power=34
  for(const e of path) if(hurt(s,e,power,p,1) && s.skills[1]>=2) power=q(power*1.25)
  if(s.skills[1]===3) line(s,'skill',end,p,4,12,{skill:1,job:'return'})
}

function ricochet(s,list,near) {
  const k=s.skills[2]
  const seen=new Set()
  let current=near,origin=s.player
  for(let i=0;i<=(k>=2?3:1);i++) {
    line(s,'skill',origin,current,3,10,{skill:2})
    if(!hurt(s,current,23,origin,2)) return
    seen.add(current.id)
    const next=nearest(current,list,147,a=>alive(a) && !seen.has(a.id))
    if(!next || i===(k>=2?3:1)) break
    origin=current
    current=next
  }
  if(k===3) for(const side of [-1,1]) {
    projectile(s,current,aim(origin,current)+side*0.81,8,25,{kind:'shard',skill:2,skip:current.id})
  }
}
function mine(s,pos,small=false) {
  fx(s,'skill','ring',pos,small?15:29,small?100:270,{skill:4,job:'mine',small})
}
function turrets(s,list,near) {
  const p=s.player,k=s.skills[5],a=p.angle
  const cross=k===3 && ready(s,5,90)
  for(const side of k>=2?[-1,1]:[1]) {
    const origin=towards(p,a+side*PI/2,39)
    fx(s,'skill','circle',origin,7,2,{skill:5,angle:aim(origin,near)})
    if(s.ticks%22===0) projectile(s,origin,aim(origin,near),8,17,{kind:'bolt',skill:5})
    if(cross) {
      const end=towards(towards(p,a,172),a-side*PI/2,45)
      beam(s,list,origin,end,4,29,5)
    }
  }
}

function ranged(s,list,near) {
  const p=s.player,k=s.skills
  if(k[4] && traveled(s,4,70)) mine(s,p)
  if(!near) return
  const a=aim(p,near)
  if(k[0] && ready(s,0,42)) {
    const n=k[0]>=2?3:2
    const volley=s.serial
    for(let i=-n;i<=n;i++) projectile(s,p,a+i*0.2,8,15,{skill:0,volley,ttl:24,origin:point(p)})
  }
  if(k[1] && ready(s,1,68)) pierce(s,list,p,a)
  if(k[2] && ready(s,2,46)) ricochet(s,list,near)
  if(k[3] && ready(s,3,85)) {
    let far=near
    for(const e of list) if(alive(e) && dist(p,e)>dist(p,far) && dist(p,e)<345) far=e
    line(s,'skill',p,far,2,9,{skill:3})
    if(hurt(s,far,50,p,3) && k[3]>=2) {
      far.weak=60
      far.stored=0
      fx(s,'skill','ring',far,far.r+4,60,{skill:3,follow:far.id})
    }
  }
  if(k[5]) turrets(s,list,near)
  if(k[7] && ready(s,7,54)) {
    const spread=list.filter(alive).sort((a,b)=>dist(p,b)-dist(p,a))
    const count=Math.min(spread.length,k[7]>=2?3:1)
    for(let i=0;i<count;i++) {
      const target=spread[i]
      projectile(s,p,aim(p,target),5,29,{kind:'missile',skill:7,target:target.id,ttl:96})
    }
  }
  if(k[8] && ready(s,8,116)) {
    const center=crowd(list,p,310)
    if(center) fx(s,'skill','ring',center,48,16,{skill:8,job:'bomb'})
  }
  if(k[9] && s.ready[9]<=s.ticks) {
    for(const e of list) {
      if(!alive(e) || dist(e,p)>78 || !(dist(e,p)<e.priorRange)) continue
      const a=aim(p,e)
      fx(s,'skill','arc',p,78,8,{angle:a,arc:1.28,skill:9})
      hurt(s,e,15,p,9)
      displace(s,e,a,25)
      e.pushed=8
      e.pushAngle=a
      s.ready[9]=s.ticks+35
      break
    }
  }
}

function bolt(s,list,first) {
  let current=first,origin=s.player
  const seen=new Set()
  const n=s.skills[2]>=2?4:1
  for(let i=0;i<n;i++) {
    line(s,'skill',origin,current,5,11,{skill:2})
    hurt(s,current,i?26:53,origin,2)
    seen.add(current.id)
    const next=nearest(current,list,111,e=>alive(e) && !seen.has(e.id))
    if(!next || i===n-1) break
    origin=current
    current=next
  }
  if(s.skills[2]===3) fx(s,'skill','ring',current,36,15,{skill:2,job:'bolt'})
}

function frost(s,list) {
  const p=s.player,k=s.skills[3]
  fx(s,'skill','ring',p,84,2,{skill:3})
  for(const e of list) {
    if(dist(p,e)<=84+e.r) {
      e.slow=4
      e.chill=(e.chill||0)+1
      if(k>=2 && e.chill>=30 && e.chill%10===0) hurt(s,e,13,p,3)
    } else if(e.chill) {
      if(k===3) fx(s,'skill','line',e,12,65,{skill:3,x2:p.x,y2:p.y,job:'ice',angle:aim(e,p)})
      e.chill=0
    }
  }
}

function triangleInside(a,b,c,p) {
  const side=(u,v)=>(v.x-u.x)*(p.y-u.y)-(v.y-u.y)*(p.x-u.x)
  const x=side(a,b),y=side(b,c),z=side(c,a)
  return (x<=0 && y<=0 && z<=0) || (x>=0 && y>=0 && z>=0)
}

function pillars(s,list,center) {
  const k=s.skills[6],a=q(s.ticks/73)
  const left=towards(center,a,61),right=towards(center,a+PI,61)
  blast(s,list,left,28,31,6)
  blast(s,list,right,28,31,6)
  if(k>=2) beam(s,list,left,right,6,42,6)
  if(k===3) {
    const third=towards(center,a+PI/2,89)
    blast(s,list,third,28,31,6)
    fx(s,'skill','triangle',left,0,15,{skill:6,x2:right.x,y2:right.y,x3:third.x,y3:third.y})
    for(const e of list) if(triangleInside(left,right,third,e)) hurt(s,e,44,center,6)
  }
}
function timeField(s,list) {
  const p=s.player
  const shot=nearest(p,s.shots,360,b=>b.hostile)
  if(!shot) return
  const cluster=s.shots.filter(b=>b.hostile && dist(shot,b)<=62)
  let x=0,y=0
  for(const b of cluster) {x+=b.x;y+=b.y}
  const center={x:q(x/cluster.length),y:q(y/cluster.length)}
  fx(s,'skill','ring',center,83,65,{skill:7,job:'time'})
  s.ready[7]=s.ticks+95
}
function area(s,list,near) {
  const p=s.player,k=s.skills
  if(k[0] && traveled(s,0,18)) fx(s,'skill','circle',p,21,74,{skill:0,job:'fire'})
  if(k[1] && near && ready(s,1,106)) {
    const center=crowd(list,p,285)
    if(center) fx(s,'skill','ring',center,86,64,{skill:1,job:'vortex'})
  }
  if(k[2] && near && ready(s,2,68)) {
    const target=strongest(list,p,360)
    if(target) bolt(s,list,target)
  }
  if(k[3]) frost(s,list)
  if(k[4] && ready(s,4,180)) {
    p.shield=24
    p.shieldEnd=s.ticks+120
    fx(s,'shield','ring',p,20,120,{skill:4,job:'ward'})
  }
  if(k[6] && near && ready(s,6,86)) pillars(s,list,near)
  if(k[7] && s.ticks>=s.ready[7]) timeField(s,list)
  if(k[8] && near && ready(s,8,122)) {
    const center=crowd(list,p,320)
    if(center) fx(s,'skill','ring',center,63,19,{skill:8,job:'meteor'})
  }
}

export function attack(s,list) {
  const near=closest(s.player,list,335)
  basic(s,list,near)
  if(s.weapon===0) melee(s,list,near)
  if(s.weapon===1) ranged(s,list,near)
  if(s.weapon===2) area(s,list,near)
}

export function reactions(s,list) {
  const p=s.player
  if(p.counter) counter(s,list)
  if(p.shieldEnd && (p.shield===0 || p.shieldEnd<=s.ticks)) {
    p.shield=0
    p.shieldEnd=0
    for(const f of s.effects) if(f.job==='ward') f.ttl=0
    if(s.skills[4]===3) blast(s,list,p,90,53,4,'burst')
  }
  if(s.weapon===1 && s.skills[9]>=2) {
    for(const e of list) {
      if(!e.pushed || !alive(e)) continue
      const other=nearest(e,list,e.r+18,a=>a!==e && alive(a) && dist(a,e)<=a.r+e.r)
      if(!other) continue
      e.pushed=0
      hurt(s,e,25,other,9)
      hurt(s,other,25,e,9)
      fx(s,'burst','ring',e,26,9,{skill:9})
      if(s.skills[9]===3) fx(s,'skill','circle',e,35,30,{skill:9,job:'curtain'})
    }
  }
}

export function onKill(s,e,list) {
  const k=s.skills
  if(s.weapon===0 && k[7]===3 && e.finalSkill===7) {
    for(const side of [-1,1]) projectile(s,e,e.cutAngle+PI/2*side,7,25,{skill:7,kind:'shard',ttl:20})
  }
  if(s.weapon!==2) return
  if(k[0]===3 && e.burn>0) {
    fx(s,'burst','circle',e,56,12,{skill:0})
    for(const other of list) if(alive(other) && dist(e,other)<=56+other.r) other.burn=90
  }
  if(k[5]) fx(s,'skill','ring',e,26,10,{skill:5,job:'bloom',petal:0})
}
