// Building and checking UPI payment links.
//
// Reference: NPCI "UPI Linking Specs" (v1.6). A payment QR is just this URI
// encoded into a QR code, e.g.
//   upi://pay?pa=shop@okicici&pn=Sharma%20Stores&am=250.00&cu=INR&tn=Order%2042
//
// pa = payee address (VPA)   pn = payee name   am = amount
// cu = currency (INR only)   tn = note         tr = reference id

// handle@psp. Handle: letters, digits, dot, hyphen, underscore.
// PSP part: letters first, then letters/digits (okaxis, ybl, paytm, upi ...)
const VPA_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/;

// Default per-transaction cap for normal P2P UPI. Some categories (tax,
// hospitals, IPOs) have higher limits but this demo doesn't need those.
export const UPI_P2P_LIMIT = 100000;

export function isValidVpa(vpa) {
  return typeof vpa === 'string' && VPA_RE.test(vpa.trim());
}

/**
 * Returns an error message for a bad amount, or '' if it is fine.
 * Empty amount is allowed: the payer then types it in their app.
 */
export function amountError(raw) {
  const text = String(raw ?? '').trim();
  if (text === '') return '';
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return 'Use a number with at most 2 decimals';
  const value = Number(text);
  if (value <= 0) return 'Amount must be more than zero';
  if (value > UPI_P2P_LIMIT) return `UPI P2P limit is ₹${UPI_P2P_LIMIT.toLocaleString('en-IN')}`;
  return '';
}

// Spaces become %20, not '+'. The spec says values are URL-encoded and '+'
// is a form-encoding convention that not every UPI app decodes as a space.
const enc = (s) => encodeURIComponent(s);

export function buildUpiUri({ vpa, name, amount, note, ref } = {}) {
  if (!isValidVpa(vpa)) throw new Error('Invalid UPI ID');
  const err = amountError(amount);
  if (err) throw new Error(err);

  // pa goes in unescaped: some older apps fail to match an encoded '@'.
  // It is safe because the regex above only allows URL-safe characters.
  const parts = [`pa=${vpa.trim()}`];
  if (name && name.trim()) parts.push(`pn=${enc(name.trim().slice(0, 50))}`);
  if (amount !== undefined && String(amount).trim() !== '') {
    parts.push(`am=${Number(amount).toFixed(2)}`);
  }
  parts.push('cu=INR');
  if (note && note.trim()) parts.push(`tn=${enc(note.trim().slice(0, 80))}`);
  if (ref && ref.trim()) parts.push(`tr=${enc(ref.trim())}`);

  return `upi://pay?${parts.join('&')}`;
}

/** Inverse of buildUpiUri, mainly so the tests can round-trip. */
export function parseUpiUri(uri) {
  const m = /^upi:\/\/pay\?(.*)$/i.exec(uri);
  if (!m) return null;
  const out = {};
  for (const pair of m[1].split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const key = eq === -1 ? pair : pair.slice(0, eq);
    const val = eq === -1 ? '' : pair.slice(eq + 1);
    out[key] = decodeURIComponent(val);
  }
  return out;
}
