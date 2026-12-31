import { enemyDefs,bossDefs } from './catalog.mjs'
import { PI,TAU,q,sin,cos,norm,dist,aim,towards,delta,random,nearest,clamp,
  blocked,move,displace,event,fx,line,lineDistance,projectile,strikePlayer } from './world.mjs'

const starts=[0,1800,3600,5400,9000,12600]
const health=[19,10,29,37,36,28,39,33,38,33,43,31,41,55,50,55,66,71,80,82,85,86,93,113]
const speeds=[1.12,1.7,1.05,0.89,1.23,1.12,1.53,1.36,1.13,1.09,1.6,1.67,
  1.28,1.5,1.17,1.07,1.33,1.37,1.16,1.19,1.78,1.67,1.33,1.53]
const nameOf = e => e.name || enemyDefs[e.type-1].name
const late = s => Math.max(0,s.fieldTicks-16200)/5400

function safePoint(s,origin,angle,radius,r) {
  for(let i=0;i<16;i++) {
    const pos=towards(origin,angle+i*2.4,radius)
    if(dist(pos,s.player)>r+54 && !blocked(s,{...pos,r})) return pos
  }
  return null
}

export function spawn(s,type,pos,extra={}) {
  if(s.enemies.length>=92) return null
  const scale=1+Math.min(2,s.fieldTicks/10800)+late(s)*1.35
  const maxHp=Math.ceil(health[type-1]*scale)
  const e={id:s.serial++,type,...pos,r:type===2?6:type===4?14:11,
    angle:aim(pos,s.player),hp:maxHp,maxHp,action:'move',...extra}
  s.enemies.push(e)
  fx(s,'spawn','ring',pos,e.r+6,12,{hostile:true})
  return e
}

function group(s,type,a) {
  // Introduce the first chase and flank inside the initial camera and
  // pickup radius before asking the player to leave the starting lane.
  const r=s.fieldTicks<=245 && type<=2 ? 78 : type===21?254:149+random(s,42)
  const total=type===2?3:type===17?2:1
  const first=s.enemies.length
  for(let i=0;i<total;i++) {
    const pos=safePoint(s,s.player,a+0.27*i,r,14)
    if(pos) spawn(s,type,pos,{side:i%2===0?1:-1})
  }
  if(type===17 && s.enemies.length===first+2) {
    const a=s.enemies[first],b=s.enemies[first+1]
    a.pair=b.id
    b.pair=a.id
  }
}

export function schedule(s) {
  const t=s.fieldTicks, next=s.nextBoss
  next.inTicks=5400-t%5400
  next.type=1+Math.floor(t/5400)%3
  if(next.inTicks===300) event(s,'danger',s.player,bossDefs[next.type-1].name)
  if(t%5400===0) {
    if(s.boss) retire(s,s.boss.id)
    const type=t/5400,cycle=Math.ceil(type/3),number=1+(type-1)%3
    // The warning fixes the bearing. Move farther along that same ray
    // to clear a landmark rather than rotating away from the shown arrow.
    let pos=towards(s.player,next.angle,144)
    for(let i=0;i<6 && blocked(s,{...pos,r:25});i++) {
      pos=towards(s.player,next.angle,170+i*24)
    }
    const maxHp=(1500+650*(number-1))*cycle
    s.boss={id:s.serial++,type:number,name:bossDefs[number-1].name,...pos,r:24,
      hp:maxHp,maxHp,phase:1,cycle,action:'move',angle:aim(pos,s.player),wait:35}
    next.angle=q(random(s,8)*PI/4)
    event(s,'boss',s.boss,s.boss.name)
    fx(s,'spawn','ring',pos,52,30,{hostile:true})
  }
  let band=0
  while(band+1<starts.length && t>=starts[band+1]) band++
  const elapsed=t-starts[band]
  const wave=Math.floor(elapsed/220)
  if(elapsed%220===24 && wave<4) {
    group(s,band*4+wave+1,random(s,628)/100)
    return
  }
  if(t<s.spawnAt || t<65) return
  const intensity=Math.min(8,t/1800)
  const rest=t%900>720
  const delay=Math.max(8,43-intensity*3-late(s)*3.8)
  s.spawnAt=t+Math.ceil(delay*(rest?1.85:1)*(s.boss?Math.max(1.65,2.2-late(s)*0.22):1))
  const cap=Math.min(88,22+Math.floor(intensity*5+late(s)*3))
  if(s.enemies.length>=(s.boss?Math.floor(cap/2):cap)) return
  const maxType=band*4+Math.min(4,Math.max(1,Math.floor((elapsed-24)/220)+1))
  const type=band && random(s,3)===0 ? 1+random(s,band*4) : 1+random(s,maxType)
  const angle=q(s.spawnIndex++*2.39996+random(s,70)/100)
  group(s,type,angle)
  if(!rest && !s.boss && t>16200 && random(s,10)<Math.min(6,1+late(s))) {
    group(s,1+random(s,24),angle+1.3)
  }
}

export function retire(s,id) {
  s.enemies=s.enemies.filter(e=>e.owner!==id)
  s.effects=s.effects.filter(f=>f.owner!==id && f.parent!==id)
  s.shots=s.shots.filter(b=>b.owner!==id)
}

function warn(s,e,shape,p,r,time,extra={}) {
  const f=fx(s,'warning',shape,p,r,time,{hostile:true,warning:true,owner:e.id,...extra})
  event(s,'danger',p,nameOf(e))
  return f
}
function warnLine(s,e,to,r,time) {
  warn(s,e,'line',e,r,time,{x2:to.x,y2:to.y,angle:aim(e,to)})
}
function rest(e,time) {
  e.action='rest'
  e.wait=time
}
function interval(s,base) {
  return Math.ceil(base/(1+Math.min(0.65,late(s)*0.12)))
}
function fire(s,e,a,speed=3.4,damage=12) {
  if(s.shots.length>=220 || dist(e,s.player)>390) return
  projectile(s,e,a,speed,damage,{hostile:true,ttl:120,owner:e.id,name:nameOf(e),kind:'orb'})
}
function hazard(s,e,pos,r,delay,duration,damage) {
  if(s.effects.filter(f=>f.zone).length>=7) return
  warn(s,e,'circle',pos,r,delay,{zone:true,activeTime:duration,damage,name:nameOf(e)})
}

function walk(s,e,a,speed) {
  e.angle=q(a)
  if(!move(s,e,cos(a)*speed,sin(a)*speed)) {
    const turn=a+(e.side||1)*PI/2
    move(s,e,cos(turn)*speed,sin(turn)*speed)
  }
}

// Contact units wind up before first impact. A latched attack may be dodged
// simply by leaving contact during its remaining wind-up.
function contact(s,e,damage) {
  if(e.action==='hide' || e.action==='stun' || e.hp<=0) return
  const p=s.player
  if(dist(e,p)>e.r+p.r+9) {
    e.touch=0
    return
  }
  if(!e.touch) {
    e.touch=8
    fx(s,'warning','ring',e,e.r+9,8,{warning:true,hostile:true,owner:e.id})
  } else if(--e.touch===0 && dist(e,p)<=e.r+p.r) strikePlayer(s,damage,nameOf(e),e,true)
}

function warningTarget(s,e) {
  const p=s.player
  const future=towards(p,p.moveAngle,p.moving?55:0)
  const a=aim(e,p)
  switch(e.type) {
    case 3: case 5: case 18: case 22: {
      const point=e.type===5?future:p
      e.origin={x:e.x,y:e.y}
      e.angle=aim(e,point)
      e.target=towards(e,e.angle,Math.min(dist(e,point)+(e.type===3?0:48),248))
      e.wait=e.type===3?23:30
      warnLine(s,e,e.target,e.r,e.wait)
      break
    }
    case 6: case 13: case 23:
      e.wait=26
      e.angle=a
      if(e.type===6) warnLine(s,e,towards(e,a,365),4,e.wait)
      else if(e.type===13) warn(s,e,'arc',e,255,e.wait,{angle:a,arc:1.25})
      else {
        e.angle=q(a+e.round*0.48)
        warn(s,e,'ring',e,194,e.wait,{angle:e.angle,arc:1.08})
      }
      break
    case 12: case 14:
      e.wait=e.type===12?26:31
      e.target=e.type===12?{x:e.x,y:e.y}:{x:p.x,y:p.y}
      warn(s,e,'circle',e.target,e.type===12?56:43,e.wait)
      break
    case 16:
      e.wait=28
      e.target=towards(e,a,290)
      warnLine(s,e,e.target,12,e.wait)
      break
    case 19: case 20: case 24:
      e.wait=32
      e.target=e.type===20?towards(p,p.moveAngle,82):{x:e.x,y:e.y}
      if(e.type===20) {
        const b=towards(e.target,p.moveAngle+PI/2,47)
        const c=towards(e.target,p.moveAngle-PI/2,47)
        warn(s,e,'line',b,7,32,{x2:c.x,y2:c.y})
      } else warn(s,e,'ring',e,e.type===19?42:106,32)
      break
  }
  e.action='warn'
}

function release(s,e) {
  const p=s.player
  e.round++
  switch(e.type) {
    case 3: case 5: case 18: case 22:
      e.action='attack'
      e.wait=35
      return
    case 6: fire(s,e,e.angle,4); break
    case 12:
      blastPlayer(s,e,e.target,56,22)
      e.spent=true
      e.hp=0
      break
    case 13:
      for(let i=-2;i<=2;i++) fire(s,e,e.angle+i*0.3)
      break
    case 14:
      e.x=e.target.x
      e.y=e.target.y
      blastPlayer(s,e,e,43,18)
      break
    case 16:
      line(s,'danger',e,e.target,12,8,{hostile:true})
      if(lineDistance(e,e.target,p)<=12+p.r) displace(s,p,aim(p,e),38)
      break
    case 19:
      summon(s,e,2)
      break
    case 20: {
      const vertical=Math.abs(cos(e.wallAngle))>0.7
      const w=vertical?14:94,h=vertical?94:14
      const wall={kind:'wall',x:q(e.target.x-w/2),y:q(e.target.y-h/2),w,h,ttl:120}
      if(!s.terrain.some(t=>t.kind==='wall' || (Math.abs(t.x-wall.x)<110 && Math.abs(t.y-wall.y)<130))
          && dist(e.target,p)>63) s.terrain.push(wall)
      break
    }
    case 23:
      for(let i=2;i<=14;i++) fire(s,e,e.angle+i*TAU/16,2.55)
      break
    case 24:
      for(const ally of s.enemies) if(ally!==e && dist(e,ally)<106) {
        ally.haste=75
        line(s,'link',e,ally,2,14,{hostile:true})
      }
      break
  }
  rest(e,interval(s,52))
}

function blastPlayer(s,e,p,r,damage) {
  fx(s,'danger','circle',p,r,9,{hostile:true})
  if(dist(p,s.player)<=r+s.player.r) strikePlayer(s,damage,nameOf(e),e)
}

function summon(s,e,count) {
  for(let i=0;i<count;i++) {
    const pos=safePoint(s,e,i*TAU/count+e.angle,42,9)
    if(pos) spawn(s,1,pos,{r:7,hp:16,maxHp:16})
  }
}

function dash(s,e,speed) {
  const d=dist(e,e.target)
  const a=aim(e,e.target)
  e.angle=a
  const length=Math.min(d,speed)
  const x=e.x,y=e.y
  const moved=move(s,e,cos(a)*length,sin(a)*length)
  if(lineDistance({x,y},e,s.player)<=e.r+s.player.r) strikePlayer(s,21,nameOf(e),e,true)
  return !moved || d<=speed || e.wait<=0
}

function support(s,e,heal) {
  const ally=nearest(e,s.enemies,140,a=>a!==e && a.hp>0 && (heal?a.hp<a.maxHp:!a.shield))
  if(!ally) return
  if(heal) ally.hp=Math.min(ally.maxHp,q(ally.hp+18))
  else {
    ally.shield=22
    ally.protection=95
  }
  line(s,heal?'heal':'shield',e,ally,3,18,{hostile:true})
  fx(s,heal?'heal':'shield','ring',ally,ally.r+4,22,{hostile:true})
  e.action=heal?'heal':'guard'
  e.wait=23
  e.cooldown=interval(s,100)
}

function linkPair(s,e) {
  let mate=s.enemies.find(a=>a.id===e.pair && a.hp>0)
  if(!mate && !e.pair) {
    mate=nearest(e,s.enemies,220,a=>a.type===17 && a!==e && !a.pair)
    if(mate) {e.pair=mate.id;mate.pair=e.id}
  }
  if(!mate || dist(e,mate)>240) return
  e.action='link'
  if(e.id<mate.id) {
    if(e.age<=24) line(s,'warning',e,mate,3,2,{hostile:true,warning:true,owner:e.id})
    else {
      line(s,'link',e,mate,3,2,{hostile:true,owner:e.id})
      if(lineDistance(e,mate,s.player)<s.player.r+3) strikePlayer(s,14,nameOf(e),e)
    }
  }
}

function enemyTurn(s,e) {
  const p=s.player, d=dist(e,p), a=aim(e,p)
  if(e.type===17 && e.pair==null && !e.solo) {
    const mate=s.enemies.find(other=>other!==e && other.type===17 && other.pair==null)
    if(!mate) {
      const pos=safePoint(s,e,a+PI/2,54,11)
      if(pos) {
        const other=spawn(s,17,pos,{pair:e.id,side:-e.side})
        if(other) e.pair=other.id
      }
    }
    e.solo=true
  }
  const speed=(e.speed??speeds[e.type-1])*(e.haste>0?1.65:1)*(e.slow>0?0.48:1)
  if(e.wait>0) e.wait--
  if(e.cooldown>0) e.cooldown--
  if(e.haste>0) e.haste--
  if(e.protection>0 && --e.protection===0) e.shield=0
  if(e.action==='warn') {
    if(!e.wait) release(s,e)
    return
  }
  if(e.action==='attack') {
    if(dash(s,e,8*(e.slow>0?0.6:1))) {
      if(e.type===18 && !e.returning) {
        e.target=e.origin
        e.returning=true
        e.wait=35
      } else {
        e.returning=false
        rest(e,interval(s,54))
      }
    }
    return
  }
  if(e.action==='hide') {
    if(e.type===14) {
      e.x=q(e.x+clamp(p.x-e.x,-3,3))
      e.y=q(e.y+clamp(p.y-e.y,-3,3))
    }
    if(!e.wait) {
      if(e.type===22) {
        const pos=safePoint(s,p,p.moveAngle+e.side*PI/2,134,e.r)
        if(pos) Object.assign(e,pos)
      }
      warningTarget(s,e)
    }
    return
  }
  if(e.wait) return
  e.action='move'
  const ready=!e.cooldown && d<288
  let angle=a, velocity=speed
  switch(e.type) {
    case 2: angle+=e.side*clamp(d/145,0,1)*0.85; break
    case 3: case 5: case 12: case 18:
      if(ready && d<=({3:120,5:204,12:68,18:209})[e.type]) {
        warningTarget(s,e)
        return
      }
      break
    case 4:
      if(e.age%125<78) {
        e.action='guard'
        e.angle=q(e.angle+clamp(delta(a,e.angle),-0.023,0.023))
        move(s,e,cos(e.angle)*speed,sin(e.angle)*speed)
        return
      }
      break
    case 6: case 13: case 16: case 23:
      if(ready && d<224) {warningTarget(s,e);return}
      if(d<105) velocity*=-1
      else if(d<152) velocity=0
      break
    case 7:
      if(ready) {
        hazard(s,e,e,20,16,96,11)
        e.cooldown=22
      }
      break
    case 9:
      if(ready) {
        hazard(s,e,towards(p,p.moveAngle,55),38,37,7,16)
        e.cooldown=interval(s,112)
      }
      break
    case 10: case 15:
      if(ready) support(s,e,e.type===10)
      if(d<120) velocity*=0.4
      break
    case 11: angle+=e.side*(0.7+sin(e.age/42)*0.38);break
    case 14: case 22:
      if(ready) {
        e.action='hide'
        e.wait=38
        fx(s,'burst','ring',e,e.r+4,10,{hostile:true})
        return
      }
      break
    case 17:
      linkPair(s,e)
      angle+=e.side*0.39
      break
    case 19: case 20: case 24:
      if(ready && d<206) {
        e.wallAngle=p.moveAngle
        warningTarget(s,e)
        return
      }
      break
    case 21: angle+=e.side*clamp(d/135,0,1)*1.16;break
  }
  walk(s,e,angle,velocity)
}

function command(s,b) {
  b.round++
  b.action='link'
  b.wait=125
  const count=Math.min(5,1+b.cycle)
  for(let i=0;i<count;i++) {
    const pos=safePoint(s,b,b.angle+TAU*i/count,76,10)
    if(pos) spawn(s,1,pos,{owner:b.id,linked:true,hp:50*b.cycle,maxHp:50*b.cycle})
  }
}

function bossTurn(s,b) {
  const p=s.player
  b.phase=b.hp<b.maxHp/2?2:1
  const cycle=Math.min(b.cycle,8)
  const speed=b.slow>0?0.8:1
  if(b.wait>0) b.wait--
  if(b.action==='link') {
    const allies=s.enemies.filter(e=>e.owner===b.id && e.linked && e.hp>0)
    for(const e of allies) line(s,'link',b,e,3,2,{hostile:true,owner:b.id})
    if(!allies.length || !b.wait) {
      for(const e of allies) e.linked=false
      rest(b,allies.length?18:65)
    }
    return
  }
  if(b.action==='attack') {
    if(b.type===1 && dash(s,b,(8+cycle)*speed)) {
      if(b.phase===2 && !b.again) {
        b.again=true
        prepareCharge(s,b)
      } else {
        b.again=false
        rest(b,70-cycle*3)
      }
    } else if(b.type===2 && !b.wait) rest(b,58-cycle*3)
    return
  }
  if(b.wait) {
    if(b.action==='move' && dist(b,p)>108) walk(s,b,aim(b,p),0.85*speed)
    return
  }
  if(b.action==='warn') {
    if(b.type===1) {
      b.action='attack'
      b.wait=55
    } else if(b.type===2) {
      b.action='attack'
      b.wait=128-cycle*4
      fx(s,'siege','ring',b.center,210,b.wait,{angle:b.gap,arc:b.gapSize,
        hostile:true,owner:b.id,spin:b.phase===2?0.014:0})
    } else {
      blastPlayer(s,b,b.target,57+cycle*3,26)
      rest(b,52)
    }
    return
  }
  if(b.type===1) prepareCharge(s,b)
  else if(b.type===2) {
    b.center={x:p.x,y:p.y}
    b.gap=q(b.round++*1.96+PI/2)
    b.gapSize=q(1.32-cycle*0.055)
    b.action='warn'
    b.wait=45
    warn(s,b,'ring',b.center,210,b.wait,{angle:b.gap,arc:b.gapSize})
  } else if(b.phase===2 && b.round%2) {
    b.target={x:p.x,y:p.y}
    b.action='warn'
    b.wait=50-cycle*2
    warn(s,b,'circle',p,57+cycle*3,b.wait)
    b.round++
  } else command(s,b)
}

function prepareCharge(s,b) {
  let a=aim(b,s.player)
  if(b.again && Math.abs(delta(a,b.angle))<0.35) a+=0.55
  b.angle=q(a)
  b.target=towards(b,a,Math.min(425,dist(b,s.player)+100+b.cycle*14))
  b.action='warn'
  b.wait=(b.again?46:66)-Math.min(15,b.cycle*2)
  warnLine(s,b,b.target,b.r,b.wait)
}

export function foes(s,targets) {
  const p=s.player
  for(const e of targets) {
    if(e.hp<=0) continue
    // A public snapshot may include an action without its in-flight target.
    // Restart the wind-up rather than executing an unannounced impact.
    if(e.wait==null && (e.action==='attack' || e.action==='warn')) e.action='move'
    // Compare consecutive enemy movement positions from this tick's
    // player position, so merely walking toward idle targets never repels.
    if(s.weapon===1 && s.skills[9] && e.age>0) e.priorRange=dist(e,p)
    e.age=(e.age||0)+1
    e.round??=0
    e.side??=e.id%2?1:-1
    e.wait??=0
    if(e.flash>0) e.flash--
    if(e.action==='stun') e.action=e.previousAction||'move'
    if(e===s.boss) bossTurn(s,e)
    else if(e.frozen>0) {
      e.previousAction=e.action
      e.action='stun'
    } else {
      if(e.pushed>0) {
        displace(s,e,e.pushAngle,4)
        e.pushed--
      }
      enemyTurn(s,e)
    }
    if(e.slow>0) e.slow--
    if(e.frozen>0) e.frozen--
    if(e.action!=='rest' && e.action!=='warn') contact(s,e,e===s.boss?22:11+Math.floor(e.type/4))
    if(e!==s.boss && (Math.abs(e.x-p.x)>179 || Math.abs(e.y-p.y)>319) &&
        e.action==='warn' && e.wait>0) {
      line(s,'warning',e,p,2,2,{hostile:true,warning:true,owner:e.id})
    }
  }
}

export function hazards(s) {
  const p=s.player
  for(const f of s.effects) {
    if(f.zone && f.ttl===0) {
      fx(s,'danger','circle',f,f.r,f.activeTime,{hostile:true,damage:f.damage,name:f.name,owner:f.owner})
    }
    if(f.kind==='danger' && f.damage && dist(p,f)<=p.r+f.r) strikePlayer(s,f.damage,f.name,f)
    if(f.kind==='siege') {
      f.r=q(210*f.ttl/f.duration)
      f.angle=q(f.angle+f.spin)
      if(Math.abs(dist(p,f)-f.r)<=p.r+5 && Math.abs(delta(aim(f,p),f.angle))>f.arc/2)
        strikePlayer(s,24,bossDefs[1].name,f)
    }
  }
}
