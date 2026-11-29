import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sipFutureValue,
  sipSchedule,
  lumpsumFutureValue,
  emi,
  fdMaturity,
  inflationAdjusted,
  formatINR,
  formatCompactINR,
} from '../js/finance.js';

const close = (actual, expected, tol = 1) =>
  assert.ok(Math.abs(actual - expected) <= tol, `expected ~${expected}, got ${actual}`);

test('SIP: 5000/month at 12% for 10 years', () => {
  // 5000 * ((1.01^120 - 1) / 0.01) * 1.01 = 11,61,695
  close(sipFutureValue(5000, 12, 10), 1161695);
});

test('SIP with 0% return is just the sum of instalments', () => {
  assert.equal(sipFutureValue(1000, 0, 2), 24000);
});

test('SIP schedule without step-up ends where the closed form does', () => {
  for (const [p, r, y] of [[500, 8, 1], [5000, 12, 10], [25000, 15, 25]]) {
    const last = sipSchedule(p, r, y).at(-1);
    close(last.value, sipFutureValue(p, r, y), 0.01);
    assert.equal(last.invested, p * 12 * y);
  }
});

test('step-up SIP invests more and ends higher', () => {
  const flat = sipSchedule(5000, 12, 10).at(-1);
  const stepped = sipSchedule(5000, 12, 10, 10).at(-1);
  // 5000*12 * (1 + 1.1 + ... + 1.1^9)
  close(stepped.invested, 60000 * ((1.1 ** 10 - 1) / 0.1), 0.01);
  assert.ok(stepped.value > flat.value);
});

test('lumpsum compounds yearly', () => {
  close(lumpsumFutureValue(100000, 10, 2), 121000, 0.001);
});

test('EMI for a 5 lakh loan, 8.5%, 60 months', () => {
  const r = emi(500000, 8.5, 60);
  close(r.emi, 10258.27, 0.01);
  close(r.total, r.emi * 60, 0.001);
  close(r.interest, r.total - 500000, 0.001);
});

test('EMI at 0% interest splits the principal evenly', () => {
  assert.equal(emi(120000, 0, 12).emi, 10000);
});

test('FD maturity with quarterly compounding', () => {
  const { maturity, interest } = fdMaturity(100000, 9.5, 3);
  close(maturity, 132533.9, 0.1);
  close(interest, 32533.9, 0.1);
});

test('inflation adjustment', () => {
  close(inflationAdjusted(121000, 10, 2), 100000, 0.001);
});

test('Indian digit grouping', () => {
  assert.equal(formatINR(0), '₹0');
  assert.equal(formatINR(999), '₹999');
  assert.equal(formatINR(1000), '₹1,000');
  assert.equal(formatINR(100000), '₹1,00,000');
  assert.equal(formatINR(12345678), '₹1,23,45,678');
  assert.equal(formatINR(-1234567.5, { decimals: 2 }), '-₹12,34,567.50');
  assert.equal(formatINR(52000, { symbol: false }), '52,000');
});

test('compact lakh / crore labels', () => {
  assert.equal(formatCompactINR(1161695), '₹11.6L');
  assert.equal(formatCompactINR(100000), '₹1L');
  assert.equal(formatCompactINR(24000000), '₹2.4Cr');
  assert.equal(formatCompactINR(52000), '₹52K');
  assert.equal(formatCompactINR(450), '₹450');
});
