import { tiers, passiveDefs } from './catalog.mjs'
import { q, dist, event, random } from './world.mjs'

const statNames = ['attack','defense','maxHp','speed','pickup']
function stat(index,n) {
  switch(index) {
    case 0: return q(1+n*0.2)
    case 1: return q(0.75*n/(n+4))
    case 2: return 205+n*24
    case 3: return q(3+2*n/(n+4))
    case 4: return q(88+150*n/(n+5))
  }
}

export function updateStats(s) {
  const p=s.player
  for(let i=0;i<5;i++) p[statNames[i]]=stat(i,s.passives[i])
}
function label(i,n) {
  const value=stat(i,n)
  return ['공격 ×'+value, '피해 감소 '+q(value*100)+'%', '최대 체력 '+value,
    '초당 '+q(value*30)+' 이동','흡수 반경 '+value][i]
}
function card(s,id,slots) {
  if(id>=10) {
    const i=id-10, from=s.passives[i]
    return {id,name:passiveDefs[i].name,kind:'패시브',from,to:from+1,
      before:label(i,from),after:label(i,from+1)+(i===2?' · 즉시 24 회복':''),warning:''}
  }
  const row=tiers[s.weapon][id],from=s.skills[id]
  return {id,name:row[0],kind:from?'진화':'신규 획득',from,to:from+1,
    before:from?`${from}단계 · ${row[from]}`:'0단계 · 미보유',
    after:`${from+1}단계 · ${from?'기존 효과에 추가 · ':''}${row[from+1]}`,
    warning:!from && slots===7?'마지막 칸입니다. 선택하지 않은 두 계열은 이번 판에 얻을 수 없습니다.':''}
}

export function deal(s) {
  const slots=s.skills.filter(Boolean).length
  const pool=[]
  for(let id=0;id<10;id++) {
    if(s.skills[id]<3 && (s.skills[id] || slots<8)) pool.push(id)
  }
  const count=pool.length
  pool.push(10,11,12,13,14)
  const ids=[]
  if(count) ids.push(pool.splice(random(s,count),1)[0])
  while(ids.length<3) ids.push(pool.splice(random(s,pool.length),1)[0])
  if(count) {
    const i=random(s,3)
    ;[ids[i],ids[0]]=[ids[0],ids[i]]
  }
  s.cards=ids.map(id=>card(s,id,slots))
  s.phase='choice'
}

export function choose(s,index) {
  if(s?.phase!=='choice' || !Number.isInteger(index) || index<0 || index>2) throw new RangeError('선택 불가')
  const {id,name}=s.cards[index]
  s.events=[]
  if(id<10) {
    s.skills[id]++
    s.ready[id]=0
    if(s.weapon===0 && id===4) s.player.lastDamage=s.ticks
  } else {
    s.passives[id-10]++
    const oldMax=s.player.maxHp
    updateStats(s)
    s.player.hp=q(s.player.hp+s.player.maxHp-oldMax)
  }
  event(s,'choose',s.player,name)
  if(--s.pending) deal(s)
  else {
    s.phase='playing'
    s.cards=[]
  }
  return s
}

export function requirement(level) {
  return level<=8 ? 3*level+4 : 28+(level-8)*4
}

export function collect(s) {
  const p=s.player
  s.drops=s.drops.filter(d=>{
    if(dist(p,d)>p.pickup) return true
    if(d.kind==='heal') {
      if(p.hp>=p.maxHp) return true
      p.hp=Math.min(p.maxHp,q(p.hp+d.value))
    } else s.xp+=d.value
    return false
  })
  while(s.xp>=s.xpNext) {
    s.xp-=s.xpNext
    s.level++
    s.pending++
    s.xpNext=requirement(s.level)
  }
  if(s.pending) {
    event(s,'level',p,'등불 성장')
    deal(s)
  }
}
