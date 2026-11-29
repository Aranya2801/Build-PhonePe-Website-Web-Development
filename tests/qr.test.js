import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeQR, rsRemainder, toSvg } from '../js/qr.js';

test('Reed-Solomon matches the worked example (HELLO WORLD, 1-M)', () => {
  // data + expected ECC from the well known thonky.com walkthrough
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(rsRemainder(data, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('picks the smallest version that fits', () => {
  assert.equal(encodeQR('hi', { level: 'M' }).version, 1);
  assert.equal(encodeQR('x'.repeat(14), { level: 'M' }).version, 1); // 1-M holds 14 bytes
  assert.equal(encodeQR('x'.repeat(15), { level: 'M' }).version, 2);
  assert.equal(encodeQR('x'.repeat(213), { level: 'M' }).version, 10);
  assert.throws(() => encodeQR('x'.repeat(214), { level: 'M' }));
});

test('size is 17 + 4 * version', () => {
  for (const len of [1, 30, 60, 100, 150]) {
    const q = encodeQR('a'.repeat(len), { level: 'L' });
    assert.equal(q.size, 17 + 4 * q.version);
    assert.equal(q.modules.length, q.size);
  }
});

test('finder patterns are where they should be', () => {
  const q = encodeQR('upi://pay?pa=test@example&cu=INR');
  const m = q.modules;
  const n = q.size;
  const expectFinder = (r0, c0) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        assert.equal(m[r0 + r][c0 + c], ring !== 2, `finder at ${r0},${c0}`);
      }
    }
  };
  expectFinder(0, 0);
  expectFinder(0, n - 7);
  expectFinder(n - 7, 0);
  assert.equal(m[n - 8][8], true, 'dark module');
});

test('both copies of the format info agree and decode to level + mask', () => {
  const levelBits = { L: 1, M: 0, Q: 3, H: 2 };
  for (const level of ['L', 'M', 'Q', 'H']) {
    const q = encodeQR('format check', { level });
    const m = q.modules;
    const n = q.size;
    const bit = (v, i) => (v ? 1 << i : 0);

    let a = 0;
    for (let i = 0; i <= 5; i++) a |= bit(m[i][8], i);
    a |= bit(m[7][8], 6) | bit(m[8][8], 7) | bit(m[8][7], 8);
    for (let i = 9; i < 15; i++) a |= bit(m[8][14 - i], i);

    let b = 0;
    for (let i = 0; i < 8; i++) b |= bit(m[8][n - 1 - i], i);
    for (let i = 8; i < 15; i++) b |= bit(m[n - 15 + i][8], i);

    assert.equal(a, b);
    const data = (a ^ 0x5412) >>> 10;
    assert.equal(data >>> 3, levelBits[level]);
    assert.equal(data & 7, q.mask);
  }
});

test('forced mask is respected', () => {
  for (let mask = 0; mask < 8; mask++) {
    assert.equal(encodeQR('mask', { mask }).mask, mask);
  }
});

test('SVG output has a quiet zone and one path', () => {
  const q = encodeQR('svg');
  const svg = toSvg(q);
  assert.match(svg, new RegExp(`viewBox="0 0 ${q.size + 8} ${q.size + 8}"`));
  assert.equal(svg.match(/<path/g).length, 1);
});
