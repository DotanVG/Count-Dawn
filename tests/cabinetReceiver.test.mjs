import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCabinetReceiver } from '../src/systems/CabinetReceiver.ts';

test('cabinet input is source/origin/nonce bound, latches short action edges, and expires', () => {
  const origin = 'https://dotanv.vercel.app';
  const nonce = '12345678-1234-1234-1234-123456789abc';
  const replies = [];
  const parent = { postMessage: (...parts) => replies.push(parts) };
  let playing = true;
  const receiver = createCabinetReceiver(parent, origin, true, () => playing);
  const packet = (data, now, envelope = {}) => receiver.receive({ source: parent, origin, data: { type: 'dv-arcade', v: 1, nonce, ...data }, ...envelope }, now);
  packet({kind: 'input-probe'}, 0, {origin: 'https://example.test'});
  packet({kind: 'input-probe'}, 0, {source: {}});
  assert.deepEqual(replies, []);
  packet({kind: 'input-probe'}, 0);
  assert.deepEqual(replies, [[{ type: 'dv-arcade', v: 1, kind: 'input-ready', nonce }, origin]]);
  packet({kind:'input-state', sequence:1, x:.8, y:0, buttons:1}, 10);
  packet({kind:'input-state', sequence:2, x:.8, y:0, buttons:0}, 12);
  assert.deepEqual(receiver.read(15), { x:.8, y:0, buttons:0, pressed:1 });
  packet({kind:'input-state', sequence:1, x:0, y:1, buttons:4}, 18);
  packet({kind:'input-state', nonce: nonce.slice(0,-1)+'d', sequence:3, x:0, y:1, buttons:4}, 20);
  packet({kind:'input-state', sequence:3, x:1, y:1, buttons:4}, 20);
  assert.deepEqual(receiver.read(30), { x:.8, y:0, buttons:0, pressed:0 });
  assert.deepEqual(receiver.read(420), { x:0, y:0, buttons:0, pressed:0 });
  playing = false;
  packet({kind:'input-state', sequence:4, x:1, y:0, buttons:4}, 430);
  assert.deepEqual(receiver.read(432), { x:0, y:0, buttons:0, pressed:0 });
});
