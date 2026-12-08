import type Phaser from 'phaser';
import manifest from '../../public/assets/characters/count/sheets/manifest.json';
import { ANIMS, TEXTURES, animKey, type Dir4 } from './assetKeys';

export const COUNT_SHEETS = manifest;
export const COUNT_DIRS: Dir4[] = ['down', 'up', 'right', 'left'];
export function countSheet(action: string, dir: Dir4 = 'right') {
  const authored = dir === 'left' ? 'right' : dir;
  const sheet = COUNT_SHEETS.find(s => s.anim === action && s.dir === authored)
    ?? COUNT_SHEETS.find(s => s.anim === action && s.dir === 'right');
  if (!sheet) throw new Error(`Missing Count animation: ${action}/${dir}`);
  return sheet;
}
export function countTexture(sheet: typeof manifest[number]): string {
  return sheet.anim === 'bat_fly' ? TEXTURES.bat : `count-${sheet.anim}-${sheet.dir}`;
}
export const COUNT_FOOT_ORIGIN = { x: 0.5, y: 11 / 12 };
export const COUNT_TORSO_ORIGIN = { x: 0.5, y: 0.5625 };
// Legacy 64px body's WORLD geometry: radius 15*2.3; top-left relative to
// logical player position = (16-32, 23-32)*2.3. Visual scale never touches it.
export const COUNT_BODY = { radius: 34.5, offsetX: 11.2, offsetY: 27.3 };
// Staging's bat collision used a 0.69-scaled 64px carrier. Preserve that
// WORLD geometry too, without scaling the new bat's drawing or carrier.
export const BAT_BODY = { radius: 10.35, offsetX: 36.96, offsetY: 41.79 };
// Preserve the old foot plane: old idle's ground boundary was row 56.
export const COUNT_FOOT_OFFSET_Y = 55.2;
export const COUNT_TORSO_OFFSET_Y = -34;
export const COUNT_TRANSFORM_MS = 1000 * countSheet('transform_to_bat').frames / countSheet('transform_to_bat').fps;

export function registerCountAnimations(scene: Phaser.Scene): void {
  for (const action of new Set(COUNT_SHEETS.map(s => s.anim))) {
    for (const dir of COUNT_DIRS) {
      const sheet = countSheet(action, dir);
      const key = animKey('vampire', action, dir);
      if (scene.anims.exists(key)) continue;
      scene.anims.create({ key,
        frames: scene.anims.generateFrameNumbers(countTexture(sheet), { start: 0, end: sheet.frames - 1 }),
        frameRate: sheet.fps, repeat: sheet.loop ? -1 : 0,
      });
    }
  }
  if (!scene.anims.exists(ANIMS.batFly)) {
    const sheet = countSheet('bat_fly');
    scene.anims.create({ key: ANIMS.batFly,
      frames: scene.anims.generateFrameNumbers(TEXTURES.bat, { start: 0, end: sheet.frames - 1 }),
      frameRate: sheet.fps, repeat: -1,
    });
  }
}
