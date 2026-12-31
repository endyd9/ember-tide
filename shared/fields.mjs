import {PI,TAU,aim,towards,dist,delta,q,nearest,displace,fx,line,lineDistance,
  hurt,blast,projectile,radial,blocked,strikePlayer,cos,sin} from './world.mjs'
import {enemyDefs} from './catalog.mjs'

const end=f=>({x:f.x2,y:f.y2})
const inside=(f,e)=>dist(f,e)<=f.r+e.r
const live=e=>e.hp>0 && e.action!=='hide'

export function ailments(s,list) {
  for(const e of list) {
    if(e.wound>0 && --e.wound%20===0) hurt(s,e,4,e,5)
    if(e.burn>0) {
      if(e.burn%15===0) hurt(s,e,10,e,0)
      if(e.burn%10===0) fx(s,'skill','circle',e,7,7,{skill:0})
      if(e.hp>0) e.burn--
    }
    if(e.weak>0 && --e.weak===0 && s.skills[3]===3) blast(s,list,e,51,q(e.stored*0.35),3,'burst')
    if(e.frozen===1 && s.skills[6]===3 && s.weapon===1) radial(s,e,6,6,19,6)
    if(e.iceStacks && e.thawAt<=s.ticks) e.iceStacks=0
  }
}

function meleeField(s,list,f) {
  const p=s.player,k=s.skills
  switch(f.job) {
    case 'wave':
      if(!f.ttl) {
        blast(s,list,f,96,22,2)
        if(k[2]===3) for(const e of list) if(inside(f,e)) displace(s,e,aim(f,e),35)
      }
      break
    case 'trail':
      if(f.ttl===8 && k[3]>=2) {
        line(s,'skill',end(f),f,12,8,{skill:3})
        for(const e of list) if(lineDistance(f,end(f),e)<=12+e.r) hurt(s,e,22,f,3)
      }
      if(!f.ttl && k[3]===3) {
        fx(s,'skill','ring',f,82,8,{skill:3})
        for(const e of list) if(dist(e,f)<=82) displace(s,e,aim(e,f),Math.min(31,dist(e,f)))
      }
      break
    case 'barrier':
      f.x=p.x
      f.y=p.y
      f.angle=p.angle
      break
  }
}

function rangedField(s,list,f) {
  const k=s.skills
  switch(f.job) {
    case 'return':
      if(!f.ttl) {
        line(s,'skill',f,end(f),5,9,{skill:1})
        const path=list.filter(e=>live(e) && lineDistance(f,end(f),e)<=e.r+5)
        path.sort((a,b)=>dist(f,a)-dist(f,b))
        let damage=34
        for(const e of path) if(hurt(s,e,damage,f,1)) damage=q(damage*1.25)
      }
      break
    case 'mine':
      if(list.some(e=>live(e) && inside(f,e))) {
        f.ttl=0
        blast(s,list,f,f.small?31:57,f.small?22:44,4,'burst')
        if(f.small) break
        if(k[4]>=2) fx(s,'skill','circle',f,57,90,{skill:4,job:'slow'})
        if(k[4]===3) for(let i=0;i<2;i++)
          fx(s,'skill','ring',towards(f,i*PI,74),15,100,{skill:4,job:'mine',small:true})
      }
      break
    case 'slow':
      for(const e of list) if(inside(f,e)) e.slow=5
      break
    case 'bomb':
      if(f.ttl) break
      blast(s,list,f,f.r,48,8,'burst')
      if(k[8]>=2) {
        if(!f.outer) for(let i=0;i<4;i++) {
          fx(s,'skill','ring',towards(f,i*PI/2,68),36,7+i*5,{skill:8,outer:true,
            job:'bomb',center:{x:f.x,y:f.y},last:i===3})
        }
        if(f.last && k[8]===3) for(let i=0;i<4;i++)
          line(s,'skill',towards(f.center,i*PI/2,68),f.center,13,16,{skill:8,job:'flame'})
      }
      break
    case 'flame': {
      const next=towards(f,f.angle,4.25)
      f.x=next.x
      f.y=next.y
      if(f.ttl%4===0) blast(s,list,f,21,12,8)
      break
    }
    case 'curtain':
      if(f.ttl%5===0) for(let i=-1;i<=1;i++) projectile(s,f,f.angle+i*0.3,6,9,{skill:9,ttl:12})
      break
  }
}

function areaField(s,list,f) {
  const k=s.skills
  switch(f.job) {
    case 'fire':
      for(const e of list) if(inside(f,e)) {
        if(!(e.fireUntil>s.ticks)) {
          hurt(s,e,12,f,0)
          e.fireUntil=s.ticks+10
        }
        if(k[0]>=2) e.burn=90
      }
      break
    case 'vortex':
      f.angle=q(f.angle+0.13)
      for(const e of list) if(inside(f,e)) {
        if(!f.ttl && k[1]===3) displace(s,e,aim(f,e),50)
        else displace(s,e,aim(e,f),Math.min(dist(e,f),2.25))
        if(k[1]>=2 && f.ttl%10===0 && dist(f,e)<=43+e.r) hurt(s,e,19,f,1)
      }
      break
    case 'bolt':
      if(!f.ttl) blast(s,list,f,36,44,2,'burst')
      break
    case 'ice':
      for(const e of list) if(lineDistance(f,end(f),e)<=12+e.r) e.slow=10
      break
    case 'ward':
      f.x=s.player.x
      f.y=s.player.y
      break
    case 'bloom':
      if(!f.ttl) {
        blast(s,list,f,26,22,5)
        if(k[5]>=2 && f.petal<3) {
          const root=f.root || {x:f.x,y:f.y}
          fx(s,'skill','ring',towards(root,f.petal*TAU/3,35),26,6,
            {skill:5,job:'bloom',petal:f.petal+1,root})
        } else if(k[5]===3) radial(s,f,8,5,16,5)
      }
      break
    case 'time':
      if(k[7]>=2) for(const e of list) if(inside(f,e)) e.slow=3
      if(k[7]===3 && !f.ttl) s.shots=s.shots.filter(b=>!b.hostile || !inside(f,b))
      break
    case 'meteor':
      if(!f.ttl) {
        blast(s,list,f,63,68,8,'burst')
        if(k[8]>=2) {
          for(let i=0;i<6;i++) fx(s,'skill','ring',towards(f,i*TAU/6,69),25,12,{skill:8,job:'fragment'})
          if(k[8]===3) fx(s,'skill','ring',f,69,22,{skill:8,job:'rim'})
        }
      }
      break
    case 'fragment':
      if(!f.ttl) blast(s,list,f,25,28,8,'burst')
      break
    case 'rim':
      if(!f.ttl) {
        fx(s,'burst','ring',f,69,11,{skill:8})
        for(const e of list) if(Math.abs(dist(e,f)-69)<=e.r+16) hurt(s,e,42,f,8)
      }
      break
    case 'echo':
      if(!f.ttl) {
        blast(s,list,f,f.r,24,9)
        if(k[9]===3) fx(s,'skill','ring',f,f.r,14,{skill:9,job:'follow',target:f.target})
      }
      break
    case 'follow': {
      const target=list.find(e=>e.id===f.target && live(e))
      if(target) {f.x=target.x;f.y=target.y}
      if(!f.ttl) blast(s,list,f,f.r,24,9)
      break
    }
  }
}

export function fields(s,list) {
  const run=[meleeField,rangedField,areaField][s.weapon]
  // Newly scheduled effects start their timers on the next tick.
  const n=s.effects.length
  for(let i=0;i<n;i++) {
    const f=s.effects[i]
    f.ttl--
    if(f.job) run(s,list,f)
    if(f.follow) {
      const target=list.find(e=>e.id===f.follow)
      if(target) {f.x=target.x;f.y=target.y}
      else f.ttl=0
    }
  }
}

function intercept(s,b,list,barrier) {
  const p=s.player
  if(!barrier || dist(p,b)>barrier.r+b.r || Math.abs(delta(aim(p,b),barrier.angle))>barrier.arc/2) return false
  fx(s,'shield','circle',b,12,6,{skill:8})
  if(s.skills[8]===3) {
    const target=nearest(b,list,380,live)
    projectile(s,b,target?aim(b,target):aim(b,p)+PI,8,b.damage*2,{kind:'bolt',skill:8})
  }
  return true
}

function chill(s,e) {
  if(!s.skills[6] || !live(e)) return
  e.slow=45
  fx(s,'skill','ring',e,e.r+2,6,{skill:6})
  if(s.skills[6]<2 || e.frozen>0 || e.frostLock>s.ticks) return
  e.iceStacks=(e.iceStacks||0)+1
  e.thawAt=s.ticks+45
  if(e.iceStacks>=3) {
    e.frozen=e===s.boss?5:18
    e.iceStacks=0
    e.frostLock=s.ticks+(e===s.boss?105:40)
    fx(s,'skill','circle',e,e.r+5,e.frozen,{skill:6,follow:e.id})
  }
}

function impact(s,list,b,e) {
  const p=s.player,k=s.skills
  const origin={x:q(b.x-b.vx),y:q(b.y-b.vy)}
  if(!hurt(s,e,b.damage,origin,b.skill)) return true
  fx(s,'hit','circle',b,6,4,{skill:b.skill})
  if(s.weapon===1) {
    if(b.skill===-1) chill(s,e)
    if(b.volley!==undefined && k[0]===3 && dist(b.origin,e)<=80) {
      if(e.volley!==b.volley) {e.volley=b.volley;e.pellets=0}
      if(++e.pellets===2) for(let i=-2;i<=2;i++) {
        projectile(s,e,aim(b.origin,e)+i*0.27,7,13,{kind:'shard',skill:0,skip:e.id,ttl:16})
      }
    }
  } else if(s.weapon===0) {
    if(b.skill===7) e.cutAngle=b.angle
    if(b.skill===6 || (b.skill===7 && k[7]>=2 && b.kind==='blade')) {
      b.hits.push(e.id)
      return false
    }
  }
  return true
}

function steer(s,list,b) {
  if(b.kind==='missile' && !b.hostile) {
    let target=list.find(e=>e.id===b.target && live(e))
    if(!target && s.skills[7]===3) {
      target=nearest(b,list,365,live)
      if(target) {
        b.target=target.id
        b.boost=true
      }
    }
    if(!target) return false
    b.angle=aim(b,target)
    const speed=b.boost?10:5
    b.vx=q(cos(b.angle)*speed)
    b.vy=q(sin(b.angle)*speed)
  }
  if(!b.hostile && b.skill===6 && s.weapon===0 && b.returning) {
    b.angle=aim(b,s.player)
    b.vx=q(cos(b.angle)*11)
    b.vy=q(sin(b.angle)*11)
  }
  return true
}

export function shots(s,list) {
  const p=s.player
  const barrier=s.effects.find(f=>f.job==='barrier' && f.ttl>0)
  const zones=s.effects.filter(f=>f.job==='time' && f.ttl>0)
  const n=s.shots.length
  for(let i=0;i<n;i++) {
    const b=s.shots[i]
    b.ttl??=105
    b.skill??=-1
    b.damage??=12
    b.angle??=q(Math.atan2(b.vy,b.vx))
    if(!steer(s,list,b)) {b.ttl=0;continue}
    const factor=b.hostile && zones.some(f=>inside(f,b))?0.35:1
    const start={x:b.x,y:b.y}
    b.x=q(b.x+b.vx*factor)
    b.y=q(b.y+b.vy*factor)
    b.ttl--
    if(b.hostile) {
      if(intercept(s,b,list,barrier)) b.ttl=0
      else if(lineDistance(start,b,p)<=p.r+b.r) {
        strikePlayer(s,b.damage,b.name || '적의 포탄',b)
        b.ttl=0
      } else if(blocked(s,b)) b.ttl=0
      continue
    }
    for(const e of list) {
      if(!live(e) || b.skip===e.id || b.hits?.includes(e.id)) continue
      if(lineDistance(start,b,e)<=e.r+b.r && impact(s,list,b,e)) {
        b.ttl=0
        break
      }
    }
    if(b.skill===6 && s.weapon===0) {
      if(b.returning && dist(p,b)<=12) {
        b.ttl=0
        if(s.skills[6]===3) blast(s,list,p,65,35,6)
      } else if(!b.returning && (b.reach-=9)<=0 && s.skills[6]>=2) {
        b.hits=[]
        b.returning=true
      }
    }
  }
  s.shots=s.shots.filter(b=>b.ttl>0)
}
