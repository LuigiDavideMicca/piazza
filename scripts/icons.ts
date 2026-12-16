// The pictures an iPhone asks for when piazza is put on its Home Screen,
// made from the ones already here:  bun scripts/icons.ts
//
// - public/apple-touch-icon.png: 180 px, with no transparent corner (an
//   iPhone paints those black) - the maskable icon, which fills its square.
// - public/splash/<w>x<h>.png: what is shown while the app starts, one for
//   each screen size, or the phone shows a white page: the crest on the
//   paper of the square. index.html names each with the screen it is for.
//
// The results are committed: a build does not need sharp.
import { mkdirSync } from "node:fs";
import sharp from "sharp";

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
console.log(`icons: apple-touch-icon.png and ${SCREENS.length} splash screens`);
