// The Playgama build swaps @vercel/analytics and @vercel/speed-insights for
// this file (vite.config.ts), so their loaders never ship to portals, which
// forbid external analytics (requirement 1.2.4).
export function inject(): void {}
export function injectSpeedInsights(): void {}
