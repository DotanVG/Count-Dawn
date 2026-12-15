import assert from 'node:assert/strict';
import test from 'node:test';
import { cabinetParentOrigin, createCabinetPublisher } from '../src/systems/ArcadeControlsMirror.ts';

test('only the exact canonical embedded site receives controls', () => {
  const prod = 'https://dotanv.vercel.app';
  const stage = 'https://dotanv-git-staging-dotanvgs-projects.vercel.app';
  assert.equal(cabinetParentOrigin(prod + '/?mode=explore', true), prod);
  assert.equal(cabinetParentOrigin(stage, true), stage);
  for (const referrer of ['', 'bad', 'https://dotanv.vercel.app.invalid', 'http://dotanv.vercel.app', 'https://itch.io']) {
    assert.equal(cabinetParentOrigin(referrer, true), null);
  }
  assert.equal(cabinetParentOrigin(prod, false), null);
});

test('changed input is immediate, holds refresh, and release reports neutral once', () => {
  const entries = [];
  const parent = 'https://dotanv.vercel.app';
  const mirror = createCabinetPublisher(parent, true, (...entry) => entries.push(entry));
  const held = { x: 0.5, y: 0.25, buttons: 3 };
  mirror.publish(held, 5);
  mirror.publish(held, 154);
  assert.equal(entries.length, 1);
  mirror.publish(held, 155);
  held.buttons = 1;
  mirror.publish(held, 160);
  mirror.clear(161);
  mirror.clear(401);
  assert.equal(entries.length, 4);
  assert.deepEqual(entries.map(([m]) => [m.type, m.v, m.kind, m.buttons]), [
    ['dv-arcade', 1, 'controls', 3], ['dv-arcade', 1, 'controls', 3],
    ['dv-arcade', 1, 'controls', 1], ['dv-arcade', 1, 'controls', 0],
  ]);
  assert.deepEqual(entries.at(-1), [{ type: 'dv-arcade', v: 1, kind: 'controls', x: 0, y: 0, buttons: 0 }, parent]);
});
