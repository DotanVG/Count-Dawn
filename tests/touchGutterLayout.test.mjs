import test from 'node:test';
import assert from 'node:assert/strict';
import { gutterLayout } from '../src/ui/touchGutterLayout.ts';

const safe = { left: 0, top: 0, right: 1024, bottom: 390 };
const board = { left: 165, top: 0, right: 859, bottom: 390 };

test('uses only usable side gutters, preserves the existing hit sizes, and stacks the right controls', () => {
  const [move, attack, bat] = gutterLayout(board, safe, []);
  assert.ok(move.x + move.size / 2 <= board.left);
  assert.ok(attack.x - attack.size / 2 >= board.right);
  assert.equal(attack.x, bat.x);
  assert.ok(bat.y + bat.size / 2 < attack.y - attack.size / 2);
  assert.deepEqual([move.size, attack.size, bat.size], [109, 78, 57]);
});
test('uses fallback for compact phones or handset insets that leave a gutter too narrow', () => {
  assert.equal(gutterLayout({ left: 0, top: 0, right: 568, bottom: 320 },
    { left: 0, top: 0, right: 568, bottom: 320 }, []), null);
  assert.equal(gutterLayout(board, { ...safe, left: 48, right: 976 }, []), null);
  assert.equal(gutterLayout(board, { ...safe, right: 980, bottom: 138 }, []), null);
});
test('raises a control for consent and skips gutters if browser controls block the stack', () => {
  const base = gutterLayout(board, safe, []);
  const pill = { left: 0, top: 330, right: 130, bottom: 390 };
  const adjusted = gutterLayout(board, safe, [pill]);
  assert.ok(adjusted[0].y < base[0].y);
  assert.ok(adjusted[0].y + adjusted[0].size / 2 <= pill.top - 6);
  assert.equal(gutterLayout(board, safe, [{ left: 870, top: 0, right: 1024, bottom: 390 }]), null);
});