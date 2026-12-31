import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arena, tick, pick, enemy, play, distance, clone} from './arena.mjs';

const intervals=[0,1800,3600,5400,9000,12600,16200];
function advance(s,x=0,y=0) {
  while (s.phase==='choice') pick(s,0);
  tick(s,x,y);
}

test('E08: 24 introductions, mixed waves, approach room, terrain and escalation',()=>{
  const s=arena(1);
  const first=new Map();
  const history=[];
  const seen=new Set();
  const landmarks=new Set();
  const warnings=new Set();
  let telegraphed=0;
  const pressure=[];
  let wave=0;
  let overlap=null;
  let spaces=0;
  let hazards=0;
  for (let i=0;i<32410;i++) {
    s.player.hp=s.player.maxHp=100000;
    const theta=i/75;
    advance(s,Math.round(Math.cos(theta)*100),Math.round(Math.sin(theta)*100));
    if (s.fieldTicks>=intervals[wave+1]) wave++;
    history[wave]??=new Set();
    for (const rect of s.terrain) {
      if (rect.kind!=='wall') landmarks.add(rect.kind);
      assert.ok(rect.w>0 && rect.h>0);
    }
    for (const e of s.enemies) {
      if (!seen.has(e.id)) {
        seen.add(e.id);
        if (!first.has(e.type)) first.set(e.type,s.fieldTicks);
        if (distance(e,s.player)<e.r+s.player.r) {
          if (telegraphed<i) overlap??={type:e.type,t:s.fieldTicks};
        }
      }
      history[wave].add(e.type);
    }
    for (const e of s.effects) {
      if (e.warning && distance(e,s.player)<s.player.r+e.r) telegraphed=i+1;
      if (e.kind==='warning' && (Math.abs(e.x-s.player.x)>=175 || Math.abs(e.y-s.player.y)>=315))
        warnings.add(e.id);
    }
    if (s.fieldTicks>=16200) {
      if (s.fieldTicks%300===0) {
        const hp=s.enemies.filter(e=>e.type===1).map(e=>e.maxHp);
        pressure.push({time:s.fieldTicks,density:s.enemies.length,
          hp:hp.length?Math.max(...hp):0,shots:s.shots.filter(b=>b.hostile).length});
      }
      if (s.effects.some(e=>e.hostile && e.warning)) hazards++;
      if (s.fieldTicks%60===0) {
        const routes=Array.from({length:16},(_,j)=>({
          x:s.player.x+Math.cos(j*Math.PI/8)*36,y:s.player.y+Math.sin(j*Math.PI/8)*36}));
        if (routes.some(p=>s.enemies.every(e=>distance(e,p)>e.r+s.player.r)
            && s.shots.every(b=>!b.hostile || distance(b,p)>b.r+s.player.r))) spaces++;
      }
    }
  }
  console.log('first encounters',Object.fromEntries(first),'late wave samples',pressure,
    'offscreen warnings',warnings.size,'clear route samples',spaces,'overlap',overlap);
  for (let i=1;i<=24;i++) {
    const bucket=Math.floor((i-1)/4);
    assert.ok(first.get(i)>=intervals[bucket] && first.get(i)<intervals[bucket+1],
      'type '+i+' first at '+first.get(i));
  }
  for (let wave=1;wave<=6;wave++) assert.ok([...history[wave]].some(type=>type<=wave*4));
  assert.ok(landmarks.size>0 && warnings.size>0 && spaces>0 && hazards>0);
  assert.equal(overlap,null);
  const early=pressure.slice(0,18),late=pressure.slice(-18);
  const mean=(rows,k)=>rows.reduce((acc,v)=>acc+v[k],0)/rows.length;
  assert.ok(mean(late,'density')>=mean(early,'density'));
  assert.ok(Math.max(...late.map(e=>e.hp))>Math.max(...early.map(e=>e.hp)));
  assert.ok(mean(late,'shots')>=mean(early,'shots'));
  assert.ok(pressure.some((e,i)=>i && pressure[i-1].density>e.density));
});

function creature(type,{x=120,y=0,team=[],n=240,action='move',input=()=>[0,0]}={}) {
  const s=arena(0);
  const unit=enemy(type,x,y,100000,type);
  unit.action=action;
  s.enemies=[unit,...team];
  const frames=[];
  for (let i=0;i<n;i++) {
    advance(s,...input(i));
    const e=s.enemies.find(a=>a.id===unit.id);
    frames.push({i,e:clone(e??null),p:clone(s.player),
      allies:clone(s.enemies.filter(a=>a.id!==unit.id)),
      fx:clone(s.effects),shots:clone(s.shots.filter(b=>b.hostile)),terrain:clone(s.terrain)});
    if (!e) break;
  }
  return frames;
}
const acts=(frames,kind)=>frames.some(f=>f.e?.action===kind);
const mark=(frames,kind)=>frames.some(f=>f.fx.some(e=>e.kind===kind));
const moved=frames=>frames.some(f=>f.e && distance(f.e,frames[0].e)>1);
const shots=frames=>Math.max(...frames.map(f=>f.shots.length));
const approach=frames=>frames.at(-1).e && distance(frames.at(-1).e,frames.at(-1).p)<distance(frames[0].e,frames[0].p);
const warning=frames=>frames.findIndex(f=>f.e?.action==='warn' || f.fx.some(e=>e.kind==='warning' && e.hostile));
const telegraph=frames=>{
  const at=warning(frames);
  assert.ok(at>=0,'missing warning');
  assert.ok(frames.slice(at+1).some(f=>f.e?.action==='attack' || f.fx.some(e=>e.kind==='danger') || f.shots.length || !f.e),'follow-through');
};
const friends=()=>[enemy(54,95,15),enemy(55,100,-15)];
const checks=[
  ['straight pursuit',{},f=>assert.ok(approach(f) && Math.abs(f[10].e.y)<1)],
  ['flanking pack',{team:[enemy(55,115,12,100000,2)]},f=>assert.ok(f.some(a=>Math.abs(a.e.y)>5))],
  ['crouch then leap',{},telegraph],
  ['guard facing',{x:44},f=>assert.ok(acts(f,'guard'))],
  ['intercept moving player',{input:i=>[0,i<45?50:0]},f=>{
    telegraph(f);
    assert.ok(f.some(a=>a.e?.action==='attack' && a.e.y>0));
  }],
  ['standoff single shot',{},f=>{
    assert.ok(shots(f)>=1 && f.at(-1).e.x>20);
    assert.equal(f.find(a=>a.shots.length).shots.length,1);
  }],
  ['hazardous trail',{},f=>assert.ok(moved(f) && mark(f,'danger'))],
  ['split on death',{x:36,n:15},()=> {
    const s=arena();
    s.enemies=[enemy(1,36,0,1,8)];
    assert.ok(play(s,75,()=>s.kills===1));
    const children=s.enemies.filter(e=>e.type===1 && e.r<8 && distance(e,s.player)<90);
    console.log('split',children.map(e=>[e.type,e.r]));
    assert.equal(children.length,2);
    assert.ok(children.every(e=>distance(e,s.player)>0));
  }],
  ['delayed front mine',{input:i=>[0,i<20?50:0]},telegraph],
  ['heals wounded ally',{team:[{...enemy(54,100,20),hp:100}]},f=>{
    assert.ok(f.some(a=>a.allies.some(e=>e.id===900054 && e.hp>100)));
  }],
  ['curved approach',{},f=>assert.ok(approach(f) && f.some(a=>Math.abs(a.e.y)>6))],
  ['proximity explosion',{x:26},f=>{telegraph(f);assert.ok(f.some(a=>!a.e));}],
  ['fan volley',{},f=>assert.ok(f.some(a=>new Set(a.shots.map(s=>s.vy)).size>=3))],
  ['burrow then warning',{},f=>{
    const hidden=f.findIndex(a=>a.e.action==='hide');
    assert.ok(hidden>=0);
    telegraph(f.slice(hidden+1));
  }],
  ['ally shield',{team:friends()},f=>assert.ok(mark(f,'shield'))],
  ['distant pull',{},f=>assert.ok(f.some(a=>a.p.x>1))],
  ['paired link',{team:[enemy(55,120,60,100000,17)]},f=>assert.ok(mark(f,'link'))],
  ['telegraphed return',{},f=>{
    telegraph(f);
    const min=Math.min(...f.map(a=>a.e.x));
    assert.ok(f.slice(f.findIndex(a=>a.e.x===min)+1).some(a=>a.e.x>min+10));
  }],
  ['halt and summon',{},f=>assert.ok(f.some(a=>a.allies.some(e=>e.type<19) && a.e.action!=='move'))],
  ['temporary wall',{n:360},f=>{
    const wall=f.findIndex(a=>a.terrain.some(r=>r.kind==='wall'));
    assert.ok(wall>=0);
    assert.ok(f.slice(wall+1).some(a=>a.terrain.every(r=>r.kind!=='wall')));
  }],
  ['inward spiral',{},f=>assert.ok(approach(f) && f.some(a=>Math.abs(a.e.y)>10))],
  ['vanish, side warning and ambush',{},f=>{
    const i=f.findIndex(a=>a.e.action==='hide');
    assert.ok(i>=0);
    telegraph(f.slice(i+1));
  }],
  ['rotating escape gap',{n:320},f=>{
    const rings=f.filter(a=>a.shots.length>=6);
    assert.ok(rings.length>1);
    assert.ok(new Set(rings.map(a=>Math.atan2(a.shots.at(-1).vy,a.shots.at(-1).vx))).size>1);
  }],
  ['group acceleration',{team:friends()},f=>{
    const control=creature(1,{team:friends()});
    assert.ok(f.some((a,i)=>a.allies.slice(0,2).every((e,j)=>e.x<control[i].allies[j].x-1)));
  }]
];

for (const [index,[name,options,check]] of checks.entries()) {
  test('E08 '+(index+1)+' '+name,()=>{
    const frames=creature(index+1,options);
    console.log(index+1,name,[...new Set(frames.map(f=>f.e?.action))],warning(frames),shots(frames));
    check(frames);
  });
}

test('E08: shield guards front and exposes back. Lone linker and distant bomber stay inactive',()=>{
  function damage(angle) {
    const s=arena();
    s.enemies=[{...enemy(1,35,0,100000,4),action:'guard',angle}];
    play(s,20);
    return 100000-s.enemies[0].hp;
  }
  assert.ok(damage(Math.PI)<damage(0));
  const lone=arena();
  lone.enemies=[enemy(1,125,0,100000,17)];
  play(lone,90,()=>{
    lone.enemies=lone.enemies.filter(e=>e.id===900001);
    assert.ok(lone.effects.every(e=>e.kind!=='link'));
  });
  assert.ok(!mark(creature(12,{x:250,n:45}),'danger'));
});

const bossPeriod=5400;
function at(fieldTicks) {
  const s=arena(1);
  s.ticks=s.fieldTicks=fieldTicks;
  s.score=Math.floor(s.ticks/30);
  s.gold=Math.floor(s.ticks/300);
  return s;
}

function arrival(n) {
  const s=at(n*bossPeriod-302);
  const type=(n-1)%3+1;
  play(s,1);
  assert.equal(s.nextBoss.inTicks,301);
  play(s,1);
  assert.equal(s.nextBoss.inTicks,300);
  assert.equal(s.nextBoss.type,type);
  const angle=s.nextBoss.angle;
  play(s,299);
  assert.equal(s.boss,null);
  assert.equal(s.nextBoss.inTicks,1);
  advance(s);
  assert.equal(s.fieldTicks,n*bossPeriod);
  s.player.hp=s.player.maxHp=100000;
  assert.equal(s.boss.type,type);
  assert.equal(s.boss.cycle,Math.ceil(n/3));
  assert.equal(s.boss.phase,1);
  assert.match(s.boss.name,/[가-힣]/);
  assert.ok(s.boss.hp>0 && s.boss.hp<=s.boss.maxHp);
  assert.ok(Math.cos(angle)*(s.boss.x-s.player.x)+Math.sin(angle)*(s.boss.y-s.player.y)>0);
  return s;
}

test('E09 E10: six arrivals and harder second cycle',()=>{
  for (let n=1;n<=3;n++) {
    const first=arrival(n);
    const second=arrival(n+3);
    assert.ok(second.boss.maxHp>=first.boss.maxHp);
    assert.equal(second.nextBoss.inTicks,bossPeriod);
  }
});

test('E10 E11: defeat rewards, reduced pressure, fixed schedule and continuing growth',()=>{
  const s=arrival(1);
  const {boss,level,bossKills,kills,weapon}=s;
  s.enemies=[];
  s.drops=[];
  boss.hp=1;
  boss.x=40;
  boss.y=0;
  assert.ok(play(s,120,()=>s.boss===null));
  assert.equal(s.bossKills,bossKills+1);
  assert.equal(s.kills,kills+1);
  assert.ok(s.drops.some(d=>d.kind==='xp') || s.xp || s.pending);
  assert.ok(s.drops.some(d=>d.kind==='heal'));
  assert.equal(s.nextBoss.inTicks,10800-s.fieldTicks);
  assert.equal(s.score,Math.floor(s.ticks/30));
  assert.equal(s.gold,Math.floor(s.ticks/300));
  play(s,50);
  assert.equal(s.weapon,weapon);
  assert.ok(s.level>=level);
  const withBoss=arrival(1);
  const without=clone(withBoss);
  without.boss=null;
  function arrivals(state) {
    const ids=new Set();
    state.enemies=[];
    play(state,600,()=>{
      state.player.hp=state.player.maxHp=100000;
      for (const unit of state.enemies) ids.add(unit.id);
    });
    return ids.size;
  }
  const pressured=arrivals(withBoss),normal=arrivals(without);
  assert.ok(withBoss.boss && pressured>0 && pressured<normal,'enemy arrivals '+pressured+' vs '+normal);
});

test('E10: previous boss exits without rewards on exact replacement tick',()=>{
  const s=arrival(1);
  s.ticks=s.fieldTicks=10799;
  s.nextBoss.inTicks=1;
  s.enemies=[];
  s.drops=[];
  const {bossKills,kills,xp}=s;
  tick(s);
  assert.equal(s.boss.type,2);
  assert.deepEqual([s.bossKills,s.kills,s.xp,s.drops.length],[bossKills,kills,xp,0]);
});

function pattern(type,phase,cycle=1) {
  const s=arrival(type+3*(cycle-1));
  const boss=s.boss;
  boss.hp=boss.maxHp=1000000;
  if (phase===2) boss.hp=420000;
  const samples=[];
  // Control the telegraph lane in world space and sample each charge separately.
  s.player.x=s.player.y=0;
  s.terrain=[];
  s.enemies=[];
  play(s,720,()=>{
    s.player.hp=s.player.maxHp=100000;
    if (type===1) {
      s.terrain=[];
      s.player.x=s.player.y=0;
      s.enemies=[];
    }
    const {action,x,y,angle}=s.boss;
    samples.push({action,x,y,angle,phase:s.boss.phase,
      rings:clone(s.effects.filter(e=>e.kind==='siege' && e.shape==='ring')),
      linked:s.effects.some(e=>e.kind==='link'),warning:s.effects.some(e=>e.hostile && e.kind==='warning'),
      enemies:s.enemies.length});
  });
  assert.equal(s.boss.phase,phase);
  console.log(type,phase,cycle,[...new Set(samples.map(a=>a.action))],
    samples.filter(a=>a.linked).length,samples.filter(a=>a.rings.length).length);
  return samples;
}

for (let cycle=1;cycle<=2;cycle++) {
  test('E09 pursuit telegraph, straight charge, rest and new heading / '+cycle,()=>{
    for (const phase of [1,2]) {
      const f=pattern(1,phase,cycle);
      const charge=f.findIndex(a=>a.action==='attack');
      assert.ok(charge>0 && f.slice(0,charge).some(a=>a.warning));
      const rest=f.findIndex((a,i)=>i>charge && (a.action==='rest'||a.action==='stun'));
      assert.ok(rest>charge);
      const directions=f.filter(a=>a.action==='attack').map(a=>a.angle);
      if (phase===2) assert.ok(directions.some(theta=>Math.cos(theta-directions[0])<0.99));
      const next=f.findIndex((a,i)=>i>charge && a.action!=='attack');
      const line=f.slice(charge,next);
      const start=line[0],end=line.at(-1);
      assert.ok(distance(start,end)>10);
      for (const p of line) {
        const cross=(end.x-start.x)*(p.y-start.y)-(end.y-start.y)*(p.x-start.x);
        assert.ok(Math.abs(cross)/distance(start,end)<3);
      }
    }
  });
  test('E09 siege shrink, navigable aperture and slow rotation / '+cycle,()=>{
    for (const phase of [1,2]) {
      const groups=new Map();
      for (const f of pattern(2,phase,cycle)) for (const r of f.rings) {
        assert.ok(r.arc>0 && r.arc<2*Math.PI);
        if (!groups.has(r.id)) groups.set(r.id,[]);
        groups.get(r.id).push(r);
      }
      const rings=[...groups.values()].sort((a,b)=>b.length-a.length)[0];
      assert.ok(rings && rings[0].r>rings.at(-1).r);
      if (phase===2) {
        assert.ok(Math.abs(Math.sin(rings[0].angle-rings.at(-1).angle))>0.01);
        for (let i=1;i<rings.length;i++) assert.ok(Math.abs(Math.sin(rings[i].angle-rings[i-1].angle))<0.2);
      }
    }
  });
  test('E09 command links, exposure after break and warning alternation / '+cycle,()=>{
    for (const phase of [1,2]) {
      const f=pattern(3,phase,cycle);
      assert.ok(f.some(a=>a.linked && a.enemies>0));
      if (phase===2) {
        const link=f.findIndex(a=>a.linked);
        const warning=f.findIndex((a,i)=>i>link && a.action==='warn' && a.warning);
        assert.ok(warning>link && f.slice(warning+1).some(a=>a.action==='link' && a.linked));
      }
    }
    const s=arrival(3+3*(cycle-1));
    assert.ok(play(s,400,()=>s.boss.action==='link' && s.effects.some(e=>e.kind==='link')));
    function damage(breakLinks) {
      const a=clone(s);
      if (breakLinks) a.enemies=[];
      const hp=a.boss.hp;
      a.shots=[];
      a.boss.x=48;
      a.boss.y=0;
      play(a,80,()=>{
        if (breakLinks) a.enemies=[];
        a.boss.x=48;
        a.boss.y=0;
        return a.boss.hp<hp;
      });
      return hp-a.boss.hp;
    }
    const linked=damage(false);
    const exposed=damage(true);
    console.log('command damage',linked,exposed);
    assert.ok(linked>=0 && exposed>linked);
  });
}

test('E09: control build keeps boss mobile and contributes against it',()=>{
  for (const [weapon,skill] of [[0,2],[1,6],[2,1]]) {
    const s=arena(weapon,skill,3);
    s.ticks=s.fieldTicks=5400;
    s.boss={...enemy(88,80,0,100000,1),cycle:1,name:'추격자',phase:1};
    const baseline=clone(s);
    baseline.skills.fill(0);
    let longest=0,streak=0,visible=false;
    play(s,480,()=>{
      streak=s.boss.action==='stun'?streak+1:0;
      longest=Math.max(longest,streak);
      if (s.effects.some(e=>e.skill===skill)) visible=true;
    });
    play(baseline,480);
    assert.ok(visible && longest<150);
    assert.ok(s.boss.hp<baseline.boss.hp || s.player.hp>baseline.player.hp ||
      distance(s.boss,baseline.boss)>1,'control benefits on boss');
  }
});
