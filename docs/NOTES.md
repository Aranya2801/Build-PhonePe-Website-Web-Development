# Notes

Working notes on the less obvious parts of the project.

## 1. Why write a QR encoder?

The easy option is an image URL like `api.qrserver.com/?data=upi://pay?pa=...`. That sends the user's UPI ID and name to a third party on every keystroke, and the QR stops working offline. A QR encoder for byte mode up to version 10 is around 400 lines, so it seemed worth doing properly.

### Scope

| | Supported |
|---|---|
| Modes | byte (UTF-8) |
| Versions | 1-10 (21x21 up to 57x57 modules) |
| EC levels | L, M, Q, H |
| Max payload | 271 bytes at L, 213 at M, 151 at Q, 119 at H |

A UPI link with a name, amount and note is usually 80-150 bytes, which ends up somewhere between version 4 and 8 at level M.

### Details that are easy to get wrong

- **The 2-bit level code is not in order.** L = 01, M = 00, Q = 11, H = 10. Using 0,1,2,3 gives QR codes that look fine but don't scan.
- **Character count length changes at version 10.** Byte mode uses an 8-bit count for versions 1-9 and 16 bits from version 10 onwards.
- **Format bits are written twice**, in two different layouts (one split around the top-left finder, one split between the other two finders). The test in `tests/qr.test.js` reads both copies back and checks they agree.
- **Alignment patterns at the corners overlap finders** and must be skipped, but the ones on row/column 6 in the middle are kept (from version 7 on).
- **Remainder bits** (7 at versions 2-6) don't need special code if the placement loop simply leaves unused data modules light.

### How it was checked

1. Reed-Solomon output is compared with the "HELLO WORLD" 1-M example (`[196, 35, 39, 119, 235, 215, 231, 226, 93, 23]`).
2. Structural tests: size = 17 + 4v, finder patterns, dark module, both format-info copies decode to the right level and mask.
3. `tools/verify_qr.py` generates 288 codes (10 inputs x 4 levels x auto + 8 forced masks, where they fit) and decodes them with zxing-cpp. All 288 round-trip.
4. A screenshot of the QR card taken in headless Chrome also decodes back to the exact URI, so the SVG rendering (quiet zone, crisp edges) is fine too.

### Mask selection

All 8 masks are applied and scored with the four penalty rules from the spec:

1. runs of 5+ same-colour modules in a row/column: 3 + (run - 5)
2. each 2x2 block of one colour: 3
3. each `1011101` finder look-alike with 4 light modules on one side: 40
4. dark ratio: 10 for every 5% away from 50%

Rule 3 is implemented as a straight scan for the two 11-module patterns, treating outside the symbol as light. Any mask decodes correctly; the penalty only makes scanning more reliable.

## 2. UPI links

Fields used (from NPCI's UPI linking spec):

| Key | Meaning | Notes |
|---|---|---|
| `pa` | payee VPA | required, left unescaped (only `[a-zA-Z0-9._-]` and `@` are allowed by the validator anyway) |
| `pn` | payee name | trimmed to 50 chars |
| `am` | amount | always 2 decimals; omitted means the payer types it |
| `cu` | currency | always `INR` |
| `tn` | note | trimmed to 80 chars |

Spaces are encoded as `%20`, not `+`. `+` for space is an HTML form convention and not every app decodes it that way.

Amounts are capped at ₹1,00,000, the usual per-transaction P2P limit.

The default UPI ID on the page is `test@example`. `example` is not a real PSP handle, so the default QR can't accidentally point at a real person's account.

## 3. Calculator maths

### SIP

Indian SIP calculators treat each instalment as paid at the *start* of the month (annuity due):

```
FV = P x [((1 + i)^n - 1) / i] x (1 + i)      i = r / 12 / 100,  n = 12 x years
```

For ₹5,000/month at 12% for 10 years that is ₹11,61,695. Dropping the final `(1 + i)` gives ₹11,50,193, which is why different websites sometimes show slightly different numbers for the "same" SIP.

Step-up SIP has no neat closed form, so `sipSchedule()` just simulates month by month and raises the instalment every 12 months. A test checks that with 0% step-up the simulation matches the closed form to the paisa.

The inflation toggle divides each year's value by `1.06^year`.

### EMI

Standard reducing-balance formula, `EMI = P r (1+r)^n / ((1+r)^n - 1)`. ₹5,00,000 at 8.5% for 60 months = **₹10,258**.

### FD

Quarterly compounding, since that is what most Indian banks use for cumulative FDs: ₹1,00,000 at 9.5% for 3 years = **₹1,32,534**.

(The old README had ₹10,254 and ₹1,32,298 for these two. Both were wrong; the tests now pin the correct values.)

### Indian number format

`Intl.NumberFormat('en-IN')` gives `12,34,567`, but Node builds without full ICU fall back to `1,234,567`, which made the tests flaky between machines. `formatINR()` does the lakh/crore grouping with a regex instead.

## 4. What changed in the v3 rewrite

The previous version of this repo referenced `src/styles/*.css` and `src/js/*.js`, which were never committed, so the live page loaded with no styles and the loading screen never went away. The README also described files, tests and a CI workflow that didn't exist, and the screenshots were mock-ups rather than the actual page.

The rewrite:

- moved to `css/` and `js/` that actually exist, with relative paths so it works under the GitHub Pages sub-path
- replaced the fake QR drawing with a real encoder
- removed the custom cursor, loading screen and confetti (they hurt accessibility and LCP and didn't add much)
- removed made-up testimonials and "live" prices that were just random numbers; sample data is labelled as sample data
- fixed the service worker, which tried to precache files that didn't exist (so install always failed)
- added tests, real screenshots and measured Lighthouse numbers

## 5. Accessibility

- skip link, visible focus ring, `prefers-reduced-motion` respected
- tabs follow the WAI-ARIA tabs pattern (arrow keys move between SIP/EMI/FD)
- the gold calculator uses a native `<dialog>`, so focus trapping and Esc work for free
- slider values are shown in `<output>` elements next to their labels
- form errors are announced through `aria-live`
- colour contrast passes in both themes (Lighthouse a11y 100)
