/**
 * Generic BROADVIEW placeholder wordmark (simple inline SVG, no external asset).
 * A tenant's own uploaded logo (branding settings) takes over once provisioned;
 * this is only the default shown on the marketing site and un-branded screens.
 */
export const PLATFORM_LOGO_DATA_URL =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 40" width="160" height="40">` +
      `<rect x="0" y="4" width="32" height="32" rx="8" fill="#1f6f54"/>` +
      `<text x="16" y="27" font-family="Arial, sans-serif" font-size="18" font-weight="700" fill="#ffffff" text-anchor="middle">B</text>` +
      `<text x="40" y="27" font-family="Arial, sans-serif" font-size="20" font-weight="700" fill="#1f6f54">BROADVIEW</text>` +
      `</svg>`
  );

const EMBLEM_DATA_URL =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">` +
      `<rect width="64" height="64" rx="16" fill="#1f6f54"/>` +
      `<text x="32" y="42" font-family="Arial, sans-serif" font-size="30" font-weight="700" fill="#ffffff" text-anchor="middle">B</text>` +
      `</svg>`
  );

/**
 * Default placeholder brand assets. A tenant's own uploaded logo/letterhead
 * (branding settings, stored per-tenant) override these at render time — this
 * is only what shows before a workspace has set its own branding.
 */
export const BRAND = {
  emblem: EMBLEM_DATA_URL,
  fullLogo: PLATFORM_LOGO_DATA_URL,
  letterhead: PLATFORM_LOGO_DATA_URL,
};
