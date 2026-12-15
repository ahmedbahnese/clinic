// Single source for the Open Graph / Twitter preview image URL.
// Always the www canonical on the site's own domain — never the apex
// (redirects break WhatsApp previews) and never a cross-domain host
// (slow first fetch loses the preview race).
export const OG_IMAGE_URL = 'https://www.bsch-clinic.com/og-image.jpg';
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
