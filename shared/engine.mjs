import { PI,q,aim,dist,cos,sin,norm,random,fx,event,drop,landscape,move,towards,blocked } from './world.mjs'
import { updateStats,requirement,deal,collect,choose } from './growth.mjs'
import { enemyDefs,bossDefs } from './catalog.mjs'
import { spawn,schedule,retire,foes,hazards } from './foes.mjs'
import { attack,reactions,onKill } from './arsenal.mjs'
import { ailments,fields,shots } from './fields.mjs'

export { choose }
export { weapons,skillsByWeapon,passiveDefs,enemyDefs,bossDefs } from './catalog.mjs'

function integer(n,low,high) {
  if(!Number.isSafeInteger(n) || n<low || n>high) throw new RangeError('잘못된 전투 입력')
  return n
}

export function createRun(options) {
  if(!options || typeof options!=='object' || Array.isArray(options)) throw new RangeError('잘못된 출격 정보')
  const seed=integer(options.seed,0,4294967295)
  const weapon=integer(options.weapon,0,2)
  const tickets=integer(options.tickets,0,8)
  const level=1+tickets,fieldTicks=tickets*450
  const s={
    seed,weapon,tickets,phase:'playing',ticks:0,fieldTicks,score:0,gold:0,
    level,xp:0,xpNext:requirement(level),pending:tickets,cards:[],
    skills:Array(10).fill(0),passives:Array(5).fill(0),kills:0,bossKills:0,lastHit:'',
    player:{x:0,y:0,r:9,angle:0,moveAngle:0,moving:false,traveled:0,hp:0,
      shield:0,invulnerable:0,lastDamage:0,braced:0,counter:false},
    enemies:[],boss:null,nextBoss:{type:1,inTicks:5400-fieldTicks,angle:0},
    shots:[],drops:[],terrain:[],effects:[],events:[],rng:seed,serial:1000000,
    ready:Array(10).fill(0),distance:Array(10).fill(0),baseAt:0,burst:0,
    spawnAt:fieldTicks+29,spawnIndex:0
  }
  updateStats(s)
  s.player.hp=s.player.maxHp
  s.nextBoss.angle=q(random(s,8)*PI/4)
  landscape(s)
  if(tickets) deal(s)
  return s
}

function travel(s,x,y) {
  const p=s.player
  if(p.invulnerable>0) p.invulnerable--
  if(p.braced>0) p.braced--
  const start={x:p.x,y:p.y}
  if(x || y) {
    const scale=p.speed/Math.max(100,norm(x,y))
    move(s,p,x*scale,y*scale)
    p.moveAngle=aim(start,p)
  }
  p.traveled=dist(start,p)
  p.moving=p.traveled>0
  s.terrain=s.terrain.filter(t=>t.kind!=='wall' || --t.ttl>0)
  landscape(s)
}

function reap(s,list) {
  for(const e of list) {
    if(e.hp>0) continue
    const boss=e===s.boss
    s.kills++
    const name=boss?bossDefs[e.type-1].name:enemyDefs[e.type-1].name
    event(s,'kill',e,name)
    fx(s,'burst','ring',e,e.r+9,9)
    onKill(s,e,list)
    if(boss) {
      s.bossKills++
      drop(s,e,'xp',s.xpNext)
      drop(s,towards(e,0,14),'heal',55)
      retire(s,e.id)
      s.boss=null
    } else {
      drop(s,e,'xp',e.value??(e.type>=5?2:1))
      if(e.type===8) {
        for(let i=0;i<2;i++) {
          const pos=towards(e,i*PI,19)
          if(dist(pos,s.player)<37 || blocked(s,{...pos,r:6})) {
            Object.assign(pos,towards(s.player,s.player.moveAngle+PI/2+i*PI,52))
          }
          spawn(s,1,pos,{r:6,hp:12,maxHp:12,speed:1.5,wait:15,action:'rest'})
        }
      }
    }
  }
  s.enemies=s.enemies.filter(e=>e.hp>0 && dist(e,s.player)<510)
  if(s.drops.length>340) {
    // Keep the closest pickups when a player has abandoned a long trail.
    s.drops.sort((a,b)=>dist(s.player,a)-dist(s.player,b))
    s.drops.length=340
  }
}

export function step(s,x,y) {
  if(s?.phase!=='playing') throw new RangeError('전투 정지 중')
  integer(x,-100,100)
  integer(y,-100,100)
  s.events=[]
  s.ticks++
  s.fieldTicks=s.ticks+450*s.tickets
  s.score=Math.floor(s.ticks/30)
  s.gold=Math.floor(s.ticks/300)
  travel(s,x,y)
  schedule(s)
  const list=s.boss?[...s.enemies,s.boss]:s.enemies.slice()
  fields(s,list)
  hazards(s)
  s.effects=s.effects.filter(f=>f.ttl>0)
  ailments(s,list)
  attack(s,list)
  foes(s,list)
  shots(s,list)
  reactions(s,list)
  reap(s,list)
  if(s.player.hp<=0) {
    s.phase='dead'
    event(s,'death',s.player,s.lastHit)
  } else collect(s)
  return s
}

export function replay(options,log) {
  const s=createRun(options)
  if(!Array.isArray(log)) throw new RangeError('잘못된 전투 기록')
  for(const tuple of log) {
    if(!Array.isArray(tuple) || tuple.length!==3) throw new RangeError('잘못된 전투 기록')
    const [count,x,y]=tuple
    integer(count,0,Number.MAX_SAFE_INTEGER-s.ticks)
    if(count===0) {
      if(y!==0) throw new RangeError('잘못된 카드 입력')
      choose(s,x)
    } else {
      for(let i=0;i<count;i++) step(s,x,y)
    }
  }
  return s
}
