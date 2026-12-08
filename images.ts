import { defineImages } from "borgo-framework";

// The pictures of the landing page are screenshots of piazza itself: small
// text on flat colour, which the default qualities smear. Fewer widths, each
// sharper - a screenshot is never shown wider than the column it sits in.
export const images = defineImages({
  folders: {
    screens: {
      widths: [480, 828, 1280, 1920],
      avif: { quality: 68 },
      webp: { quality: 85 },
    },
  },
});
