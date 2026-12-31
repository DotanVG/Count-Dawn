import { isCabinetEmbed } from './device';

if (!isCabinetEmbed()) {
  // Preserve the classic scripts and their ordering, but never load either
  // in cabinet mode (even when standalone analytics consent already exists).
  for (const src of ['analytics.js', 'consent.js']) {
    const script = document.createElement('script');
    script.async = false;
    script.src = import.meta.env.BASE_URL + src;
    if (src === 'consent.js') script.onload = () => window.dispatchEvent(new Event('dv-consent-ready'));
    document.head.append(script);
  }
}
