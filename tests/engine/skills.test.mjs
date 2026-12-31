import test from 'node:test';
import assert from 'node:assert/strict';
import {arena, enemy, tick, bullet, pick, distance, clone} from './arena.mjs';

const origin={x:0,y:0};
const pack=[[32,0],[56,0],[82,0],[105,12],[92,-20],[105,-24],[128,0],
  [48,20],[52,-24],[-35,0],[0,40],[0,-40],[132,22],[-65,-20]];
const trio=[[35,0],[75,0],[118,0]];
const cluster=[[35,0],[95,0],[110,15],[110,-15],[125,0]];
const spread=[[35,0],[100,50],[100,-50]];
const contact=[[12,0],[30,0],[40,12]];
const walk=(s,i)=>[i%80<40?100:-100,0];
const volley=(s,i)=>{
  if (i%10===0) {
    for (const sign of [-1,1]) {
      s.shots.push(bullet(i*10+1+sign,sign*100,0,-sign*2,0),
        bullet(i*10+4+sign,0,sign*100,0,-sign*2));
    }
  }
};
const kill=(s,i)=>{
  if (i%35===0) s.enemies.unshift(enemy(100+i,30,0,1));
};

// Only public combat arrangements and observations. Keep targets in formation
// for repeated hits. Use free movement for control, collision and tracking probes.
function observe(weapon,id,rank,{points=pack,n=240,setup,act,free=false}={}) {
  const s=arena(weapon,id,rank);
  s.enemies=points.map(([x,y],i)=>enemy(i,x,y,100000+i*5000));
  setup?.(s);
  const frames=[];
  const geometry=new Map();
  const shots=new Map();
  const hits=[];
  let base=false;
  for (let t=0;t<n;t++) {
    while (s.phase==='choice') pick(s,0);
    // Regeneration and automatic spawns would contaminate isolated trigger checks.
    s.drops=[];
    if (!free) {
      s.enemies=s.enemies.filter(e=>e.id>=900000 && e.id<900000+points.length);
      for (const e of s.enemies) {
        const point=points[e.id-900000];
        if (point) [e.x,e.y]=point;
      }
    }
    const [x,y]=act?.(s,t)??[0,0];
    const before=clone(s.enemies.slice(0,18));
    tick(s,x,y);
    const fx=s.effects.filter(e=>e.skill===id && !e.hostile && e.kind!=='base');
    const fresh=[];
    for (const e of fx) {
      if (!geometry.has(e.id)) fresh.push(e);
      geometry.set(e.id,e);
    }
    const friendly=s.shots.filter(b=>!b.hostile);
    for (const b of friendly) shots.set(b.id,b);
    if (s.effects.some(e=>e.kind==='base')) base=true;
    const targets=s.enemies.filter(e=>e.id>=900000 && e.id<900000+points.length);
    for (const e of targets) {
      const prev=before.find(a=>a.id===e.id);
      if (prev && prev.hp>e.hp) hits.push({t,index:e.id-900000,damage:prev.hp-e.hp,x:e.x,y:e.y});
    }
    frames.push({t,fx:clone(fx),fresh:clone(fresh),shots:clone(friendly),p:clone(s.player),
      targets:clone(targets),hostile:s.shots.filter(b=>b.hostile).length});
  }
  const effects=[...geometry.values()];
  return {s,frames,effects,hits,shots:[...shots.values()],base,
    max:fn=>Math.max(...frames.map(fn)),
    radius:Math.max(0,...effects.map(e=>e.r)),
    offset:Math.max(0,...frames.flatMap(f=>f.fx.map(e=>distance(e,f.p)))),
    total:hits.reduce((sum,h)=>sum+h.damage,0)};
}

const shapes=a=>new Set(a.effects.map(e=>e.shape));
const bursts=a=>a.frames.filter(f=>f.fresh.length);
const peak=a=>a.max(f=>f.fx.length);
const peakShotSpeed=a=>a.max(f=>Math.max(0,...f.shots.map(s=>Math.hypot(s.vx,s.vy))));
const projectiles=a=>a.shots.length;
const pulses=a=>bursts(a).length;
const area=a=>a.effects.some(e=>['circle','ring','arc'].includes(e.shape));
const segments=a=>a.effects.some(e=>e.shape==='line');
const spreadCount=a=>new Set(a.hits.map(h=>h.index)).size;
const knock=a=>a.frames.some(f=>f.targets.some(e=>e.x>pack[e.id-900000]?.[0]+1));
const more=(a,b,metric)=>assert.ok(metric(b)>metric(a),metric.name+' '+metric(a)+' -> '+metric(b));
const changed=a=>[peak(a),pulses(a),projectiles(a),a.radius,a.offset,a.total,peakShotSpeed(a)];
const evolving=(a,b)=>assert.ok([peak,pulses,projectiles,a=>a.radius,a=>a.offset,spreadCount,a=>a.total]
  .some(metric=>metric(b)>metric(a)),'expected increased reach, interaction, count or damage');

function row(weapon,id,name,arrangement,check) {
  test('E0'+(weapon+5)+' '+id+' '+name+' / isolated tiers 1,2,3',()=>{
    const stages=[1,2,3].map(tier=>observe(weapon,id,tier,arrangement));
    console.log(name,stages.map(a=>[a.effects.length,[...shapes(a)].join('/'),peak(a),
      projectiles(a),a.hits.length,Math.round(a.total),Math.round(a.radius)]));
    for (const a of stages) {
      assert.ok(a.base || (weapon===1 && a.shots.some(b=>b.kind==='bullet')),'base attack retained');
      assert.ok(a.effects.length || (weapon===1 && id===7 && a.shots.some(b=>b.kind==='missile')),
        'skill geometry visible');
      assert.ok(a.s.skills[id]>=stages.indexOf(a)+1);
    }
    // Some final tiers add only a new trigger, covered in dedicated fixtures.
    if (!(weapon===0 && id===4 || weapon===2 && id===7))
          assert.notDeepEqual(changed(stages[0]),changed(stages[2]),'final tier changes observable behavior');
    check(...stages);
  });
}

row(0,0,'rear and side slashes, paired forward blades',{},(a,b,c)=>{
  assert.ok(a.hits.some(h=>h.index===9));
  assert.ok([10,11].every(i=>b.hits.some(h=>h.index===i)));
  assert.ok(c.shots.filter(s=>s.kind==='blade' && s.vx>0).length>=2);
});
row(0,1,'orbit, opposite pair, expanding and contracting radius',{},(a,b,c)=>{
  assert.ok(a.offset>0);
  assert.ok(b.frames.some(f=>f.fx.some(e=>f.fx.some(other=>
    (e.x-f.p.x)*(other.x-f.p.x)+(e.y-f.p.y)*(other.y-f.p.y)<0))));
  assert.ok(c.offset>b.offset+1);
  const max=c.frames.findIndex(f=>f.fx.some(e=>distance(e,f.p)===c.offset));
  assert.ok(c.frames.slice(max+1).some(f=>f.fx.some(e=>distance(e,f.p)<c.offset-1)));
});
row(0,2,'foot shock, delayed outer pulse, outward displacement',{},(a,b,c)=>{
  assert.ok(a.effects.some(e=>distance(e,origin)<5 && e.r>0));
  more(a,b,pulses);
  assert.ok(b.radius>a.radius);
  assert.ok(knock(c));
});
row(0,3,'travel trail, path reslash and attraction',{act:walk},(a,b,c)=>{
  assert.ok(a.offset>0 || segments(a));
  assert.ok(segments(b) || pulses(b)>pulses(a));
  assert.ok(c.frames.some(f=>f.targets.some(e=>e.x<pack[e.id-900000][0]-1)));
});
row(0,4,'contact counter, temporary mitigation, safe timeout',{points:contact},(a,b,c)=>{
  for (const world of [a,b,c]) {
    assert.ok(world.frames.some(f=>f.p.hp<100000 && f.fx.length));
    assert.ok(area(world));
  }
  const safe={points:[[85,0]],n:360};
  for (const tier of [1,2]) assert.equal(observe(0,4,tier,safe).effects.length,0);
  assert.ok(observe(0,4,3,safe).effects.length);
  const loss=world=>100000-world.s.player.hp;
  assert.ok(loss(b)<loss(a) || b.effects.some(e=>e.kind==='shield'));
});
row(0,5,'wound, repeat rupture, secondary wounds',{points:[[33,0],[40,18],[42,-18]]},(a,b,c)=>{
  more(a,b,w=>Math.max(...w.hits.map(h=>h.damage)));
  assert.ok(c.effects.some(e=>distance(e,origin)>15));
  evolving(b,c);
});
row(0,6,'farthest axe, return hit and return slash',{points:trio},(a,b,c)=>{
  assert.ok(a.hits.some(h=>h.index===2));
  assert.ok(b.hits.filter(h=>h.index===2).length>a.hits.filter(h=>h.index===2).length ||
    b.shots.some(shot=>shot.vx<0) || b.effects.some(e=>e.x2<e.x && e.shape==='line'));
  assert.ok(c.effects.some(e=>e.shape==='circle' && distance(e,origin)<10));
});
row(0,7,'directional blade, penetration, kill fork',{points:trio,act:kill},(a,b,c)=>{
  assert.ok(a.shots.some(shot=>shot.vx>0) || segments(a));
  assert.ok(b.hits.some(h=>h.index>0));
  assert.ok(c.frames.some(f=>f.shots.some(s=>s.vy>0) && f.shots.some(s=>s.vy<0)) || peak(c)>peak(b));
});
row(0,8,'projectile barrier, flank coverage, reflection',{points:[[70,0]],act:volley},(a,b,c)=>{
  const raw=observe(0,-1,0,{points:trio,act:volley});
  assert.ok(a.frames.some((f,i)=>f.hostile<raw.frames[i].hostile));
  assert.ok(b.s.player.hp>a.s.player.hp || peak(b)>peak(a) ||
    Math.max(...b.effects.map(e=>e.arc))>Math.max(...a.effects.map(e=>e.arc)));
  assert.ok(c.shots.some(shot=>shot.vx>0) || c.hits.some(h=>h.index>0));
});
row(0,9,'highest HP duel, shorter repeats, area at full stack',{points:[[30,0],[43,4],[40,17]],n:360},(a,b,c)=>{
  assert.ok(a.hits.some(h=>h.index===2));
  more(a,b,pulses);
  assert.ok(c.effects.some(e=>e.shape==='circle' && e.x>15));
});

row(1,0,'spread, added outer bullets, close multi-hit back spray',{},(a,b,c)=>{
  assert.ok(a.shots.some(s=>s.vy>0) && a.shots.some(s=>s.vy<0));
  more(a,b,projectiles);
  assert.ok(c.shots.some(s=>s.kind==='shard' || s.vx<0));
});
row(1,1,'pierce, increasing downstream damage, reverse',{points:trio},(a,b,c)=>{
  assert.ok(a.hits.some(h=>h.index===2));
  const max=(world,index)=>Math.max(0,...world.hits.filter(h=>h.index===index).map(h=>h.damage));
  assert.ok(max(b,2)>max(b,1));
  assert.ok(c.shots.some(s=>s.vx<0) || c.effects.some(e=>e.shape==='line' && e.x2<e.x));
});
row(1,2,'ricochet, longer chain, two branches',{points:[[34,0],[56,20],[78,0],[96,-25],[124,0],[155,22]]},(a,b,c)=>{
  assert.ok(spreadCount(a)>=2);
  more(a,b,spreadCount);
  assert.ok(c.shots.length>b.shots.length || peak(c)>peak(b) || spreadCount(c)>spreadCount(b));
});
row(1,3,'distant priority, mark and stored explosion',{points:[[35,0],[120,50],[155,-40]]},(a,b,c)=>{
  assert.ok(a.hits.some(h=>h.index===2));
  assert.ok(b.effects.some(e=>e.x>80));
  assert.ok(c.effects.some(e=>e.shape==='circle' && e.x>80));
  evolving(b,c);
});
row(1,4,'distance mines, slow, two satellites',{act:walk},(a,b,c)=>{
  assert.ok(area(a));
  assert.ok(b.effects.some(e=>e.shape==='circle' && e.duration>1));
  assert.ok(peak(c)>=3 || c.effects.length>=b.effects.length+2);
});
row(1,5,'side turret, opposite turret, crossing lines',{points:spread},(a,b,c)=>{
  assert.ok(a.shots.some(s=>Math.abs(s.y)>0) || a.offset>0);
  more(a,b,projectiles);
  assert.ok(c.frames.some(f=>f.shots.some(s=>s.vy>0) && f.shots.some(s=>s.vy<0)) || segments(c));
});
row(1,6,'slow, repeat freeze, thaw shards',{points:trio,free:true},(a,b,c)=>{
  const frozen=world=>world.frames.some(f=>f.targets.some(e=>e.action==='stun'));
  assert.ok(a.frames.some(f=>f.targets[0]?.x>0));
  assert.ok(frozen(b));
  assert.ok(frozen(c));
  assert.ok(c.frames.some((f,i)=>i && frozen({frames:[c.frames[i-1]]}) &&
    (!frozen({frames:[f]}) || !frozen({frames:[c.frames[i+1]??f]})) &&
    (f.shots.some(s=>s.kind==='shard') || f.fresh.some(e=>e.kind==='hit'))));
});
row(1,7,'homing, distributed lock, acceleration after target death',{points:spread,
  act:(s,i)=>{
    const missile=s.shots.find(b=>b.kind==='missile');
    if (missile && i%8===0 && s.enemies.length>1) {
      const nearest=s.enemies.slice().sort((a,b)=>distance(a,missile)-distance(b,missile))[0];
      if (nearest) nearest.hp=0;
    }
  }},(a,b,c)=>{
  assert.ok(a.shots.some(s=>s.kind==='missile'));
  assert.ok(b.frames.some(f=>f.shots.filter(s=>s.kind==='missile').length>1));
  const speed=w=>Math.max(0,...w.frames.flatMap(f=>f.shots.filter(s=>s.kind==='missile').map(s=>Math.hypot(s.vx,s.vy))));
  assert.ok(peakShotSpeed(c)>peakShotSpeed(b) || speed(c)>speed(b));
});
row(1,8,'dense bombardment, delayed outskirts, convergence',{points:cluster},(a,b,c)=>{
  assert.ok(a.effects.some(e=>e.x>70 && e.r>0));
  more(a,b,pulses);
  assert.ok(segments(c) || pulses(c)>pulses(b));
});
row(1,9,'approach push, collision damage and barrage',{points:[[89,0],[115,0],[135,0]],free:true,act:()=>[100,0]},(a,b,c)=>{
  assert.ok(a.frames.some(f=>f.targets[0]?.x>90));
  assert.ok(b.hits.some(h=>h.index>0 && h.t<=12),'collision damage on second target');
  more(b,c,projectiles);
});

row(2,0,'walking fire, burn ticks, spread on death',{act:(s,i)=>{kill(s,i);return walk(s,i);}},(a,b,c)=>{
  assert.ok(area(a));
  evolving(a,b);
  evolving(b,c);
});
row(2,1,'group pull, recurring center damage, final repel',{points:cluster},(a,b,c)=>{
  assert.ok(a.frames.some(f=>f.targets[0]?.x>36));
  more(a,b,w=>w.total);
  assert.ok(c.frames.some(f=>f.targets[2]?.x>111));
});
row(2,2,'strong target, chain and final restrike',{points:cluster},(a,b,c)=>{
  assert.ok(a.hits.some(h=>h.index===4));
  more(a,b,spreadCount);
  more(b,c,w=>w.hits.length);
});
row(2,3,'slow field, dwell damage, exit trace',{points:trio,act:(s,i)=>i%100<55?[0,0]:[100,0]},(a,b,c)=>{
  assert.ok(area(a));
  more(a,b,w=>w.total);
  assert.ok(c.offset>b.offset || pulses(c)>pulses(b));
});
row(2,4,'shield, contact reflection and depletion burst',{points:contact,n:360},(a,b,c)=>{
  for (const w of [a,b,c]) assert.ok(w.frames.some(f=>f.p.shield>0));
  more(a,b,w=>w.total);
  assert.ok(c.frames.some(f=>!f.p.shield && f.fx.some(e=>e.shape==='circle')));
});
row(2,5,'kill bloom, successive blooms, final thorns',{act:kill},(a,b,c)=>{
  assert.ok(a.effects.some(e=>e.x>0));
  more(a,b,pulses);
  more(b,c,projectiles);
});
row(2,6,'two pillars, connecting beam, damaging triangle',{},(a,b,c)=>{
  assert.ok(peak(a)>=2);
  assert.ok(segments(b));
  assert.ok(shapes(c).has('triangle'));
  evolving(b,c);
});
row(2,7,'shot cluster time field, enemy slow, final erase',{act:volley},(a,b,c)=>{
  assert.ok(area(a));
  assert.ok(b.effects.some(e=>e.r>0));
  assert.ok(c.frames.some((f,i)=>i>0 && f.hostile<c.frames[i-1].hostile));
});
row(2,8,'center meteor, split impacts, perimeter ring',{points:cluster},(a,b,c)=>{
  assert.ok(a.effects.some(e=>e.x>70 && e.r>0));
  assert.ok(b.effects.length>a.effects.length);
  assert.ok(shapes(c).has('ring') || c.effects.length>b.effects.length);
});
row(2,9,'delayed echo, wider second pass, follow original target',{points:trio,free:true},(a,b,c)=>{
  assert.ok(a.effects.some(e=>e.x>0));
  more(a,b,w=>w.radius);
  assert.ok(c.frames.some(f=>f.fx.some(e=>f.targets[0] && distance(e,f.targets[0])<10)));
  evolving(b,c);
});

for (const [weapon,id,name] of [[0,3,'trail'],[1,4,'mine'],[2,0,'walking fire'],
    [2,5,'kill bloom'],[2,7,'hostile projectile field']]) {
  test('E0'+(5+weapon)+' '+name+' absent trigger',()=>{
    for (let rank=1;rank<=3;rank++) {
      const w=observe(weapon,id,rank,{n:100,points:[[32,0]]});
      assert.equal(w.s.kills,0,name+' tier '+rank+' unexpected death');
      assert.equal(w.effects.length,0,JSON.stringify(w.effects[0]));
    }
  });
}
