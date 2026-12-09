import Phaser from 'phaser';
import { countSheet, registerCountAnimations } from './countAnimations';
import { TEXTURES, ANIMS, animKey, type CharacterKey, type Dir4 } from './assetKeys';

const VAMPIRE_ATTACK_FRAMES = 6;
const VAMPIRE_ATTACK_FRAME_RATE = 15;
/**
 * Full attack duration — Player holds the pose this long so it plays out
 * completely. The bite and the roar are deliberately the same length, so
 * swapping which one a click fires changes nothing about the combat's timing.
 */
export const VAMPIRE_ATTACK_DURATION_MS = (VAMPIRE_ATTACK_FRAMES / VAMPIRE_ATTACK_FRAME_RATE) * 1000;

/** Dawn ending follows the manifest's full progressive burn. */
export const VAMPIRE_SUNBURN_DURATION_MS =
  (countSheet('sunburn').frames / countSheet('sunburn').fps) * 1000;
const DIRS: Dir4[] = ['down', 'up', 'left', 'right'];

/**
 * Every human Romi drew is a TWO-FRAME character: one pose per direction and a
 * second that differs by a step, and that pair has to cover everything the
 * Hunter base class asks a character for. So instead of a sheet per action they
 * each get ONE 2x4 sheet, and every action is the same two frames played
 * differently — `from` picks which of the pair leads, which is the whole
 * difference between standing, walking, and driving a weapon down.
 *
 * This replaced the CraftPix packs outright. Those had six sheets and twelve
 * columns each; there is no dressing that up as equivalent, and the honest
 * trade is that the hall now moves in twos and is drawn by hand.
 */
const TWO_FRAME_ROWS: Record<Dir4, number> = { down: 0, up: 1, left: 2, right: 3 };
const TWO_FRAME_COLUMNS = 2;

interface TwoFrameAction {
  action: string;
  /** Which of the pair the animation opens on. */
  from: 0 | 1;
  frameRate: number;
  repeat: number;
}

const TWO_FRAME_ACTIONS: TwoFrameAction[] = [
  // Standing: a slow shift of weight. Fast enough and two frames read as a
  // twitch rather than as breathing.
  { action: 'idle', from: 0, frameRate: 2.2, repeat: -1 },
  { action: 'walk', from: 0, frameRate: 4, repeat: -1 },
  { action: 'run', from: 0, frameRate: 6, repeat: -1 },
  // A strike reads the other way round — raised first, then driven down.
  { action: 'attack', from: 1, frameRate: 5, repeat: 0 },
  { action: 'hurt', from: 1, frameRate: 8, repeat: 0 },
  { action: 'death', from: 1, frameRate: 3, repeat: 0 },
];

/** Every one of Romi's humans, and the sheet each wears. */
const TWO_FRAME_CHARACTERS: { character: CharacterKey; texture: string }[] = [
  { character: 'pilgrim', texture: TEXTURES.pilgrim },
  { character: 'huntress', texture: TEXTURES.huntress },
  { character: 'farmer', texture: TEXTURES.farmer },
  { character: 'priest', texture: TEXTURES.priest },
];

export function createCharacterAnimations(scene: Phaser.Scene): void {
  registerCountAnimations(scene);
  for (const { character, texture } of TWO_FRAME_CHARACTERS) {
    registerTwoFrame(scene, character, texture);
  }

  // Wall torch: fire_animation.png is a 4-column grid (44x48 frames) where
  // each COLUMN is one prop and each row is the next flame frame.
  // Column 1 = the wall sconce; its frames are indices 1, 5, 9, ...
  if (!scene.anims.exists(ANIMS.torch)) {
    scene.anims.create({
      key: ANIMS.torch,
      frames: [1, 5, 9, 13, 17, 21].map((frame) => ({ key: TEXTURES.fire, frame })),
      frameRate: 10,
      repeat: -1,
    });
  }

  // Hit-impact burst: the magic-only overlay layer from the vampire attack
  // sheet (down row), frames 6-10 — the charge-burst-to-star-to-fade beat,
  // spawned standalone at a hunter's position on every landed strike.
  if (!scene.anims.exists(ANIMS.hitMagic)) {
    scene.anims.create({
      key: ANIMS.hitMagic,
      frames: scene.anims.generateFrameNumbers(TEXTURES.vampireAttackMagic, { start: 6, end: 10 }),
      frameRate: 20,
      repeat: 0,
    });
  }

  // The Count's own cast: the earlier half of the same layer — the skull
  // gathering and bursting — thrown out along his aim as the swing starts.
  // Its length is tied to the swing's so the spell and the pose end together.
  if (!scene.anims.exists(ANIMS.castFlare)) {
    scene.anims.create({
      key: ANIMS.castFlare,
      frames: scene.anims.generateFrameNumbers(TEXTURES.vampireAttackMagic, { start: 3, end: 8 }),
      frameRate: VAMPIRE_ATTACK_FRAME_RATE,
      repeat: 0,
    });
  }
}

function registerTwoFrame(scene: Phaser.Scene, character: CharacterKey, texture: string): void {
  for (const spec of TWO_FRAME_ACTIONS) {
    for (const dir of DIRS) {
      const key = animKey(character, spec.action, dir);
      if (scene.anims.exists(key)) continue;
      const row = TWO_FRAME_ROWS[dir] * TWO_FRAME_COLUMNS;
      const order = spec.from === 0 ? [row, row + 1] : [row + 1, row];
      scene.anims.create({
        key,
        frames: order.map((frame) => ({ key: texture, frame })),
        frameRate: spec.frameRate,
        repeat: spec.repeat,
      });
    }
  }
}
