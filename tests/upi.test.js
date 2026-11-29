import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidVpa, amountError, buildUpiUri, parseUpiUri } from '../js/upi.js';

test('VPA validation', () => {
  for (const ok of ['rahul@okaxis', 'shop.42@ybl', 'a_b-c@paytm', '9876543210@upi']) {
    assert.ok(isValidVpa(ok), ok);
  }
  for (const bad of ['', 'rahul', '@ybl', 'r@', 'ra hul@ybl', 'rahul@1bank', 'rahul@ok@axis', 'x@y']) {
    assert.ok(!isValidVpa(bad), bad);
  }
});

test('amount checks', () => {
  assert.equal(amountError(''), '');
  assert.equal(amountError('250'), '');
  assert.equal(amountError('99.5'), '');
  assert.notEqual(amountError('0'), '');
  assert.notEqual(amountError('12.345'), '');
  assert.notEqual(amountError('abc'), '');
  assert.notEqual(amountError('-5'), '');
  assert.notEqual(amountError('100000.01'), '');
});

test('builds a spec-style UPI URI', () => {
  const uri = buildUpiUri({ vpa: 'test@example', name: 'Demo Shop', amount: '250', note: 'Order #42' });
  assert.equal(uri, 'upi://pay?pa=test@example&pn=Demo%20Shop&am=250.00&cu=INR&tn=Order%20%2342');
});

test('omits optional fields', () => {
  assert.equal(buildUpiUri({ vpa: 'test@example' }), 'upi://pay?pa=test@example&cu=INR');
});

test('round trip through parse', () => {
  const input = { vpa: 'test@example', name: 'Ravi & Sons', amount: '1999.9', note: 'rent: june/july' };
  const parsed = parseUpiUri(buildUpiUri(input));
  assert.deepEqual(parsed, {
    pa: 'test@example',
    pn: 'Ravi & Sons',
    am: '1999.90',
    cu: 'INR',
    tn: 'rent: june/july',
  });
});

test('rejects bad input instead of producing a broken link', () => {
  assert.throws(() => buildUpiUri({ vpa: 'nope' }));
  assert.throws(() => buildUpiUri({ vpa: 'a@okaxis', amount: '1e3' }));
});
