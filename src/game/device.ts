import { cabinetParentOrigin } from '../systems/ArcadeControlsMirror.ts';
import { platformSaysTouch } from '../platform/deviceType.ts';

export function isCabinetEmbed(): boolean {
  return new URLSearchParams(window.location.search).get('cabinet') === '1' &&
    cabinetParentOrigin(document.referrer, window.parent !== window) !== null;
}

/**
 * Single source of truth for mobile-vs-desktop decisions (touch UI, control
 * hints, rotate gate). Coarse pointer = touch-first device; a desktop with a
 * touchscreen but a mouse attached still reports a fine pointer and gets the
 * desktop experience.
 */
export function isTouchDevice(): boolean {
  if (isCabinetEmbed()) return false;
  // On a portal, Bridge's device.type decides (Playgama requirement 1.5.4).
  return platformSaysTouch() ?? window.matchMedia('(pointer: coarse)').matches;
}
