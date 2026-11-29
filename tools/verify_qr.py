"""
Cross-check js/qr.js against an independent decoder.

Generates QR codes for a spread of inputs (every EC level, every mask,
versions 1-10, ASCII + UTF-8), rasterises them and decodes them with
zxing-cpp. Any mismatch is printed.

    pip install zxing-cpp numpy
    python3 tools/verify_qr.py
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import zxingcpp

ROOT = Path(__file__).resolve().parent.parent

NODE_SCRIPT = r"""
import { encodeQR } from './js/qr.js';
const texts = [
  'A',
  'upi://pay?pa=test@example&cu=INR',
  'upi://pay?pa=shop.42@okaxis&pn=Sharma%20General%20Stores&am=1250.00&cu=INR&tn=Invoice%20INV-2024-0042',
  'Hindi + rupee: नमस्ते ₹500',
  'x'.repeat(40), 'x'.repeat(80), 'x'.repeat(120), 'x'.repeat(160), 'x'.repeat(200), 'x'.repeat(260),
];
const out = [];
for (const text of texts) {
  for (const level of ['L', 'M', 'Q', 'H']) {
    for (let mask = -1; mask < 8; mask++) {
      let q;
      try { q = encodeQR(text, { level, mask }); } catch { continue; } // too long for this level
      out.push({ text, level, mask: q.mask, version: q.version,
                 rows: q.modules.map(r => r.map(v => (v ? '1' : '0')).join('')) });
    }
  }
}
console.log(JSON.stringify(out));
"""


def main():
    raw = subprocess.run(
        ["node", "--input-type=module", "-e", NODE_SCRIPT],
        cwd=ROOT, capture_output=True, text=True, check=True,
    ).stdout
    cases = json.loads(raw)

    failures = 0
    for c in cases:
        m = np.array([[ch == "1" for ch in row] for row in c["rows"]], dtype=np.uint8)
        img = np.pad(1 - m, 4, constant_values=1) * 255          # dark=0, quiet zone=white
        img = np.kron(img, np.ones((6, 6), dtype=np.uint8))      # 6px per module
        found = zxingcpp.read_barcodes(img)
        text = found[0].text if found else None
        if text != c["text"]:
            failures += 1
            print(f"FAIL v{c['version']}-{c['level']} mask {c['mask']}: {c['text'][:30]!r} -> {text!r}")

    versions = sorted({c["version"] for c in cases})
    print(f"{len(cases) - failures}/{len(cases)} decoded correctly "
          f"(versions {versions[0]}-{versions[-1]}, levels L/M/Q/H, masks 0-7)")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
