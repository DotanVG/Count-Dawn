import test from 'node:test';
import assert from 'node:assert/strict';
import { nearestGlow } from '../src/entities/glowSelection.ts';
test('nearest 40 of 180 active unclaimed pickups glow; movement reselects', () => {
  const drops = Array.from({length:180}, (_,x) => ({x,y:0,active:true,collecting:false}));
  assert.deepEqual([...nearestGlow(drops,0,0)],drops.slice(0,40));
  assert.deepEqual([...nearestGlow(drops,179,0)],drops.slice(-40).reverse());
  drops[0].collecting=true;drops[1].active=false;
  assert.deepEqual([...nearestGlow(drops,0,0)],drops.slice(2,42));
  assert.equal(nearestGlow([],0,0).size,0);
});
