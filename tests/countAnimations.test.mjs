import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as keys from '../src/utils/assetKeys.ts';
import { loadTsModule } from './helpers/loadTsModule.mjs';
const manifest = JSON.parse(readFileSync(new URL('../public/assets/characters/count/sheets/manifest.json', import.meta.url)));
const count = loadTsModule(new URL('../src/utils/countAnimations.ts', import.meta.url), {
  '../../public/assets/characters/count/sheets/manifest.json': manifest, './assetKeys': keys,
});

test('every manifest state and direction registers real frames, including mirrored left', () => {
  const registered = new Map();
  const textures = new Map(manifest.map(s => [count.countTexture(s), s]));
  const scene = { anims: {
    exists: key => registered.has(key),
    generateFrameNumbers: (key, { start, end }) => Array.from({ length: end-start+1 }, (_, i) => ({ key, frame: i+start })),
    create: spec => registered.set(spec.key, spec),
  } };
  count.registerCountAnimations(scene);
  count.registerCountAnimations(scene);
  assert.equal(manifest.length, 24);
  for (const action of new Set(manifest.map(s => s.anim))) {
    for (const dir of count.COUNT_DIRS) {
      const sheet = count.countSheet(action, dir);
      const anim = registered.get(keys.animKey('vampire', action, dir));
      assert.ok(anim, `${action}/${dir}`);
      assert.equal(anim.frames.length, sheet.frames);
      assert.equal(anim.frameRate, sheet.fps);
      for (const f of anim.frames) {
        const texture = textures.get(f.key);
        assert.ok(texture && f.frame >= 0 && f.frame < texture.frames);
        const png = readFileSync(new URL(`../public/assets/characters/count/sheets/${texture.file}`, import.meta.url));
        assert.equal(png.readUInt32BE(16), texture.frameW * texture.frames);
        assert.equal(png.readUInt32BE(20), texture.frameH);
      }
    }
  }
  assert.ok(registered.has(keys.ANIMS.batFly));
});

test('native-scale physics mapping keeps the legacy world circle and canvas pivot', () => {
  const { radius, offsetX, offsetY } = count.COUNT_BODY;
  assert.equal(radius, 15 * 2.3);
  assert.ok(Math.abs(offsetX - 48 - (16 - 32) * 2.3) < 1e-9);
  assert.ok(Math.abs(offsetY - 48 - (23 - 32) * 2.3) < 1e-9);
  assert.equal(96 * count.COUNT_FOOT_ORIGIN.y - 96 * count.COUNT_TORSO_ORIGIN.y, 34);
  assert.equal(count.COUNT_TORSO_OFFSET_Y, -34);
  assert.equal(count.BAT_BODY.radius, 15 * 0.69);
  assert.ok(Math.abs(count.BAT_BODY.offsetX - 48 - (16-32)*0.69) < 1e-9);
  assert.ok(Math.abs(count.BAT_BODY.offsetY - 48 - (23-32)*0.69) < 1e-9);
});
