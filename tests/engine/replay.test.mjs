import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, replay, step, choose } from '../../shared/engine.mjs';
import { config, clone, distance, tick, pick } from './arena.mjs';

function clocks(s) {
  assert.equal(s.fieldTicks,s.ticks+450*s.tickets);
  assert.equal(s.gold,Math.floor(s.ticks/300));
  assert.equal(s.score,Math.floor(s.ticks/30));
}

test('X02 X03 E11: 0..8 tickets, sequential drafts, restore halfway, no skipped rewards',()=>{
  for (let n=0;n<=8;n++) {
    const options=config(n%3,n);
    const state=createRun(options);
    const log=[];
    assert.equal(state.level,1+n);
    for (let i=0;i<n;i++) {
      assert.equal(state.pending,n-i);
      assert.equal(state.cards.length,3);
      assert.equal(state.ticks,0);
      assert.equal(state.xp,0);
      clocks(state);
      const index=i%3;
      const {id,to}=state.cards[index];
      pick(state,index);
      assert.equal([...state.skills,...state.passives][id],to);
      log.push([0,index,0]);
      assert.deepEqual(replay(options,log),state);
    }
    assert.equal(state.phase,'playing');
    assert.equal(state.pending,0);
    assert.equal(state.level,1+n);
    assert.equal(state.nextBoss.inTicks,5400-450*n);
    assert.equal(state.xp,0);
    assert.equal(state.drops.length,0);
    assert.equal(state.kills,0);
    assert.ok(state.enemies.every(e=>distance(e,state.player)>e.r+state.player.r));
    for (let i=1;i<=301;i++) {
      while (state.phase==='choice') pick(state,0);
      tick(state);
      assert.equal(state.ticks,i);
      clocks(state);
    }
  }
});

test('S05 X04: strict log parser, exact lengths, transitions and count bounds',()=>{
  const options=config();
  assert.deepEqual(replay(options,[]),createRun(options));
  for (const log of [null,{},'1',1,[1,0,0],[null],[{}],[[1,0]],[[1,0,0,0]],[[0,0,0]],
      ...[-1,0.5,Number.MAX_SAFE_INTEGER+1,Infinity,NaN,'1',false,null].map(n=>[[n,0,0]])]) {
    assert.throws(()=>replay(options,log),RangeError,JSON.stringify(log));
  }
  for (const invalid of [101,-101,1.5,NaN,Infinity,'0',null,false,undefined]) {
    for (const entry of [[1,0,invalid],[1,invalid,0]]) {
      assert.throws(()=>replay(options,[entry]),RangeError);
    }
  }
  for (const bad of [[1,0,0],[0,3,0],[0,-1,0],[0,1,1],[0,0.5,0],[0,'1',0]]) {
    assert.throws(()=>replay(config(0,1),[bad]),RangeError);
  }
  const state=createRun(options);
  for (const [x,y] of [[-100,0],[100,100],[100,-100]]) tick(state,x,y);
  assert.deepEqual(replay(options,[[1,-100,0],[1,100,100],[1,100,-100]]),state);
});

function append(log,x,y) {
  const last=log.at(-1);
  if (last?.[0]>0 && last[1]===x && last[2]===y) last[0]++;
  else log.push([1,x,y]);
}

function steer(s) {
  const p=s.player;
  const nearby=s.enemies.filter(e=>distance(e,p)<65);
  let dx=0,dy=0;
  const drops=s.drops.filter(d=>d.kind==='xp' || p.hp<p.maxHp);
  let target=null;
  for (const d of drops) {
    if (!target || distance(d,p)<distance(target,p)) target=d;
  }
  if (target) {
    const length=distance(target,p)||1;
    dx=(target.x-p.x)/length;
    dy=(target.y-p.y)/length;
  } else {
    dx=Math.cos(s.ticks/42);
    dy=Math.sin(s.ticks/42);
  }
  for (const e of [...nearby,...s.shots.filter(shot=>shot.hostile)]) {
    const d=distance(e,p)||1;
    const pressure=Math.max(0,1-d/55)*2;
    dx+=(p.x-e.x)/d*pressure;
    dy+=(p.y-e.y)/d*pressure;
  }
  const scale=100/Math.max(1,Math.hypot(dx,dy));
  return [Math.round(dx*scale)||0,Math.round(dy*scale)||0];
}

function renderCheck(s) {
  function finite(obj,keys) {
    for (const k of keys.split(' ')) assert.ok(Number.isFinite(obj[k]),k+' on '+obj.kind);
  }
  finite(s.player,'x y r angle hp maxHp shield speed attack defense pickup');
  finite(s.nextBoss,'type inTicks angle');
  for (const e of s.boss?[...s.enemies,s.boss]:s.enemies) {
    finite(e,'id type x y r angle hp maxHp');
    assert.match(e.action,/^(move|warn|attack|rest|hide|guard|stun|link|heal)$/);
  }
  for (const rect of s.terrain) finite(rect,'x y w h');
  for (const d of s.drops) {
    finite(d,'id x y r value');
    assert.ok(d.value>0);
    assert.match(d.kind,/^(xp|heal)$/);
  }
  for (const shot of s.shots) {
    finite(shot,'id x y r vx vy');
    assert.match(shot.kind,/^(bullet|blade|missile|shard|orb|bolt)$/);
    assert.equal(typeof shot.hostile,'boolean');
  }
  for (const e of s.effects) {
    finite(e,'id x y r x2 y2 angle arc ttl duration skill');
    if (e.shape==='triangle') finite(e,'x3 y3');
    assert.match(e.shape,/^(circle|line|arc|ring|triangle)$/);
    assert.match(e.kind,/^(base|skill|warning|danger|link|heal|shield|siege|hit|burst|spawn)$/);
    assert.ok(e.ttl>0 && e.ttl<=e.duration);
  }
  for (const event of s.events) {
    finite(event,'x y');
    assert.equal(typeof event.name,'string');
    assert.match(event.kind,/^(hit|danger|level|choose|kill|boss|death)$/);
  }
}

function natural(options,limit,moving) {
  const s=createRun(options);
  let saved=clone(s);
  const log=[];
  const levels=[];
  let firstBoss=null;
  let peak=0;
  let damaged=false;
  let renderFailure;
  while (s.phase!=='dead' && s.ticks<limit) {
    if (s.phase==='choice') {
      const i=Math.max(0,s.cards.findIndex(c=>c.id<10));
      log.push([0,i,0]);
      pick(s,i);
      choose(saved,i);
      assert.deepEqual(saved,s);
      continue;
    }
    const [x,y]=moving?steer(s):[0,0];
    append(log,x,y);
    tick(s,x,y);
    step(saved,x,y);
    clocks(s);
    if (s.player.hp<s.player.maxHp) damaged=true;
    peak=Math.max(peak,s.enemies.length+s.shots.length+s.effects.length);
    if (s.phase==='choice') levels.push([s.level,s.ticks]);
    if (s.boss && !firstBoss) firstBoss=[s.ticks,s.fieldTicks,s.score,s.gold];
    if (s.ticks%90===0 || s.phase!=='playing' || s.ticks===1800) {
      if (!renderFailure) {
        try {renderCheck(s);} catch (error) {renderFailure=error;}
      }
      assert.deepEqual(saved,s);
      saved=clone(s);
    }
  }
  const first=levels[0]?.[1];
  const nine=levels.find(([level])=>level>=9)?.[1];
  console.log(JSON.stringify({...options,moving,first,nine,firstBoss,ticks:s.ticks,
    phase:s.phase,level:s.level,kills:s.kills,damaged,peak,levels:levels.slice(0,14)}));
  assert.deepEqual(saved,s);
  assert.deepEqual(replay(options,log),s);
  if (renderFailure) throw renderFailure;
  return {s,log,first,nine,firstBoss};
}

for (let weapon=0;weapon<3;weapon++) {
  test('E02 E11 X04 M07: untouched run, weapon '+weapon+', XP pacing and JSON parity',()=>{
    // A single route can miss drops or die. Keep the first seed as a regression
    // probe and show all runs, including misses, alongside the median.
    const runs=[12345,97,441,867,24001].map(seed=>natural(config(weapon,0,seed),5401,true));
    const times=runs.map(run=>run.nine??Infinity).sort((a,b)=>a-b);
    console.log('level 9 ticks, failures included',weapon,times);
    const misses=runs.filter(run=>!(run.first<=900 && run.s.kills>0) ||
      !(run.nine<=4500)).map(({s,first,nine})=>({seed:s.seed,first,nine:nine??'unreached'}));
    assert.ok(times[2]<=4500,'median level 9 by 150 seconds (120s target)');
    assert.deepEqual(misses,[],'30s first choice, level 9 around 120s with 30s allowance');
  });

  test('E01 E11 S05 M04: stationary survival '+weapon+', death boundary and fresh retry',()=>{
    const options=config(weapon);
    const {s,log}=natural(options,32400,false);
    assert.equal(s.phase,'dead');
    assert.match(s.lastHit,/[가-힣]/);
    assert.ok(s.events.some(e=>e.kind==='death'));
    assert.throws(()=>replay(options,[...log,[1,0,0]]),RangeError);
    const over=clone(log);
    over.at(-1)[0]++;
    assert.throws(()=>replay(options,over),RangeError);
    const fresh=createRun(options);
    assert.equal(fresh.level,1);
    assert.ok(fresh.skills.every(v=>!v) && fresh.passives.every(v=>!v));
  });
}

test('X02 X04: eight tickets, boss at 60 real seconds, continue from boss checkpoint',()=>{
  const {firstBoss}=natural(config(1,8),1950,true);
  assert.deepEqual(firstBoss,[1800,5400,60,6]);
});
