// Playgama asks that the control scheme follow Bridge's device.type, not the
// screen or pointer (requirement 1.5.4: a tablet in landscape still gets touch
// controls, a desktop never does). The portal build sets it from Bridge before
// the game loads; on the site it stays null and the pointer media query decides.
export type DeviceType = 'mobile' | 'tablet' | 'desktop' | 'tv';

let platformDeviceType: DeviceType | null = null;

export function setPlatformDeviceType(type: unknown): void {
  platformDeviceType = type === 'mobile' || type === 'tablet' || type === 'desktop' || type === 'tv'
    ? type
    : null;
}

/** true or false when the platform said what the device is, null when it did not. */
export function platformSaysTouch(): boolean | null {
  if (platformDeviceType === null) return null;
  return platformDeviceType === 'mobile' || platformDeviceType === 'tablet';
}
