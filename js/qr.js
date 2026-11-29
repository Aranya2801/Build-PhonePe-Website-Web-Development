// A small QR code encoder (ISO/IEC 18004), written so the UPI QR on the page
// is generated locally instead of calling some third-party QR API with the
// user's UPI ID in the URL.
//
// Scope, on purpose:
//   - byte mode only (UTF-8). UPI URIs are mixed case + symbols, so the
//     alphanumeric mode wouldn't apply anyway.
//   - versions 1 to 10 (up to 271 bytes at level L). A long UPI link is ~150.
//   - all four error correction levels.
//
// Rough pipeline:
//   bytes -> bit stream -> pad -> split into blocks -> Reed-Solomon ECC ->
//   interleave -> place in zigzag -> try 8 masks -> keep lowest penalty

// [ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] for each version/level.
// Taken from table 9 of the spec.
const EC_TABLE = {
  L: [
    [7, 1, 19, 0, 0], [10, 1, 34, 0, 0], [15, 1, 55, 0, 0], [20, 1, 80, 0, 0],
    [26, 1, 108, 0, 0], [18, 2, 68, 0, 0], [20, 2, 78, 0, 0], [24, 2, 97, 0, 0],
    [30, 2, 116, 0, 0], [18, 2, 68, 2, 69],
  ],
  M: [
    [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0],
    [24, 2, 43, 0, 0], [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39],
    [22, 3, 36, 2, 37], [26, 4, 43, 1, 44],
  ],
  Q: [
    [13, 1, 13, 0, 0], [22, 1, 22, 0, 0], [18, 2, 17, 0, 0], [26, 2, 24, 0, 0],
    [18, 2, 15, 2, 16], [24, 4, 19, 0, 0], [18, 2, 14, 4, 15], [22, 4, 18, 2, 19],
    [20, 4, 16, 4, 17], [24, 6, 19, 2, 20],
  ],
  H: [
    [17, 1, 9, 0, 0], [28, 1, 16, 0, 0], [22, 2, 13, 0, 0], [16, 4, 9, 0, 0],
    [22, 2, 11, 2, 12], [28, 4, 15, 0, 0], [26, 4, 13, 1, 14], [26, 4, 14, 2, 15],
    [24, 4, 12, 4, 13], [28, 6, 15, 2, 16],
  ],
};

const ALIGNMENT = [
  [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
];

// 2-bit level indicator used inside the format info (yes, M is 00).
const LEVEL_BITS = { L: 1, M: 0, Q: 3, H: 2 };

export const MAX_VERSION = 10;

/* ---------- GF(256) arithmetic for Reed-Solomon ---------- */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d; // primitive polynomial x^8+x^4+x^3+x^2+1
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

const generatorCache = new Map();

// (x - a^0)(x - a^1)...(x - a^(n-1)), highest degree first, leading 1 dropped
function rsGenerator(degree) {
  if (generatorCache.has(degree)) return generatorCache.get(degree);
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  const g = poly.slice(1);
  generatorCache.set(degree, g);
  return g;
}

export function rsRemainder(data, degree) {
  const gen = rsGenerator(degree);
  const rem = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem.shift();
    rem.push(0);
    for (let i = 0; i < degree; i++) rem[i] ^= gfMul(gen[i], factor);
  }
  return rem;
}

/* ---------- data encoding ---------- */

function utf8(text) {
  return Array.from(new TextEncoder().encode(text));
}

function blockInfo(version, level) {
  const [ec, b1, d1, b2, d2] = EC_TABLE[level][version - 1];
  return { ec, b1, d1, b2, d2, dataCodewords: b1 * d1 + b2 * d2 };
}

function countBits(version) {
  return version <= 9 ? 8 : 16; // byte mode
}

function pickVersion(byteLen, level) {
  for (let v = 1; v <= MAX_VERSION; v++) {
    const needed = 4 + countBits(v) + byteLen * 8;
    if (needed <= blockInfo(v, level).dataCodewords * 8) return v;
  }
  throw new Error(`Text too long for a version ${MAX_VERSION} QR at level ${level}`);
}

function buildCodewords(bytes, version, level) {
  const info = blockInfo(version, level);
  const bits = [];
  const push = (value, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };

  push(0b0100, 4); // byte mode
  push(bytes.length, countBits(version));
  for (const b of bytes) push(b, 8);

  const capacity = info.dataCodewords * 8;
  push(0, Math.min(4, capacity - bits.length)); // terminator
  while (bits.length % 8) bits.push(0);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    data.push(byte);
  }
  for (let pad = 0xec; data.length < info.dataCodewords; pad ^= 0xec ^ 0x11) data.push(pad);

  // split into blocks, compute ECC for each one
  const blocks = [];
  let offset = 0;
  const groups = [[info.b1, info.d1], [info.b2, info.d2]];
  for (const [count, size] of groups) {
    for (let i = 0; i < count; i++) {
      const chunk = data.slice(offset, offset + size);
      offset += size;
      blocks.push({ data: chunk, ecc: rsRemainder(chunk, info.ec) });
    }
  }

  // interleave: first byte of every block, then second byte, ...
  const out = [];
  const longest = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < longest; i++) {
    for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
  }
  for (let i = 0; i < info.ec; i++) {
    for (const b of blocks) out.push(b.ecc[i]);
  }
  return out;
}

/* ---------- matrix ---------- */

class Grid {
  constructor(version) {
    this.size = version * 4 + 17;
    this.version = version;
    // true = dark module
    this.cells = Array.from({ length: this.size }, () => new Array(this.size).fill(false));
    this.reserved = Array.from({ length: this.size }, () => new Array(this.size).fill(false));
  }

  fixed(row, col, dark) {
    this.cells[row][col] = dark;
    this.reserved[row][col] = true;
  }

  drawFunctionPatterns() {
    const n = this.size;

    // timing lines
    for (let i = 0; i < n; i++) {
      this.fixed(6, i, i % 2 === 0);
      this.fixed(i, 6, i % 2 === 0);
    }

    // three finders plus their white separator
    this.finder(3, 3);
    this.finder(3, n - 4);
    this.finder(n - 4, 3);

    // alignment patterns, skipping the three spots that hit a finder
    const pos = ALIGNMENT[this.version - 1];
    for (const r of pos) {
      for (const c of pos) {
        const nearFinder =
          (r === 6 && c === 6) || (r === 6 && c === pos.at(-1)) || (r === pos.at(-1) && c === 6);
        if (!nearFinder) this.alignment(r, c);
      }
    }

    // reserve format area now (real bits are written after masking)
    this.writeFormat(0, 'L');
    if (this.version >= 7) this.writeVersion();
  }

  finder(cr, cc) {
    for (let dr = -4; dr <= 4; dr++) {
      for (let dc = -4; dc <= 4; dc++) {
        const r = cr + dr;
        const c = cc + dc;
        if (r < 0 || c < 0 || r >= this.size || c >= this.size) continue;
        const d = Math.max(Math.abs(dr), Math.abs(dc));
        this.fixed(r, c, d !== 2 && d !== 4);
      }
    }
  }

  alignment(cr, cc) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        this.fixed(cr + dr, cc + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
      }
    }
  }

  writeFormat(mask, level) {
    const n = this.size;
    const data = (LEVEL_BITS[level] << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (i) => ((bits >>> i) & 1) === 1;

    // copy 1, around the top-left finder
    for (let i = 0; i <= 5; i++) this.fixed(i, 8, bit(i));
    this.fixed(7, 8, bit(6));
    this.fixed(8, 8, bit(7));
    this.fixed(8, 7, bit(8));
    for (let i = 9; i < 15; i++) this.fixed(8, 14 - i, bit(i));

    // copy 2, split between top-right and bottom-left
    for (let i = 0; i < 8; i++) this.fixed(8, n - 1 - i, bit(i));
    for (let i = 8; i < 15; i++) this.fixed(n - 15 + i, 8, bit(i));
    this.fixed(n - 8, 8, true); // the "dark module", always on
  }

  writeVersion() {
    let rem = this.version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (this.version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = this.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.fixed(b, a, dark);
      this.fixed(a, b, dark);
    }
  }

  placeData(codewords) {
    const n = this.size;
    let bitIndex = 0;
    const total = codewords.length * 8;

    // two-column strips from the right edge, alternating up and down
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5; // skip the vertical timing line
      const upward = ((right + 1) & 2) === 0;
      for (let step = 0; step < n; step++) {
        const row = upward ? n - 1 - step : step;
        for (let k = 0; k < 2; k++) {
          const col = right - k;
          if (this.reserved[row][col]) continue;
          // anything left over (remainder bits) stays light
          if (bitIndex < total) {
            const byte = codewords[bitIndex >>> 3];
            this.cells[row][col] = ((byte >>> (7 - (bitIndex & 7))) & 1) === 1;
            bitIndex++;
          }
        }
      }
    }
  }

  applyMask(mask) {
    const test = MASKS[mask];
    for (let r = 0; r < this.size; r++) {
      for (let c = 0; c < this.size; c++) {
        if (!this.reserved[r][c] && test(r, c)) this.cells[r][c] = !this.cells[r][c];
      }
    }
  }
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/* ---------- mask scoring (section 8.8.2 of the spec) ---------- */

const FINDER_LIKE_A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
const FINDER_LIKE_B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];

export function penalty(cells) {
  const n = cells.length;
  let score = 0;

  const line = (get) => {
    // rule 1: runs of 5+ same colour
    let run = 1;
    for (let i = 1; i < n; i++) {
      if (get(i) === get(i - 1)) {
        run++;
      } else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    if (run >= 5) score += run - 2;

    // rule 3: 1:1:3:1:1 finder look-alikes with 4 light modules on one side
    const at = (i) => (i < 0 || i >= n ? 0 : get(i) ? 1 : 0);
    for (let i = -4; i < n; i++) {
      let a = true;
      let b = true;
      for (let k = 0; k < 11 && (a || b); k++) {
        const v = at(i + k);
        if (v !== FINDER_LIKE_A[k]) a = false;
        if (v !== FINDER_LIKE_B[k]) b = false;
      }
      if (a) score += 40;
      if (b) score += 40;
    }
  };

  for (let r = 0; r < n; r++) line((i) => cells[r][i]);
  for (let c = 0; c < n; c++) line((i) => cells[i][c]);

  // rule 2: 2x2 blocks of one colour
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = cells[r][c];
      if (v === cells[r][c + 1] && v === cells[r + 1][c] && v === cells[r + 1][c + 1]) score += 3;
    }
  }

  // rule 4: overall dark/light balance
  let dark = 0;
  for (const row of cells) for (const v of row) if (v) dark++;
  const pct = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;

  return score;
}

/* ---------- public API ---------- */

/**
 * Encode text into a QR matrix.
 * @returns {{ size:number, version:number, level:string, mask:number, modules:boolean[][] }}
 */
export function encodeQR(text, { level = 'M', mask = -1 } = {}) {
  if (!EC_TABLE[level]) throw new Error(`Unknown error correction level: ${level}`);
  const bytes = utf8(text);
  const version = pickVersion(bytes.length, level);
  const codewords = buildCodewords(bytes, version, level);

  const base = new Grid(version);
  base.drawFunctionPatterns();
  base.placeData(codewords);

  const candidates = mask >= 0 ? [mask] : [0, 1, 2, 3, 4, 5, 6, 7];
  let best = null;
  for (const m of candidates) {
    const g = new Grid(version);
    g.cells = base.cells.map((row) => row.slice());
    g.reserved = base.reserved.map((row) => row.slice());
    g.applyMask(m);
    g.writeFormat(m, level);
    const score = penalty(g.cells);
    if (!best || score < best.score) best = { grid: g, mask: m, score };
  }

  return {
    size: best.grid.size,
    version,
    level,
    mask: best.mask,
    modules: best.grid.cells,
  };
}

/**
 * SVG markup for a QR matrix. One <path> with a sub-path per dark module
 * row-run, which keeps the DOM tiny compared to one <rect> per module.
 */
export function toSvg(qr, { border = 4, dark = '#000', light = '#fff' } = {}) {
  const dim = qr.size + border * 2;
  let d = '';
  for (let r = 0; r < qr.size; r++) {
    let c = 0;
    while (c < qr.size) {
      if (!qr.modules[r][c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < qr.size && qr.modules[r][c]) c++;
      d += `M${start + border} ${r + border}h${c - start}v1h-${c - start}z`;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges">` +
    `<rect width="100%" height="100%" fill="${light}"/>` +
    `<path d="${d}" fill="${dark}"/></svg>`
  );
}
