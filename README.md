# PhonePe Web Clone

[![Live demo](https://img.shields.io/badge/demo-live-5f259f)](https://aranya2801.github.io/Build-PhonePe-Website-Web-Development/)

A front-end study of the PhonePe landing page, built with plain HTML, CSS and JavaScript (no frameworks, no build step).

It started as a Bootstrap layout exercise and grew into something a bit more useful. The two parts I spent most time on are:

- **A UPI QR generator** that builds a `upi://pay` link and turns it into a QR code using an encoder I wrote from the QR spec (`js/qr.js`). Nothing is sent to a server or a QR API.
- **SIP, EMI and FD calculators** with a step-up option, an inflation toggle, a growth chart and a year-wise table. The maths lives in `js/finance.js` and is unit tested.

**Live demo:** [aranya2801.github.io/Build-PhonePe-Website-Web-Development](https://aranya2801.github.io/Build-PhonePe-Website-Web-Development/)

> This is an unofficial study project. It is not affiliated with PhonePe and no real payment happens on the page.

![Desktop, light theme](docs/screenshots/desktop-light.png)

| UPI QR generator | SIP calculator (15 yrs, 10% step-up) |
|---|---|
| ![UPI QR](docs/screenshots/upi-qr.png) | ![SIP](docs/screenshots/sip-calculator.png) |

| Dark theme | Mobile |
|---|---|
| ![Dark](docs/screenshots/desktop-dark.png) | <img src="docs/screenshots/mobile.png" width="260" alt="Mobile"> |

## Running it

The JS uses ES modules, so it has to be served over HTTP (opening `index.html` straight from disk won't load the scripts).

```bash
git clone https://github.com/Aranya2801/Build-PhonePe-Website-Web-Development.git
cd Build-PhonePe-Website-Web-Development
python3 -m http.server 8000      # or: npx serve .
```

Then open http://localhost:8000.

## Tests

```bash
npm test                         # node --test, no dependencies needed (Node 18+)
```

24 tests cover the finance functions, UPI link building/validation and the QR encoder (Reed-Solomon against a known worked example, version selection, finder patterns, format bits).

To check the QR encoder against an independent decoder:

```bash
pip install zxing-cpp numpy
python3 tools/verify_qr.py
# 288/288 decoded correctly (versions 1-10, levels L/M/Q/H, masks 0-7)
```

## How the UPI QR part works

A shop QR is just a URI like

```
upi://pay?pa=ravi.kumar@okaxis&pn=Ravi%20Kumar&am=499.00&cu=INR&tn=Book%20club%20June
```

drawn as a QR code. `js/upi.js` validates the UPI ID and amount, then builds that string following NPCI's linking spec. `js/qr.js` encodes it:

1. UTF-8 bytes in byte mode, pick the smallest version (1-10) that fits the chosen error correction level
2. add terminator and `0xEC 0x11` padding, split into blocks
3. Reed-Solomon error correction over GF(256) for each block, then interleave
4. place function patterns (finders, timing, alignment, version info), fill data in the zigzag order
5. try all 8 masks, score each with the 4 penalty rules, keep the lowest
6. write the format bits and render as one SVG `<path>`

The PNG download draws straight from the module matrix onto a canvas.

More detail, and the reasoning behind a few choices, is in [docs/NOTES.md](docs/NOTES.md).

## Project layout

```
index.html              page markup
css/base.css            colour tokens (light + dark), reset, buttons
css/sections.css        layout for each section
js/app.js               UI wiring: theme, nav, QR form, calculators, chart
js/qr.js                QR encoder (byte mode, v1-10, L/M/Q/H)
js/upi.js               UPI link builder and validators
js/finance.js           SIP / EMI / FD / inflation maths, INR formatting
sw.js                   service worker, caches the app shell for offline use
manifest.webmanifest    PWA manifest
tests/                  node:test unit tests
tools/verify_qr.py      decodes generated QRs with zxing-cpp
docs/                   notes and screenshots
```

## Lighthouse

Measured with Lighthouse 12 against `localhost`, so network timings will be a bit worse on GitHub Pages.

| | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|
| Mobile (simulated throttling) | 99 | 100 | 100 | 100 |
| Desktop | 100 | 100 | 100 | 100 |

Mobile: FCP 1.4 s, LCP 1.7 s, TBT 0 ms, CLS 0. Total JS is about 34 KB unminified.

## Things I'd still like to add

- alphanumeric/numeric QR modes and versions above 10 (not needed for UPI links, but for completeness)
- a decoder side: read a UPI QR from the camera and show the parsed fields
- a proper XIRR calculator for irregular investments

## License

MIT, see [LICENSE](LICENSE).

PhonePe and its logo are trademarks of PhonePe Pvt. Ltd. The logo on this page is a simple placeholder, not theirs. All rates and figures on the page are sample values for the demo.
