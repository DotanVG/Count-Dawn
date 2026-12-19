import { cabinetParentOrigin, type CabinetSnapshot } from './ArcadeControlsMirror.ts';

const neutral: CabinetSnapshot = { x: 0, y: 0, buttons: 0 };

/** Accept only explicit cabinet snapshots from the two existing parent origins. */
export function createCabinetReceiver(parent: Window, referrer: string, embedded: boolean, canPlay: () => boolean) {
  const origin = cabinetParentOrigin(referrer, embedded);
  let nonce: string | null = null;
  let sequence = 0;
  let receivedAt = -Infinity;
  let state = neutral;
  let pressed = 0;

  function clear() {
    state = neutral;
    pressed = 0;
    receivedAt = -Infinity;
  }

  function receive(event: Pick<MessageEvent, 'source' | 'origin' | 'data'>, now: number) {
    if (!origin || event.source !== parent || event.origin !== origin) return;
    const d = event.data;
    if (!d || typeof d !== 'object' || d.type !== 'dv-arcade' || d.v !== 1) return;
    if (d.kind === 'input-probe' && typeof d.nonce === 'string' && /^[a-f0-9-]{36}$/.test(d.nonce)) {
      if (nonce !== d.nonce) {
        nonce = d.nonce;
        sequence = 0;
        clear();
      }
      parent.postMessage({ type: 'dv-arcade', v: 1, kind: 'input-ready', nonce }, origin);
      return;
    }
    if (d.kind !== 'input-state' || !nonce || d.nonce !== nonce || !Number.isSafeInteger(d.sequence) ||
        d.sequence <= sequence || typeof d.x !== 'number' || typeof d.y !== 'number' ||
        !(Math.hypot(d.x, d.y) <= 1.001) || !Number.isInteger(d.buttons) || d.buttons < 0 || d.buttons > 7) return;
    sequence = d.sequence;
    if (!canPlay()) { clear(); return; }
    pressed |= d.buttons & ~state.buttons;
    state = { x: d.x, y: d.y, buttons: d.buttons };
    receivedAt = now;
  }

  function read(now: number) {
    if (now - receivedAt > 400) clear();
    const result = { ...state, pressed };
    pressed = 0;
    return result;
  }

  return { receive, read, clear };
}
