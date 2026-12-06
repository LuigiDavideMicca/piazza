// A QR code, drawn here and nowhere else. What it carries when a second step
// is set up is the secret itself: handed to a picture service, or to a
// library that asks a server of its own for anything, it would have left the
// page. So the symbol is worked out in the browser, by this file.
//
// ISO/IEC 18004, as much of it as a link needs: bytes (the text as UTF-8),
// error correction level M - a symbol reads with about a seventh of it
// covered - and every version, 21 to 177 modules a side. An otpauth link of
// two hundred bytes is a version 10.

// level M, by version: the error correction codewords in each block, and how
// many blocks the codewords are dealt into (tables 13 to 22 of the standard)
const ECC_PER_BLOCK = [
  0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

export const MAX_VERSION = 40;

export const sizeOf = (version: number) => version * 4 + 17;

// where the centres of the alignment patterns are, along either axis
export function alignmentCentres(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const out = [6];
  for (let at = sizeOf(version) - 7; out.length < count; at -= step) out.splice(1, 0, at);
  return out;
}

// the modules left for codewords once every fixed pattern has its place
function rawModules(version: number): number {
  let n = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const count = Math.floor(version / 7) + 2;
    n -= (25 * count - 10) * count - 55;
    if (version >= 7) n -= 36;
  }
  return n;
}

// codewords that carry the message, the rest being error correction
export const dataCodewordsIn = (version: number) => Math.floor(rawModules(version) / 8) - ECC_PER_BLOCK[version] * BLOCKS[version];

// the bytes of text a version holds: its data codewords, less the four bits
// that say "bytes" and the count, which is one byte long up to version 9 and two after
export const capacity = (version: number) => dataCodewordsIn(version) - (version < 10 ? 2 : 3);

// --- Reed-Solomon over GF(256), reduced by x^8 + x^4 + x^3 + x^2 + 1 ----------

function multiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

// the generator polynomial of a given degree, without its leading 1
function generator(degree: number): number[] {
  const out = new Array<number>(degree).fill(0);
  out[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      out[j] = multiply(out[j], root);
      if (j + 1 < degree) out[j] ^= out[j + 1];
    }
    root = multiply(root, 2);
  }
  return out;
}

// the error correction codewords of one block: what is left of dividing it by the generator
export function reedSolomon(data: readonly number[], count: number): number[] {
  const divisor = generator(count);
  const rest = new Array<number>(count).fill(0);
  for (const byte of data) {
    const factor = byte ^ (rest.shift() as number);
    rest.push(0);
    for (let i = 0; i < count; i++) rest[i] ^= multiply(divisor[i], factor);
  }
  return rest;
}

// --- the fifteen and the eighteen bits written beside the finders -------------

// level M and a mask, with their ten BCH bits, as they are drawn: already
// XORed with the standard's 101010000010010
export function formatBits(mask: number): number {
  // the two bits of the level come first, and M is 00
  const data = mask & 7;
  let rest = data;
  for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
  return ((data << 10) | rest) ^ 0x5412;
}

// the version with its twelve BCH bits, for version 7 and up
export function versionBits(version: number): number {
  let rest = version;
  for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
  return (version << 12) | rest;
}

// --- from text to codewords -------------------------------------------------

// the data codewords of a text in a version: "bytes", how many, the bytes,
// the terminator, and the two filler bytes in turn up to the version's count
export function dataCodewords(bytes: Uint8Array, version: number): number[] {
  if (bytes.length > capacity(version)) throw new RangeError(`qr: ${bytes.length} bytes do not fit version ${version}`);
  const total = dataCodewordsIn(version);
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) push(byte, 8);
  push(0, Math.min(4, total * 8 - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
  for (let filler = 0xec; out.length < total; filler ^= 0xec ^ 0x11) out.push(filler);
  return out;
}

// the data dealt into its blocks, each given its error correction, and the
// blocks read out a codeword from each in turn: the order they are drawn in
export function interleave(data: readonly number[], version: number): number[] {
  const blocks = BLOCKS[version];
  const ecc = ECC_PER_BLOCK[version];
  const all = Math.floor(rawModules(version) / 8);
  const short = blocks - (all % blocks);
  const shortData = Math.floor(all / blocks) - ecc;
  const dealt: { data: number[]; ecc: number[] }[] = [];
  for (let i = 0, at = 0; i < blocks; i++) {
    // the last blocks are one data codeword longer where the count does not divide
    const block = data.slice(at, at + shortData + (i < short ? 0 : 1));
    at += block.length;
    dealt.push({ data: block, ecc: reedSolomon(block, ecc) });
  }
  const out: number[] = [];
  for (let i = 0; i <= shortData; i++) for (const block of dealt) if (i < block.data.length) out.push(block.data[i]);
  for (let i = 0; i < ecc; i++) for (const block of dealt) out.push(block.ecc[i]);
  return out;
}

// --- the symbol ---------------------------------------------------------------

export type Qr = {
  version: number;
  // modules a side, without the quiet zone
  size: number;
  mask: number;
  // rows[y][x]: true is a dark module
  rows: boolean[][];
};

// the eight ways a symbol's data is flipped so that it is not mistaken for its own furniture
const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

type Grid = { size: number; dark: boolean[][]; fixed: boolean[][] };

// everything that is not data: finders with their separators, timing,
// alignment, the dark module, and room kept for format and version
function furniture(version: number): Grid {
  const size = sizeOf(version);
  const dark = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, on: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    dark[y][x] = on;
    fixed[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
      }
    }
  }
  const centres = alignmentCentres(version);
  const last = centres.length - 1;
  centres.forEach((cy, i) =>
    centres.forEach((cx, j) => {
      // not where a finder already stands
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );
  const grid = { size, dark, fixed };
  writeFormat(grid, 0);
  writeVersion(grid, version);
  return grid;
}

// twice, so that either survives a torn corner: around the first finder, and
// split between the other two. The module above the third finder is always dark
function writeFormat({ size, dark, fixed }: Grid, mask: number) {
  const bits = formatBits(mask);
  const set = (x: number, y: number, i: number) => {
    dark[y][x] = ((bits >>> i) & 1) === 1;
    fixed[y][x] = true;
  };
  for (let i = 0; i <= 5; i++) set(8, i, i);
  set(8, 7, 6);
  set(8, 8, 7);
  set(7, 8, 8);
  for (let i = 9; i < 15; i++) set(14 - i, 8, i);
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, i);
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, i);
  dark[size - 8][8] = true;
  fixed[size - 8][8] = true;
}

// twice as well: a block of six by three beside each of the two far finders
function writeVersion({ size, dark, fixed }: Grid, version: number) {
  if (version < 7) return;
  const bits = versionBits(version);
  for (let i = 0; i < 18; i++) {
    const on = ((bits >>> i) & 1) === 1;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    dark[b][a] = dark[a][b] = on;
    fixed[b][a] = fixed[a][b] = true;
  }
}

// the codewords, most significant bit first, up and down the symbol in
// columns two modules wide from the bottom right, around what is fixed
function writeCodewords({ size, dark, fixed }: Grid, codewords: readonly number[]) {
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    // the vertical timing pattern is a column of its own
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - step : step;
        if (fixed[y][x] || i >= codewords.length * 8) continue;
        dark[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
  }
}

// applying a mask a second time takes it off again
function flip({ size, dark, fixed }: Grid, mask: number) {
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y)) dark[y][x] = !dark[y][x];
}

// How hard a symbol is to read, by the standard's four rules: long runs of
// one colour, blocks of one colour, anything that looks like a finder, and
// an uneven share of dark. The mask with the lowest score is the one drawn.
export function penalty(rows: readonly (readonly boolean[])[]): number {
  const size = rows.length;
  let score = 0;
  // the last seven runs along a line, newest first, for the 1:1:3:1:1 of a finder
  const note = (run: number, history: number[]) => {
    // the light border around the symbol counts as part of the first run
    if (history[0] === 0) run += size;
    history.pop();
    history.unshift(run);
  };
  const finders = (history: number[]) => {
    const n = history[1];
    const core = n > 0 && history[2] === n && history[3] === n * 3 && history[4] === n && history[5] === n;
    return (core && history[0] >= n * 4 && history[6] >= n ? 1 : 0) + (core && history[6] >= n * 4 && history[0] >= n ? 1 : 0);
  };
  const line = (at: (i: number) => boolean) => {
    let colour = false;
    let run = 0;
    const history = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < size; i++) {
      if (at(i) === colour) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score++;
      } else {
        note(run, history);
        if (!colour) score += finders(history) * 40;
        colour = at(i);
        run = 1;
      }
    }
    if (colour) {
      note(run, history);
      run = 0;
    }
    note(run + size, history);
    score += finders(history) * 40;
  };
  for (let y = 0; y < size; y++) line((x) => rows[y][x]);
  for (let x = 0; x < size; x++) line((y) => rows[y][x]);
  let darkCount = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (rows[y][x]) darkCount++;
      if (x + 1 < size && y + 1 < size && rows[y][x] === rows[y][x + 1] && rows[y][x] === rows[y + 1][x] && rows[y][x] === rows[y + 1][x + 1]) score += 3;
    }
  }
  // ten for every five points the share of dark is away from half
  const total = size * size;
  score += (Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1) * 10;
  return score;
}

// The symbol for data codewords already made, in a version, under a mask or
// under the one that reads best. encode() is this after dataCodewords(); it is
// apart so that the standard's own example, which is not in bytes, can be checked.
export function symbol(data: readonly number[], version: number, mask?: number): Qr {
  if (data.length !== dataCodewordsIn(version)) throw new RangeError(`qr: version ${version} takes ${dataCodewordsIn(version)} data codewords, not ${data.length}`);
  const grid = furniture(version);
  writeCodewords(grid, interleave(data, version));
  let chosen = mask ?? 0;
  if (mask === undefined) {
    let least = Infinity;
    for (let m = 0; m < 8; m++) {
      flip(grid, m);
      writeFormat(grid, m);
      const score = penalty(grid.dark);
      if (score < least) [least, chosen] = [score, m];
      flip(grid, m);
    }
  }
  flip(grid, chosen);
  writeFormat(grid, chosen);
  return { version, size: grid.size, mask: chosen, rows: grid.dark };
}

// the smallest symbol that holds a text
export function encode(text: string): Qr {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= MAX_VERSION && capacity(version) < bytes.length) version++;
  if (version > MAX_VERSION) throw new RangeError(`qr: ${bytes.length} bytes are more than a symbol holds`);
  return symbol(dataCodewords(bytes, version), version);
}

// What an <svg> needs to draw a symbol with its quiet zone, four light
// modules on every side: the side of the viewBox, and one path of the dark
// modules, each run along a row a rectangle.
export function svgPath(qr: Qr, quiet = 4): { side: number; d: string } {
  let d = "";
  qr.rows.forEach((row, y) => {
    for (let x = 0; x < qr.size; x++) {
      if (!row[x]) continue;
      let end = x;
      while (end + 1 < qr.size && row[end + 1]) end++;
      d += `M${x + quiet} ${y + quiet}h${end - x + 1}v1h-${end - x + 1}z`;
      x = end;
    }
  });
  return { side: qr.size + quiet * 2, d };
}
