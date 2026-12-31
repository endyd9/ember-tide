import assert from 'node:assert/strict';
import { createRun, step, choose } from '../../shared/engine.mjs';

export const clone = state => JSON.parse(JSON.stringify(state));
export const config = (weapon = 0, tickets = 0, seed = 12345) => ({seed, weapon, tickets});
export const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);

export function arena(weapon = 0, skill = -1, tier = 0) {
  const state = clone(createRun(config(weapon)));
  for (const key of ['enemies','drops','effects','shots','terrain']) state[key] = [];
  state.player.hp = state.player.maxHp = 100000;
  if (skill >= 0) state.skills[skill] = tier;
  return state;
}

export function enemy(id, x, y, hp = 100000, type = 1) {
  return {id: 900000 + id, x, y, r: 8, type, angle: Math.atan2(-y,-x),
    action: 'move', hp, maxHp: hp};
}

export function bullet(id,x,y,vx,vy) {
  return {id: 800000 + id, kind:'bullet', hostile:true, x,y,vx,vy,r:3};
}

export function xp(state,value,offset = 0) {
  const {x,y} = state.player;
  state.drops.push({id:700000 + state.ticks, kind:'xp', x:x+offset,y,r:3,value});
}

export function pick(state,index) {
  assert.equal(state.phase,'choice');
  assert.equal(choose(state,index),state);
}

export function tick(state,x=0,y=0) {
  assert.equal(state.phase,'playing');
  assert.equal(step(state,x,y),state);
}

export function play(state,n,visit = ()=>{}) {
  for (let i=0; i<n; i++) {
    while (state.phase==='choice') pick(state,0);
    tick(state);
    if (visit(state,i)) return true;
  }
  return false;
}
