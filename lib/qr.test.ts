import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import { MAX_VERSION, alignmentCentres, capacity, dataCodewords, dataCodewordsIn, encode, formatBits, interleave, penalty, reedSolomon, sizeOf, svgPath, symbol, versionBits, type Qr } from "./qr";

const picture = (qr: Qr) => qr.rows.map((row) => row.map((dark) => (dark ? "#" : ".")).join("")).join("\n");
const bytesOf = (text: string) => new TextEncoder().encode(text);
// a text of exactly so many bytes that is neither all digits nor all capitals
const filler = (bytes: number) => "a".repeat(bytes);

// "01234567" at 1-M, the worked example of ISO/IEC 18004 (annex I): its
// sixteen data codewords, and the ten error correction codewords it gives for them
const STANDARD_DATA = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
const STANDARD_ECC = [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55];

const SECRET_LINK = "otpauth://totp/piazza:ada@example.com?algorithm=SHA1&digits=6&issuer=piazza&period=30&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

describe("the arithmetic", () => {
  test("Reed-Solomon gives the standard's codewords for the standard's example block", () => {
    expect(reedSolomon(STANDARD_DATA, 10)).toEqual(STANDARD_ECC);
  });
  test("and the ones every tutorial gives for HELLO WORLD at 1-M", () => {
    expect(reedSolomon([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });
  test("a single 1 leaves the generator polynomial itself: the published one of degree 7", () => {
    expect(reedSolomon([1], 7)).toEqual([127, 122, 154, 164, 11, 68, 117]);
  });
  test("a block with its error correction is a multiple of the generator: every syndrome is zero", () => {
    const block = Array.from({ length: 43 }, (_, i) => (i * 37 + 11) & 0xff);
    expect(syndromesClear([...block, ...reedSolomon(block, 26)], 26)).toBe(true);
    const spoiled = [...block, ...reedSolomon(block, 26)];
    spoiled[5] ^= 1;
    expect(syndromesClear(spoiled, 26)).toBe(false);
  });
  test("the format information of level M, for each of the eight masks, is the table's", () => {
    const table = ["101010000010010", "101000100100101", "101111001111100", "101101101001011", "100010111111001", "100000011001110", "100111110010111", "100101010100000"];
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((mask) => formatBits(mask).toString(2).padStart(15, "0"))).toEqual(table);
  });
  test("the version information is the table's", () => {
    expect(versionBits(7).toString(2).padStart(18, "0")).toBe("000111110010010100");
    expect([7, 8, 9, 10, 11, 20, 40].map(versionBits)).toEqual([0x07c94, 0x085bc, 0x09a99, 0x0a4d3, 0x0bbf6, 0x149a6, 0x28c69]);
  });
});

describe("how much fits", () => {
  test("a version is 17 modules and four more for each", () => {
    expect([1, 2, 7, 10, 40].map(sizeOf)).toEqual([21, 25, 45, 57, 177]);
  });
  test("the bytes each version holds at level M are the standard's", () => {
    const table = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666];
    expect(table.map((_, i) => capacity(i + 1))).toEqual(table);
    expect([capacity(30), capacity(40)]).toEqual([1370, 2331]);
    expect([1, 5, 10, 40].map(dataCodewordsIn)).toEqual([16, 86, 216, 2334]);
  });
  test("a text takes the smallest version that holds it, and the next one a byte later", () => {
    for (let version = 1; version < MAX_VERSION; version++) {
      expect(encode(filler(capacity(version))).version).toBe(version);
      expect(encode(filler(capacity(version) + 1)).version).toBe(version + 1);
    }
    expect(encode("").version).toBe(1);
  });
  test("a link to an authenticator of two hundred bytes is a version 10, 57 modules a side", () => {
    const qr = encode(filler(200));
    expect([qr.version, qr.size]).toEqual([10, 57]);
  });
  test("what no symbol holds is refused, not cut", () => {
    expect(() => encode(filler(2332))).toThrow(RangeError);
    expect(() => dataCodewords(bytesOf(filler(15)), 1)).toThrow(RangeError);
    expect(() => symbol([1, 2, 3], 1)).toThrow(RangeError);
  });
  test("bytes are counted, not letters", () => {
    expect(encode("è".repeat(7)).version).toBe(1);
    expect(encode("è".repeat(8)).version).toBe(2);
  });
});

describe("the codewords", () => {
  test("one letter: bytes, a count of one, the letter, the terminator, and the two fillers in turn", () => {
    expect(dataCodewords(bytesOf("A"), 1)).toEqual([0x40, 0x14, 0x10, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec]);
  });
  test("a full symbol has no room for a terminator and needs none", () => {
    const full = dataCodewords(bytesOf(filler(14)), 1);
    expect(full.length).toBe(16);
    expect(full[15]).toBe(0x61 << 4 & 0xff);
  });
  test("from version 10 the count is two bytes long", () => {
    expect(dataCodewords(bytesOf(filler(200)), 10).slice(0, 4)).toEqual([0x40, 0x0c, 0x86, 0x16]);
  });
  test("one block is its data and then its error correction", () => {
    expect(interleave(STANDARD_DATA, 1)).toEqual([...STANDARD_DATA, ...STANDARD_ECC]);
  });
  test("several blocks are read a codeword from each in turn, the longer ones last", () => {
    // 10-M: four blocks of 43 data codewords and one of 44, 26 of error correction each
    const data = Array.from({ length: 216 }, (_, i) => i);
    const out = interleave(data, 10);
    expect(out.length).toBe(346);
    expect(out.slice(0, 10)).toEqual([0, 43, 86, 129, 172, 1, 44, 87, 130, 173]);
    expect(out.slice(211, 217)).toEqual([85, 128, 171, 214, 215, reedSolomon(data.slice(0, 43), 26)[0]]);
    expect(out[345]).toBe(reedSolomon(data.slice(172), 26)[25]);
  });
});

// Known symbols. The three pictures and the digest are what an encoder
// written by somebody else (Project Nayuki's, in its JavaScript port uqr
// 0.1.3) draws for the same input: the first for the standard's example
// under mask 010, the others under the mask it chose itself.
describe("whole symbols", () => {
  test("the standard's example, 01234567 at 1-M, under mask 010", () => {
    const qr = symbol(STANDARD_DATA, 1, 2);
    expect(picture(qr)).toBe(
      [
        "#######..#.##.#######",
        "#.....#..####.#.....#",
        "#.###.#.#.....#.###.#",
        "#.###.#.##....#.###.#",
        "#.###.#.#.###.#.###.#",
        "#.....#.#...#.#.....#",
        "#######.#.#.#.#######",
        "........#..##........",
        "#.#####..#..#.#####..",
        "...#.#.##.#.#..#.##..",
        "..#...##.#.#.#..#####",
        "....#....#.....####..",
        "...######..#.#..#....",
        "........#.#####..##..",
        "#######..##.#.##.....",
        "#.....#.#.#####...#.#",
        "#.###.#.#...#..#.##..",
        "#.###.#.##..#..#.....",
        "#.###.#.#.##.#..#.#..",
        "#.....#........##.##.",
        "#######.####.#..#.#..",
      ].join("\n"),
    );
  });
  test("a short word, with the mask chosen", () => {
    const qr = encode("piazza");
    expect([qr.version, qr.mask]).toEqual([1, 2]);
    expect(picture(qr)).toBe(
      [
        "#######...#...#######",
        "#.....#.....#.#.....#",
        "#.###.#.#.#...#.###.#",
        "#.###.#.#..##.#.###.#",
        "#.###.#.#####.#.###.#",
        "#.....#.##..#.#.....#",
        "#######.#.#.#.#######",
        "........#.###........",
        "#.#####..#..#.#####..",
        "....#..#..#.#..#....#",
        ".##.#.######.#..####.",
        "#.####.###.....####..",
        "##.#..#..#.#.#..#....",
        "........########..###",
        "#######.....#.##.###.",
        "#.....#.#..####..##.#",
        "#.###.#.###.#..#.#.#.",
        "#.###.#.#.#.#..##....",
        "#.###.#.#.##.#.......",
        "#.....#..##....####..",
        "#######.#..#.#.###.#.",
      ].join("\n"),
    );
  });
  test("a link as an authenticator is given one: version 8, four blocks, an alignment grid, version information", () => {
    const qr = encode(SECRET_LINK);
    expect([qr.version, qr.mask]).toEqual([8, 2]);
    expect(picture(qr)).toBe(
      [
        "#######..#...##.###.#...######..#.#..#..#.#######",
        "#.....#..###.###.##.####....#.####.#.####.#.....#",
        "#.###.#.#..#....##...#..#.#....#.#.#...##.#.###.#",
        "#.###.#.###.######...#.#.......#.#.###.#..#.###.#",
        "#.###.#.#.#......###########.####..###....#.###.#",
        "#.....#.#.#.#.#...#.#.#...###..#.######...#.....#",
        "#######.#.#.#.#.#.#.#.#.#.#.#.#.#.#.#.#.#.#######",
        "........###.##.#.####.#...#.##.##....##.#........",
        "#.#####..#####.##.##.######..##..#.###....#####..",
        ".#.##..#.#.####...##.##..#..#.###....#...##..#...",
        "##.##.###..###..##.###.#..##.#...#####.#..#..#.##",
        "###.......#..#.###.#...###..#..##..#.#.####.#..##",
        "#####.#.#######..#.#...###...##..#.##.###.##.##.#",
        "...##..#..##.#...##..#..##....##.#.#.#.#.####..#.",
        "...#..####....#..#.#....#.#..#....##.###...###.##",
        "##..#..#.#..##.......#.#......##.#.##..#....#..#.",
        "#...#.#...#####...##...##..#.##.....#...####...#.",
        "#.##.#..#.###.##..##...###....##.#.##..#.##.#...#",
        ".#...##....#....#####..#...#.##.....#....#...#.##",
        ".###.#.#.......####..#.....#..##.##..#..#####..#.",
        "#..##.######.###.#..######...###...##..##.##..#.#",
        "###....#..#..##.####.##.#....####....#.#..##..##.",
        "#...##########..###.#######......##.#.#.######.##",
        "###.#...#..#..#..#..#.#...#.#######.....#...#....",
        "#####.#.#...##.#.#..###.#.#....#....###.#.#.#####",
        "##..#...##..#....#.#..#...#.#.#....###..#...#....",
        ".#..######.....#..###.######...#.##.#...#####..##",
        ".##.#...###.#.##..####..##.##.#.#.#....###.#...#.",
        "..#.###..#.#.##......#.##....#.#....####...#..##.",
        ".#.##..##.##..###..###..##.#.##.#...##.#.#.#.#...",
        "###.#.#...##....###.######.#..#.##..#.###.#..#.##",
        "..####..#.##...##..##...#.##.#....#.###..#..#..##",
        "..#...#.###..#.##.##..####..#..#####..###...##.#.",
        "##...#..#.#.##.#.###...###.###..#.#..##...##.#.#.",
        ".#...##.###...#.###.####.#..#.####.#...#..##.#..#",
        "..#.##.#.#..#.#.#.......####.###.#.#.##.##..#..##",
        "#..##.###....########.##..#...##...#####.######..",
        "...###..######..#..#.#..####.##.#..#.#.#..##.....",
        ".#...###....#.#..##.#.#....#......#.###..####.#.#",
        ".###...#.####..#.#..##..###.#####..#..#....##..##",
        "###...###..#.##.###.#######....#..#.#..########.#",
        "........###...#.##.#.##...#..###...###.##...##.#.",
        "#######...##.#..##.##.#.#.###...###.#...#.#.###.#",
        "#.....#.##...#####...##...##.#######.#.##...#..##",
        "#.###.#.##..#.##.#.#..#####...##.#####..########.",
        "#.###.#.####....#.#...##.##..##.#...##...#.##..#.",
        "#.###.#.##.#.#.##.##.####.##.##.##.##.#..###...##",
        "#.....#..##...#####..######...##.#.##...#.##....#",
        "#######.###....#.#.....#...#.##.....##.#.#...#.##",
      ].join("\n"),
    );
  });
  test("a long link, 219 bytes: version 11, a count of two bytes, blocks of two lengths", () => {
    const link =
      "otpauth://totp/piazza:a.rather.long.name.of.somebody%2Bwith.a.tag@a-subdomain.of-an-organisation.example.org?algorithm=SHA1&digits=6&issuer=piazza&period=30&secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&x=" +
      "z".repeat(20);
    const qr = encode(link);
    expect([bytesOf(link).length, qr.version, qr.mask]).toEqual([219, 11, 2]);
    expect(createHash("sha256").update(picture(qr)).digest("hex")).toBe("01ace471814976a56ebc940990c6cfd7003d8bb85eb89a0906d7c5b49bc734a0");
  });
});

describe("the mask", () => {
  test("an empty symbol scores what the four rules say by hand", () => {
    // 42 lines of 21 alike (3 + 16 each), 400 blocks of four (3 each), and no dark at all (nine steps of five points from half)
    const blank = Array.from({ length: 21 }, () => new Array<boolean>(21).fill(false));
    expect(penalty(blank)).toBe(42 * 19 + 400 * 3 + 90);
  });
  test("a chessboard has no runs and no blocks, and is half dark", () => {
    const board = Array.from({ length: 21 }, (_, y) => Array.from({ length: 21 }, (_, x) => (x + y) % 2 === 0));
    expect(penalty(board)).toBe(0);
  });
  test("what looks like a finder costs forty for each side it has four light modules on", () => {
    // a chessboard scores nothing, so what its first row is changed to is all that is counted
    const scored = (first: string) => penalty(Array.from({ length: 21 }, (_, y) => Array.from({ length: 21 }, (_, x) => (y === 0 ? first[x] === "#" : (x + y) % 2 === 0))));
    // 1:1:3:1:1 with one light module before it and four after
    expect(scored("#.#.###.#....#.#.#.#.")).toBe(40);
    // at the edge the light border counts as the four before it
    expect(scored("#.###.#....#.#.#.#.#.")).toBe(80);
    // and with fewer than four on either side it is not one
    expect(scored("#.#.###.#...#.#.#.#.#")).toBe(0);
  });
  test("the one chosen is the one that scores least, and the first of them when two do", () => {
    for (const text of ["piazza", SECRET_LINK, filler(200), "日本語のテキスト", ""]) {
      const version = encode(text).version;
      const data = dataCodewords(bytesOf(text), version);
      const scores = [0, 1, 2, 3, 4, 5, 6, 7].map((mask) => penalty(symbol(data, version, mask).rows));
      expect(encode(text).mask).toBe(scores.indexOf(Math.min(...scores)));
    }
  });
  test("each mask flips only data: the eight symbols of one text agree wherever nothing is written", () => {
    const data = dataCodewords(bytesOf(SECRET_LINK), 8);
    const all = [0, 1, 2, 3, 4, 5, 6, 7].map((mask) => symbol(data, 8, mask));
    const fixed = fixedModules(8);
    for (const qr of all) {
      expect(qr.mask).toBe(all.indexOf(qr));
      for (let y = 0; y < qr.size; y++) {
        for (let x = 0; x < qr.size; x++) {
          // the format information is the one thing among the fixed that says the mask
          if (fixed[y][x] && !formatModule(x, y, qr.size)) expect(qr.rows[y][x]).toBe(all[0].rows[y][x]);
        }
      }
    }
  });
});

describe("what every symbol has", () => {
  const FINDER = ["#######", "#.....#", "#.###.#", "#.###.#", "#.###.#", "#.....#", "#######"];
  const ALIGNMENT = ["#####", "#...#", "#.#.#", "#...#", "#####"];
  const at = (qr: Qr, x: number, y: number) => (qr.rows[y][x] ? "#" : ".");
  const block = (qr: Qr, x: number, y: number, side: number) => Array.from({ length: side }, (_, dy) => Array.from({ length: side }, (_, dx) => at(qr, x + dx, y + dy)).join(""));

  test("where the alignment patterns stand is the standard's table", () => {
    expect(alignmentCentres(1)).toEqual([]);
    expect(alignmentCentres(2)).toEqual([6, 18]);
    expect(alignmentCentres(7)).toEqual([6, 22, 38]);
    expect(alignmentCentres(10)).toEqual([6, 28, 50]);
    expect(alignmentCentres(14)).toEqual([6, 26, 46, 66]);
    expect(alignmentCentres(32)).toEqual([6, 34, 60, 86, 112, 138]);
    expect(alignmentCentres(40)).toEqual([6, 30, 58, 86, 114, 142, 170]);
  });

  for (let version = 1; version <= MAX_VERSION; version++) {
    test(`version ${version}: size, finders, timing, alignment, the dark module, format and version`, () => {
      const qr = encode(filler(capacity(version)));
      const size = version * 4 + 17;
      expect([qr.version, qr.size, qr.rows.length]).toEqual([version, size, size]);
      expect(qr.rows.every((row) => row.length === size)).toBe(true);

      // three finders, each with a light separator between it and the rest
      for (const [x, y] of [
        [0, 0],
        [size - 7, 0],
        [0, size - 7],
      ]) {
        expect(block(qr, x, y, 7)).toEqual(FINDER);
        for (let i = -1; i <= 7; i++) {
          for (const [sx, sy] of [
            [x + i, y - 1],
            [x + i, y + 7],
            [x - 1, y + i],
            [x + 7, y + i],
          ]) {
            if (sx >= 0 && sy >= 0 && sx < size && sy < size) expect(at(qr, sx, sy)).toBe(".");
          }
        }
      }
      // no fourth
      expect(block(qr, size - 7, size - 7, 7)).not.toEqual(FINDER);

      // timing: dark and light in turn between the finders, along row 6 and column 6
      for (let i = 8; i < size - 8; i++) {
        expect(at(qr, i, 6)).toBe(i % 2 === 0 ? "#" : ".");
        expect(at(qr, 6, i)).toBe(i % 2 === 0 ? "#" : ".");
      }

      // alignment patterns at every crossing of the centres but the three a finder holds
      const centres = alignmentCentres(version);
      expect(centres.length).toBe(version === 1 ? 0 : Math.floor(version / 7) + 2);
      let patterns = 0;
      for (const cy of centres) {
        for (const cx of centres) {
          const inFinder = (cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6);
          if (inFinder) continue;
          expect(block(qr, cx - 2, cy - 2, 5)).toEqual(ALIGNMENT);
          patterns++;
        }
      }
      expect(patterns).toBe(version === 1 ? 0 : centres.length ** 2 - 3);

      // the dark module
      expect(at(qr, 8, size - 8)).toBe("#");

      // the format information, both copies, says level M and the mask that was applied
      const want = formatBits(qr.mask);
      const first = FORMAT_FIRST.reduce((bits, [x, y], i) => bits | ((qr.rows[y][x] ? 1 : 0) << i), 0);
      const second = formatSecond(size).reduce((bits, [x, y], i) => bits | ((qr.rows[y][x] ? 1 : 0) << i), 0);
      expect([first, second]).toEqual([want, want]);
      expect(((want ^ 0x5412) >>> 13) & 3).toBe(0);

      // the version information, both copies, from version 7
      if (version >= 7) {
        let upper = 0;
        let lower = 0;
        for (let i = 0; i < 18; i++) {
          upper |= (qr.rows[Math.floor(i / 3)][size - 11 + (i % 3)] ? 1 : 0) << i;
          lower |= (qr.rows[size - 11 + (i % 3)][Math.floor(i / 3)] ? 1 : 0) << i;
        }
        expect([upper >>> 12, lower >>> 12]).toEqual([version, version]);
        expect([upper, lower]).toEqual([versionBits(version), versionBits(version)]);
      }

      // and what is left for codewords is what the version is said to hold
      const free = fixedModules(version).reduce((n, row) => n + row.filter((f) => !f).length, 0);
      expect(Math.floor(free / 8)).toBe(interleave(dataCodewords(bytesOf(""), version), version).length);
    });
  }
});

describe("read back", () => {
  // read by the reader below, which shares nothing with the encoder but the
  // standard: its own arithmetic, its own masks, its own table of blocks
  for (const text of ["", "A", "piazza", "https://example.com/?q=1&r=è", "日本語のテキスト 🙂", SECRET_LINK, filler(84), filler(180), filler(181), filler(213), filler(251)]) {
    test(`${bytesOf(text).length} bytes come back as they went in`, () => {
      expect(read(encode(text))).toBe(text);
    });
  }
  test("under any mask", () => {
    const data = dataCodewords(bytesOf(SECRET_LINK), 8);
    for (let mask = 0; mask < 8; mask++) expect(read(symbol(data, 8, mask))).toBe(SECRET_LINK);
  });
});

describe("the drawing", () => {
  test("four light modules stand on every side, and every dark module is drawn once", () => {
    for (const text of ["piazza", SECRET_LINK]) {
      const qr = encode(text);
      const { side, d } = svgPath(qr);
      expect(side).toBe(qr.size + 8);
      const drawn = Array.from({ length: side }, () => new Array<number>(side).fill(0));
      const runs = [...d.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)];
      expect(runs.map((r) => r[0]).join("")).toBe(d);
      for (const [, x, y, length, back] of runs) {
        expect(back).toBe(length);
        for (let i = 0; i < Number(length); i++) drawn[Number(y)][Number(x) + i]++;
      }
      for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
          const inside = x >= 4 && y >= 4 && x < side - 4 && y < side - 4;
          expect(drawn[y][x]).toBe(inside && qr.rows[y - 4][x - 4] ? 1 : 0);
        }
      }
    }
  });
  test("a quiet zone of another width moves the drawing with it", () => {
    const qr = encode("piazza");
    expect(svgPath(qr, 0).side).toBe(21);
    expect(svgPath(qr, 0).d.startsWith("M0 0h7v1h-7z")).toBe(true);
    expect(svgPath(qr, 2).d.startsWith("M2 2h7v1h-7z")).toBe(true);
  });
});

// --- a reader, written apart from the encoder ---------------------------------

// where the fifteen format bits are, least significant first: around the
// first finder, and split between the other two
const FORMAT_FIRST: [number, number][] = [
  [8, 0],
  [8, 1],
  [8, 2],
  [8, 3],
  [8, 4],
  [8, 5],
  [8, 7],
  [8, 8],
  [7, 8],
  [5, 8],
  [4, 8],
  [3, 8],
  [2, 8],
  [1, 8],
  [0, 8],
];
const formatSecond = (size: number): [number, number][] => [
  ...Array.from({ length: 8 }, (_, i): [number, number] => [size - 1 - i, 8]),
  ...Array.from({ length: 7 }, (_, i): [number, number] => [8, size - 7 + i]),
];
const formatModule = (x: number, y: number, size: number) => FORMAT_FIRST.some(([fx, fy]) => fx === x && fy === y) || formatSecond(size).some(([fx, fy]) => fx === x && fy === y);

// every module that is not a codeword's
function fixedModules(version: number): boolean[][] {
  const size = version * 4 + 17;
  const centres = alignmentCentres(version);
  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      // a finder, its separator, and the format information beside it
      if ((x < 9 && y < 9) || (x >= size - 8 && y < 9) || (x < 9 && y >= size - 8)) return true;
      if (x === 6 || y === 6) return true;
      if (version >= 7 && ((x >= size - 11 && y < 6) || (y >= size - 11 && x < 6))) return true;
      return centres.some((cy) => centres.some((cx) => Math.abs(cx - x) <= 2 && Math.abs(cy - y) <= 2 && !((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6))));
    }),
  );
}

// GF(256) by its table of powers of two
const EXP: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP.push(x);
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
const LOG = new Map(EXP.map((value, power) => [value, power]));
const times = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[((LOG.get(a) as number) + (LOG.get(b) as number)) % 255]);

// a block is whole when it is zero at the first powers of two, as many as its error correction codewords
function syndromesClear(block: number[], ecc: number): boolean {
  for (let power = 0; power < ecc; power++) {
    if (block.reduce((sum, codeword) => times(sum, EXP[power]) ^ codeword, 0) !== 0) return false;
  }
  return true;
}

// the standard's masks, by row i and column j
const CONDITIONS: ((i: number, j: number) => boolean)[] = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (_, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0,
];

// level M, for the versions read back here: [blocks, error correction codewords in each]
const BLOCKS_M: Record<number, [number, number]> = { 1: [1, 10], 2: [1, 16], 3: [1, 26], 5: [2, 24], 8: [4, 22], 9: [5, 22], 10: [5, 26], 11: [5, 30] };

function read(qr: Qr): string {
  const { size, rows, version } = qr;
  const format = FORMAT_FIRST.reduce((bits, [x, y], i) => bits | ((rows[y][x] ? 1 : 0) << i), 0) ^ 0x5412;
  if (format >>> 13 !== 0) throw new Error("not level M");
  const condition = CONDITIONS[(format >>> 10) & 7];
  const fixed = fixedModules(version);
  const bits: number[] = [];
  let upward = true;
  for (let column = size - 1; column > 0; column -= 2) {
    if (column === 6) column--;
    for (let k = 0; k < size; k++) {
      const y = upward ? size - 1 - k : k;
      for (const x of [column, column - 1]) if (!fixed[y][x]) bits.push((rows[y][x] ? 1 : 0) ^ (condition(y, x) ? 1 : 0));
    }
    upward = !upward;
  }
  const codewords: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) codewords.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
  const [count, ecc] = BLOCKS_M[version];
  const dataTotal = codewords.length - count * ecc;
  const short = Math.floor(dataTotal / count);
  const longer = dataTotal % count;
  const blocks = Array.from({ length: count }, () => ({ data: [] as number[], ecc: [] as number[] }));
  let at = 0;
  for (let i = 0; i < short; i++) for (const block of blocks) block.data.push(codewords[at++]);
  for (let b = count - longer; b < count; b++) blocks[b].data.push(codewords[at++]);
  for (let i = 0; i < ecc; i++) for (const block of blocks) block.ecc.push(codewords[at++]);
  for (const block of blocks) if (!syndromesClear([...block.data, ...block.ecc], ecc)) throw new Error("a block does not check");
  const stream = blocks.flatMap((block) => block.data).flatMap((byte) => Array.from({ length: 8 }, (_, i) => (byte >>> (7 - i)) & 1));
  const take = (n: number) => stream.splice(0, n).reduce((value, bit) => (value << 1) | bit, 0);
  if (take(4) !== 0b0100) throw new Error("not bytes");
  const length = take(version < 10 ? 8 : 16);
  return new TextDecoder().decode(Uint8Array.from({ length }, () => take(8)));
}
