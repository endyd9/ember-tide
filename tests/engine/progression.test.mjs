import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRun, weapons, skillsByWeapon, passiveDefs, enemyDefs, bossDefs} from '../../shared/engine.mjs';
import {arena, config, enemy, tick, pick, play, xp, clone, distance} from './arena.mjs';

test('M03 M04: Korean definitions, public rendering fields and fresh build',()=>{
  for (const [rows,size] of [[weapons,3],[passiveDefs,5],[enemyDefs,24],[bossDefs,3],
      ...skillsByWeapon.map(rows=>[rows,10])]) {
    assert.equal(rows.length,size);
    assert.equal(new Set(rows.map(row=>row.name)).size,size);
    for (const row of rows) {
      assert.match(row.name,/[가-힣]/);
      assert.match(row.desc,/[가-힣]/);
    }
  }
  assert.equal(skillsByWeapon.length,3);
  for (let weapon=0;weapon<3;weapon++) {
    const s=createRun(config(weapon));
    assert.equal(s.phase,'playing');
    assert.equal(s.weapon,weapon);
    assert.equal(s.level,1);
    assert.deepEqual(s.skills,Array(10).fill(0));
    assert.deepEqual(s.passives,Array(5).fill(0));
    assert.equal(s.lastHit,'');
    assert.deepEqual([s.player.x,s.player.y,s.player.r],[0,0,9]);
    assert.deepEqual([s.kills,s.bossKills,s.pending,s.xp],[0,0,0,0]);
    assert.deepEqual(clone(s),s);
  }
});

test('E01: move, stop, diagonal limit, idle heading and retarget',()=>{
  for (let weapon=0;weapon<3;weapon++) {
    const s=arena(weapon);
    tick(s,100,100);
    assert.ok(s.player.x>0 && s.player.y>0);
    assert.ok(Math.hypot(s.player.x,s.player.y)<=s.player.speed+0.01);
    const {x,y,angle}=s.player;
    tick(s);
    assert.deepEqual([s.player.x,s.player.y,s.player.angle],[x,y,angle]);
    s.enemies=[enemy(1,x,y-33), enemy(2,x+62,y), enemy(3,x+18,y-32)];
    assert.ok(play(s,90,()=>s.enemies[0]?.hp<100000),'nearest damaged');
    if (weapon!==1) assert.ok(s.enemies[2].hp<100000,'nearby enemy in area');
    s.enemies=[enemy(4,x+34,y)];
    assert.ok(play(s,90,()=>s.enemies[0]?.hp<100000),'retarget');
    assert.equal(s.weapon,weapon);
  }
});

test('E02: XP persists at distance, pickup keeps pending levels and carry',()=>{
  const s=arena();
  s.enemies=[enemy(1,38,0,1)];
  assert.ok(play(s,100,()=>s.kills===1));
  assert.ok(s.drops.some(d=>d.kind==='xp') || s.xp>0 || s.pending>0);
  const a=arena();
  xp(a, 1,a.player.pickup+25);
  tick(a);
  assert.equal(a.xp,0);
  assert.equal(a.drops.length,1);
  for (let i=0;i<60 && !a.xp;i++) tick(a,100,0);
  assert.equal(a.xp,1);
  const amount=a.xpNext*20+3;
  xp(a,amount);
  tick(a);
  assert.ok(a.pending>=2);
  const {pending,ticks,xp:carry}=a;
  assert.equal(a.level,1+pending);
  assert.ok(carry>=0 && carry<a.xpNext);
  for (let n=pending;n>0;n--) {
    assert.equal(a.pending,n);
    assert.equal(a.phase,'choice');
    pick(a,0);
    assert.equal(a.xp,carry);
    assert.equal(a.ticks,ticks);
  }
  assert.equal(a.phase,'playing');
});

function inspectCards(s) {
  const count=s.skills.filter(Boolean).length;
  const possible=s.skills.some(rank=>rank<3 && (rank>0 || count<8));
  assert.equal(s.cards.length,3);
  assert.equal(new Set(s.cards.map(c=>c.id)).size,3);
  if (possible) assert.ok(s.cards.some(c=>c.id<10));
  for (const card of s.cards) {
    const {id,name,from,to,before,after,kind,warning}=card;
    assert.ok(Number.isInteger(id) && id>=0 && id<15);
    const skill=id<10;
    assert.equal(name,(skill?skillsByWeapon[s.weapon][id]:passiveDefs[id-10]).name);
    assert.equal(from,skill?s.skills[id]:s.passives[id-10]);
    assert.equal(to,from+1);
    assert.equal(kind,skill?(from?'진화':'신규 획득'):'패시브');
    assert.match(before,/[가-힣0-9]/);
    assert.match(after,/[가-힣0-9]/);
    assert.notEqual(before,after);
    assert.equal(typeof warning,'string');
    if (skill) {
      assert.ok(to<=3);
      if (!from) {
        assert.ok(count<8);
        if (count===7) assert.equal(warning,'마지막 칸입니다. 선택하지 않은 두 계열은 이번 판에 얻을 수 없습니다.');
      }
    }
  }
}

function levelUp(s) {
  xp(s,s.xpNext-s.xp);
  tick(s);
  assert.equal(s.pending,1);
  inspectCards(s);
}

for (let weapon=0;weapon<3;weapon++) {
  test('E03 M03: weapon '+weapon+' fills eight slots, evolves all and continues',()=>{
    const offers=new Set();
    for (let seed=1;seed<=12;seed++) {
      const run=createRun(config(weapon,1,seed));
      inspectCards(run);
      offers.add(run.cards.map(c=>c.id).sort().join(','));
    }
    assert.ok(offers.size>1);
    const s=arena(weapon);
    for (let i=0;i<34;i++) {
      levelUp(s);
      const index=s.cards.findIndex(c=>c.id<10 && c.from===0);
      const card=index>=0?index:Math.max(0,s.cards.findIndex(c=>c.id<10));
      const {id,to}=s.cards[card];
      const expected=[...s.skills,...s.passives];
      expected[id]=to;
      pick(s,card);
      assert.deepEqual([...s.skills,...s.passives],expected);
    }
    assert.equal(s.skills.filter(rank=>rank===3).length,8);
    assert.equal(s.skills.filter(rank=>rank===0).length,2);
  });
}

test('E04: repeated passives change gameplay with diminishing defense, speed and pickup',()=>{
  const keys=['attack','defense','maxHp','speed','pickup'];
  const counts=keys.map(()=>0);
  const gains=keys.map(()=>[]);
  const s=arena();
  s.player.hp-=40;
  for (let round=0;round<140 && counts.some(n=>n<4);round++) {
    levelUp(s);
    const options=s.cards.map(c=>c.id-10);
    const best=options.filter(i=>i>=0).sort((a,b)=>counts[a]-counts[b])[0];
    const index=best===undefined?0:options.indexOf(best);
    const before=clone(s.player);
    pick(s,index);
    if (best===undefined) continue;
    counts[best]++;
    const key=keys[best];
    const delta=s.player[key]-before[key];
    assert.ok(delta>0,key);
    gains[best].push(delta);
    if (best===2) assert.equal(s.player.hp-before.hp,delta);
    assert.ok(s.player.defense<1);
  }
  assert.ok(counts.every(n=>n>=4),String(counts));
  for (const i of [1,3,4]) assert.ok(gains[i].at(-1)<gains[i][0],keys[i]);
  const base=arena();
  for (const world of [base,s]) {
    world.skills.fill(0);
    world.enemies=[];
    world.shots=[];
    world.effects=[];
    world.terrain=[];
    world.drops=[];
    const p=world.player;
    const start=clone(p);
    tick(world,100,0);
    assert.ok(Math.abs(distance(start,p)-p.speed)<0.02);
    xp(world,1,(s.player.pickup+base.player.pickup)/2);
    tick(world);
    assert.equal(world.xp,world===base?0:1);
  }
  function fight(state) {
    const world=clone(state);
    const {x,y,hp}=world.player;
    world.enemies=[enemy(1,x+25,y)];
    assert.ok(play(world,100,()=>world.enemies[0].hp<100000));
    const damage=100000-world.enemies[0].hp;
    assert.ok(play(world,120,()=>world.player.hp<hp));
    return [damage,hp-world.player.hp];
  }
  const [attack,loss]=fight(base);
  const [up,reduced]=fight(s);
  assert.ok(up>attack && reduced>0 && reduced<loss);
});
