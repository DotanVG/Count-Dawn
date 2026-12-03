/** Shows the shared "Privacy · Cookie settings" corner links (public/consent.js) on menu screens only. */
type DvConsent = { menuLinks(on: boolean): void };

export function setConsentMenuLinks(on: boolean): void {
  (globalThis as { dvConsent?: DvConsent }).dvConsent?.menuLinks(on);
}
