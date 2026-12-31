import assert from 'node:assert/strict';
import test from 'node:test';
import {arena,enemy,bullet,tick,distance,play,clone} from './arena.mjs';

test('E01: basic geometry and nearest priority under all three weapons',()=>{
  const logs=[];
  for (const weapon of [0,1,2]) {
    const s=arena(weapon);
    s.enemies=[enemy(1,48,0),enemy(2,35,0),enemy(3,-56,0)];
    const frames=[];
    play(s,100,()=>{
      frames.push({base:clone(s.effects.filter(e=>e.kind==='base')),
        shots:clone(s.shots.filter(b=>!b.hostile)),hp:s.enemies.slice(0,3).map(e=>e.hp)});
      return frames.at(-1).hp.some(h=>h<100000);
    });
    logs.push(frames);
  }
  const [melee,ranged,area]=logs;
  assert.ok(melee.some(f=>f.base.some(e=>e.shape==='arc' && e.arc>Math.PI/2)));
  assert.ok(melee.at(-1).hp[0]<100000 && melee.at(-1).hp[1]<100000);
  assert.equal(melee.at(-1).hp[2],100000);
  assert.ok(ranged.some(f=>f.shots.some(b=>b.kind==='bullet' && b.vx>0)));
  assert.ok(ranged.at(-1).hp[1]<100000);
  assert.ok(area.some(f=>f.base.some(e=>e.shape==='circle' && Math.abs(e.x-35)<10 && e.r>0)));
  assert.ok(area.at(-1).hp[1]<100000 && area.at(-1).hp[0]<100000);
});

function travel(weapon,id,tier,points,ticks=150) {
  const state=arena(weapon,id,tier);
  state.enemies=points.map(([x,y],i)=>enemy(i,x,y));
  const trace=[];
  play(state,ticks,()=>{
    trace.push(state.enemies.slice(0,points.length).map(e=>({
      x:e.x,y:e.y,damage:e.maxHp-e.hp,range:distance(state.player,e),action:e.action})));
  });
  return trace;
}

test('E06 E07: slow and freeze reduce travel and then release',()=>{
  const points=[[100,0]];
  const base=travel(1,-1,0,points);
  const slowed=travel(1,6,1,points);
  const frozen=travel(1,6,2,points);
  assert.ok(slowed.some(([e],i)=>e.x>base[i][0].x+1));
  const at=frozen.findIndex(([e])=>e.action==='stun');
  assert.ok(at>=0);
  assert.ok(frozen.slice(at+1).some(([e])=>e.action!=='stun'));
  const frost=travel(2,3,1,[[55,0]]);
  const normal=travel(2,-1,0,[[55,0]]);
  assert.ok(frost.some(([e],i)=>e.x>normal[i][0].x+1));
});

test('E07: time field slows incoming projectiles and enemies, removes only in-zone threats',()=>{
  const s=arena(2,7,1);
  s.enemies=[enemy(1,72,0)];
  s.shots=[bullet(1,75,0,-0.2,0),bullet(2,77,8,-0.2,0),bullet(3,-155,0,0.2,0)];
  function trace(tier) {
    const a=clone(s);
    a.skills[7]=tier;
    const frames=[];
    play(a,170,()=>{
      const x=id=>a.shots.find(b=>b.id===800000+id)?.x;
      frames.push({near:x(1),far:x(3),enemy:a.enemies[0]?.x,
        field:a.effects.some(e=>e.skill===7)});
    });
    return frames;
  }
  const base=trace(0),low=trace(1),mid=trace(2),high=trace(3);
  assert.ok(low.some((f,i)=>f.near>base[i].near+1 && Math.abs(f.far-base[i].far)<0.1));
  assert.ok(mid.some((f,i)=>f.enemy>low[i].enemy+1));
  assert.ok(high.some((f,i)=>i && high[i-1].near && !f.near && f.far && mid[i].near));
});

test('E05 E06 E07: kill, collision, repeated target and close-range gates',()=>{
  const safe=arena(0,7,3);
  safe.enemies=[enemy(1,55,0)];
  play(safe,120,()=>{safe.enemies=safe.enemies.filter(e=>e.id===900001);});
  assert.equal(safe.kills,0);
  assert.ok(safe.shots.every(b=>b.hostile || Math.abs(b.vy)<0.01));
  const distant=arena(1,0,3);
  distant.enemies=[enemy(1,145,0)];
  play(distant,120,()=>{
    distant.enemies=[enemy(1,145,0)];
    assert.ok(distant.shots.every(b=>b.hostile || b.vx>=0 && b.kind!=='shard'));
  });
  const isolated=arena(1,9,3);
  isolated.enemies=[enemy(1,58,0)];
  play(isolated,100,()=>{
    isolated.enemies=isolated.enemies.filter(e=>e.id===900001);
    assert.ok(isolated.shots.every(b=>b.kind!=='shard'));
  });
  const empty=arena(2,5,3);
  empty.enemies=[enemy(1,32,0)];
  play(empty,30,()=>{
    empty.enemies=empty.enemies.filter(e=>e.id===900001);
    assert.equal(empty.kills,0,'unexpected kill with no bloom target');
    assert.ok(empty.effects.every(e=>e.skill!==5));
  });
  const wall=arena(0,8,3);
  wall.enemies=[enemy(1,50,0)];
  play(wall,90,()=>assert.ok(wall.shots.every(e=>e.kind!=='bullet')));
});

test('E07: shield and health fall separately, shield expiry shock needs a prior shield',()=>{
  const s=arena(2,4,3);
  assert.ok(play(s,300,()=>s.player.shield>0));
  const {shield,hp}=s.player;
  s.shots=[bullet(1,1,0,-1,0)];
  tick(s);
  assert.ok(s.player.shield<shield);
  assert.equal(s.player.hp,hp);
  assert.ok(play(s,300,()=>s.player.shield===0));
  assert.ok(s.effects.some(e=>e.skill===4 && e.shape==='circle'));
});

test('E05: fresh injury counter and short post-hit mitigation under the same second hit',()=>{
  const results=[];
  for (const tier of [0,1,2,3]) {
    const s=arena(0,4,tier);
    s.enemies=[enemy(1,32,0)];
    s.shots=[bullet(1,1,0,-1,0)];
    const initial=s.player.hp;
    tick(s);
    assert.ok(s.player.hp<initial);
    if (tier) assert.ok(s.effects.some(e=>e.skill===4));
    const after=s.player.hp;
    assert.ok(play(s,90,()=>{
      s.shots=[bullet(s.ticks,1,0,-1,0)];
      return s.player.hp<after;
    }));
    results.push({first:initial-after,next:after-s.player.hp,tick:s.ticks});
  }
  console.log('counter hit pairs',results);
  assert.ok(results[2].next<results[1].next || results[2].tick>results[1].tick);
});

test('E06: an enemy approaching a stationary player is pushed away',()=>{
  const s=arena(1,9,1);
  s.enemies=[enemy(1,89,0),enemy(2,115,0)];
  const targetId=s.enemies[0].id;
  const initial=distance(s.enemies[0],s.player);
  let closest=initial;
  let approached=false;
  const reversed=play(s,120,()=>{
    s.enemies=s.enemies.filter(e=>e.id===targetId || e.id===900002);
    const target=s.enemies.find(e=>e.id===targetId);
    assert.ok(target,'same approaching target survives the probe');
    const gap=distance(target,s.player);
    if (gap<initial) approached=true;
    closest=Math.min(closest,gap);
    return approached && gap>closest+2;
  });
  assert.ok(approached,'target closes the initial gap');
  assert.ok(reversed,'knockback must reverse an incoming target');
});

test('E06: a stationary target in range does not trigger approach push',()=>{
  for (const tier of [1,2,3]) {
    const s=arena(1,9,tier);
    const sentry=enemy(1,50,0,100000,6);
    s.enemies=[sentry];
    const initial=distance(sentry,s.player);
    play(s,20,()=>{
      s.enemies=s.enemies.filter(e=>e.id===sentry.id);
      assert.equal(distance(s.enemies[0],s.player),initial);
      assert.ok(s.effects.every(e=>e.skill!==9));
    });
  }
});

test('E06: the same push requires a collision for secondary damage',()=>{
  for (const rank of [1,2,3]) {
    const isolated=arena(1,9,rank);
    isolated.enemies=[enemy(1,89,0),enemy(2,89,125)];
    for (let i=0;i<5;i++) tick(isolated,100,0);
    assert.ok(isolated.enemies[0].x>89);
    assert.equal(isolated.enemies[1].hp,100000);
    assert.ok(isolated.shots.every(b=>b.hostile || b.kind!=='shard'));
  }
});
