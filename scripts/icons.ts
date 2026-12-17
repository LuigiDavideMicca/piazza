// The pictures an iPhone asks for when piazza is put on its Home Screen,
// made from the ones already here:  bun scripts/icons.ts
//
// - public/apple-touch-icon.png: 180 px, with no transparent corner (an
//   iPhone paints those black) - the maskable icon, which fills its square.
// - public/splash/<w>x<h>.png: what is shown while the app starts, one for
//   each screen size, or the phone shows a white page: the crest on the
//   paper of the square. index.html names each with the screen it is for.
//
// - public/shortcuts/<name>.png: 96 px, the glyph of each shortcut on the
//   installed app's icon on a desk (the manifest's shortcuts), drawn as the
//   app draws it (components/bits.tsx), on a tile of the square's sky.
//
// The results are committed: a build does not need sharp.
import { mkdirSync } from "node:fs";
import sharp from "sharp";
import { PATHS } from "../components/bits";

// width and height in CSS pixels, and how many device pixels each is
export const SCREENS: Array<[number, number, number]> = [
  [440, 956, 3], // iPhone 16 Pro Max, 17 Pro Max
  [402, 874, 3], // iPhone 16 Pro, 17, 17 Pro
  [430, 932, 3], // iPhone 14 Pro Max to 16 Plus
  [393, 852, 3], // iPhone 14 Pro to 16
  [428, 926, 3], // iPhone 12 Pro Max to 14 Plus
  [390, 844, 3], // iPhone 12 to 14
  [375, 812, 3], // iPhone X to 13 mini
  [414, 896, 3], // iPhone XS Max, 11 Pro Max
  [414, 896, 2], // iPhone XR, 11
  [375, 667, 2], // iPhone SE
];

const PAPER = "#f6efe1";

await sharp("public/icon-maskable.png").resize(180, 180).flatten({ background: PAPER }).png({ compressionLevel: 9 }).toFile("public/apple-touch-icon.png");

mkdirSync("public/splash", { recursive: true });
for (const [w, h, ratio] of SCREENS) {
  const width = w * ratio;
  const height = h * ratio;
  const crest = await sharp("public/logo.svg", { density: 300 })
    .resize(Math.round(width * 0.36))
    .png()
    .toBuffer();
  await sharp({ create: { width, height, channels: 3, background: PAPER } })
    .composite([{ input: crest, gravity: "centre" }])
    .png({ compressionLevel: 9, palette: true })
    .toFile(`public/splash/${width}x${height}.png`);
}
// the shortcuts: a glyph of the app's, in the ink of the sky, on its blue
const SHORTCUTS: Record<string, string> = { search: "search", mentions: "bell", threads: "reply", workspaces: "door" };
mkdirSync("public/shortcuts", { recursive: true });
for (const [name, glyph] of Object.entries(SHORTCUTS)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
    <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fb9d6"/><stop offset="1" stop-color="#d9ecee"/></linearGradient></defs>
    <rect width="96" height="96" rx="22" fill="url(#s)"/>
    <g transform="translate(18 18) scale(2.5)" fill="none" stroke="#2b2118" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[glyph]}"/></g>
  </svg>`;
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true }).toFile(`public/shortcuts/${name}.png`);
}
console.log(`icons: apple-touch-icon.png, ${SCREENS.length} splash screens and ${Object.keys(SHORTCUTS).length} shortcuts`);
