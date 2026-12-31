export const PI = 3.141593, TAU = 6.283186
export const q = x => Math.round(x * 100000) / 100000 || 0
export const cos = a => q(Math.cos(a))
export const sin = a => q(Math.sin(a))
export const norm = (x,y) => q(Math.sqrt(x*x+y*y))
export const dist = (a,b) => norm(b.x-a.x,b.y-a.y)
export const aim = (a,b) => q(Math.atan2(b.y-a.y,b.x-a.x))
export const towards = (a,angle,r) => ({x:q(a.x+cos(angle)*r),y:q(a.y+sin(angle)*r)})
export const delta = (a,b) => ((a-b)%TAU + TAU + PI)%TAU - PI
export const clamp = (x,min,max) => Math.max(min,Math.min(max,x))

export function random(s,limit) {
  s.rng = (Math.imul(1664525,s.rng)+1013904223) >>> 0
  return Math.floor(s.rng * limit / 4294967296)
}

export function nearest(origin, list, range = Infinity, accept = () => true) {
  let result = null
  for (const target of list) {
    const d = dist(origin,target)
    if (d <= range && (!result || d < range) && accept(target)) {
      result = target
      range = d
    }
  }
  return result
}

export function lineDistance(a,b,p) {
  const x = b.x-a.x, y = b.y-a.y
  const t = clamp(((p.x-a.x)*x + (p.y-a.y)*y)/(x*x+y*y || 1),0,1)
  return norm(p.x-a.x-t*x,p.y-a.y-t*y)
}

export function event(s,kind,p,name) {
  s.events.push({kind,x:p.x,y:p.y,name})
}

// Long-lived effects also carry their own deferred action. No function or
// object references are kept in the snapshot.
export function fx(s,kind,shape,p,r,duration,extra={}) {
  const effect = {id:s.serial++,kind,shape,x:p.x,y:p.y,r,x2:p.x,y2:p.y,
    angle:0,arc:0,ttl:duration,duration,hostile:false,warning:false,skill:-1,...extra}
  s.effects.push(effect)
  return effect
}

export function line(s,kind,a,b,r,duration,extra={}) {
  return fx(s,kind,'line',a,r,duration,{angle:aim(a,b),x2:b.x,y2:b.y,...extra})
}

export function projectile(s,p,angle,speed,damage,extra={}) {
  const shot = {id:s.serial++,kind:'bullet',x:p.x,y:p.y,r:4,angle,
    vx:q(cos(angle)*speed),vy:q(sin(angle)*speed),damage,ttl:45,
    hostile:false,skill:-1,...extra}
  s.shots.push(shot)
  return shot
}

export function drop(s,p,kind,value) {
  s.drops.push({id:s.serial++,kind,x:p.x,y:p.y,r:kind==='xp'?4:7,value})
}

function overlaps(p,t) {
  const dx = p.x-clamp(p.x,t.x,t.x+t.w)
  const dy = p.y-clamp(p.y,t.y,t.y+t.h)
  return dx*dx+dy*dy < p.r*p.r
}
export function blocked(s,p) {
  return s.terrain.some(t=>overlaps(p,t))
}

export function move(s,p,dx,dy) {
  const x=p.x,y=p.y
  p.x=q(x+dx)
  const hitX=s.terrain.find(t=>overlaps(p,t))
  if(hitX) p.x=x
  p.y=q(y+dy)
  const hitY=s.terrain.find(t=>overlaps(p,t))
  if(hitY) p.y=y
  // Slide around a blocked edge until there is clearance for the full
  // thumb vector. Keep this hint in the snapshot for mid-turn restores.
  if(p===s.player) {
    const length=norm(dx,dy)
    const t=hitX||hitY
    if(!t || !length) p.slide=null
    else {
      const horizontal=Math.abs(dx)>Math.abs(dy)
      if(!p.slide || p.slide.x!==t.x || p.slide.y!==t.y || horizontal!==p.slide.horizontal) {
        const sign=horizontal ? (y<t.y+t.h/2?-1:1) : (x<t.x+t.w/2?-1:1)
        p.slide={x:t.x,y:t.y,horizontal,sign}
      }
      const shift=length*p.slide.sign
      p.x=horizontal?x:q(x+shift)
      p.y=horizontal?q(y+shift):y
      if(blocked(s,p)) {p.x=x;p.y=y}
    }
  }
  return p.x!==x || p.y!==y
}

// One isolated landmark per cell keeps the spaces between cells navigable.
export function landscape(s) {
  const cx=Math.floor(s.player.x/320), cy=Math.floor(s.player.y/360)
  if (s.cellX===cx && s.cellY===cy) return
  s.cellX=cx
  s.cellY=cy
  const terrain=s.terrain.filter(t=>t.kind==='wall')
  for (let j=cy-1;j<=cy+1;j++) {
    for (let i=cx-1;i<=cx+1;i++) {
      const hash=(Math.imul(i,374761393)^Math.imul(j,668265263)^s.seed)>>>0
      const kind=['rock','pier','ruin'][hash%3]
      const w=kind==='pier'?30:kind==='ruin'?84:46
      const h=kind==='pier'?108:kind==='ruin'?36:50
      terrain.push({x:i*320+100+(hash>>>6)%64,y:j*360+90+(hash>>>13)%92,w,h,kind})
    }
  }
  s.terrain=terrain
}

// Boss knockback and slows never replace its attack schedule.
export function displace(s,e,angle,amount) {
  const length=e===s.boss ? amount*0.18 : amount
  const n=Math.ceil(Math.abs(length)/5)
  for(let i=0;i<n;i++) {
    if(!move(s,e,cos(angle)*length/n,sin(angle)*length/n)) break
  }
}

export function hurt(s,e,amount,origin,skill=-1) {
  if (!e || e.hp<=0 || e.action==='hide') return false
  if (e!==s.boss && e.type===4 && e.action==='guard' &&
      Math.abs(delta(e.angle,aim(e,origin)))<=1.18) {
    fx(s,'shield','arc',e,e.r+4,5,{angle:e.angle,arc:2.36})
    return false
  }
  let damage=amount*s.player.attack
  if(e===s.boss && e.type===3 && s.enemies.some(a=>a.owner===e.id && a.hp>0 && a.linked)) damage*=0.3
  if(e.weak>0) {
    damage*=1.2
    e.stored=q(e.stored+Math.min(damage,e.hp))
  }
  const absorbed=Math.min(e.shield||0,damage)
  e.shield=q((e.shield||0)-absorbed)
  e.hp=Math.max(0,q(e.hp-damage+absorbed))
  e.flash=4
  if (e.hp===0) e.finalSkill=skill
  return true
}

export function blast(s,targets,p,r,damage,skill=-1,kind='skill',ttl=7) {
  fx(s,kind,'circle',p,r,ttl,{skill})
  for(const e of targets) if(dist(e,p)<=r+e.r) hurt(s,e,damage,p,skill)
}

export function radial(s,p,count,speed,damage,skill,angle=0) {
  for(let i=0;i<count;i++) projectile(s,p,q(angle+TAU*i/count),speed,damage,{kind:'shard',ttl:18,skill})
}

export function strikePlayer(s,damage,name,source,contact=false) {
  const p=s.player
  if(p.hp<=0 || p.invulnerable>0) return
  const reflected=contact && p.shield>0 && s.weapon===2 && s.skills[4]>=2
  const loss=q(damage*(1-p.defense)*(p.braced>0?0.5:1))
  const shield=Math.min(p.shield,loss)
  p.shield=q(p.shield-shield)
  if(reflected) {
    line(s,'shield',p,source,5,8,{skill:4})
    hurt(s,source,damage*2,p,4)
  }
  p.invulnerable=18
  if(loss<=shield) return
  p.hp=Math.max(0,q(p.hp-loss+shield))
  s.lastHit=name
  p.lastDamage=s.ticks
  event(s,'hit',p,name)
  fx(s,'hit','ring',p,p.r+5,7)
  if(s.weapon===0 && s.skills[4]) p.counter=true
}
