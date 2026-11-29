import { encodeQR, toSvg } from './qr.js';
import { buildUpiUri, isValidVpa, amountError } from './upi.js';
import {
  sipSchedule,
  emi,
  fdMaturity,
  inflationAdjusted,
  formatINR,
  formatCompactINR,
} from './finance.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ---------------- theme ---------------- */

function setupTheme() {
  const btn = $('#theme-toggle');
  const root = document.documentElement;

  const sync = () => {
    const dark = root.dataset.theme === 'dark';
    btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    $('meta[name="theme-color"]').content = dark ? '#120e1c' : '#5f259f';
  };

  btn.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('theme', root.dataset.theme);
    } catch {
      /* private mode, ignore */
    }
    sync();
    // chart colours come from CSS vars, but the SVG text needs a redraw
    renderSip();
  });
  sync();
}

/* ---------------- nav ---------------- */

function setupNav() {
  const menuBtn = $('#menu-btn');
  const links = $('#nav-links');

  const close = () => {
    links.classList.remove('open');
    menuBtn.setAttribute('aria-expanded', 'false');
  };

  menuBtn.addEventListener('click', () => {
    const open = links.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  links.addEventListener('click', (e) => {
    if (e.target.closest('a')) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  // highlight the section currently in view
  const anchors = $$('a', links);
  const sections = anchors.map((a) => $(a.getAttribute('href'))).filter(Boolean);
  const spy = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const link = anchors.find((a) => a.getAttribute('href') === `#${entry.target.id}`);
        if (entry.isIntersecting) {
          anchors.forEach((a) => a.classList.toggle('active', a === link));
        } else {
          link.classList.remove('active');
        }
      }
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );
  sections.forEach((s) => spy.observe(s));
}

function setupReveal() {
  const items = $$('.reveal');
  if (!('IntersectionObserver' in window)) {
    items.forEach((el) => el.classList.add('in'));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      }
    },
    { threshold: 0.15 },
  );
  items.forEach((el) => io.observe(el));
}

/* ---------------- toast ---------------- */

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ---------------- UPI QR ---------------- */

let currentQr = null;
let currentUri = '';

function setupQr() {
  const form = $('#qr-form');
  const fields = {
    vpa: $('#vpa'),
    name: $('#payee'),
    amount: $('#amount'),
    note: $('#note'),
    level: $('#level'),
  };

  const update = () => {
    const vpa = fields.vpa.value.trim();
    const vpaMsg = vpa && !isValidVpa(vpa) ? 'Looks like name@bank, e.g. ravi@okaxis' : '';
    const amtMsg = amountError(fields.amount.value);

    $('#vpa-error').textContent = vpaMsg;
    $('#amount-error').textContent = amtMsg;
    fields.vpa.setAttribute('aria-invalid', String(Boolean(vpaMsg) || !vpa));
    fields.amount.setAttribute('aria-invalid', String(Boolean(amtMsg)));

    const box = $('#qr-box');
    if (!vpa || vpaMsg || amtMsg) {
      box.classList.add('error');
      box.textContent = !vpa ? 'Enter a UPI ID to generate the QR' : 'Fix the highlighted field';
      currentQr = null;
      currentUri = '';
      $('#qr-uri').textContent = '';
      return;
    }

    currentUri = buildUpiUri({
      vpa,
      name: fields.name.value,
      amount: fields.amount.value,
      note: fields.note.value,
    });
    currentQr = encodeQR(currentUri, { level: fields.level.value });

    box.classList.remove('error');
    box.innerHTML = toSvg(currentQr, { border: 2, dark: '#1c1530' });
    $('#qr-name').textContent = fields.name.value.trim() || 'Payee';
    $('#qr-vpa').textContent = vpa;
    $('#qr-meta').textContent = `v${currentQr.version} · ${currentQr.level} · mask ${currentQr.mask}`;
    $('#qr-uri').textContent = currentUri;
  };

  form.addEventListener('input', update);
  form.addEventListener('submit', (e) => e.preventDefault());

  $('#copy-uri').addEventListener('click', async () => {
    if (!currentUri) return;
    try {
      await navigator.clipboard.writeText(currentUri);
      toast('UPI link copied');
    } catch {
      toast('Copy failed, select the link manually');
    }
  });

  $('#download-qr').addEventListener('click', () => {
    if (!currentQr) return;
    downloadPng(currentQr, `upi-qr-${fields.vpa.value.trim().replace(/[^a-z0-9]+/gi, '-')}.png`);
  });

  update();
}

// Draw straight from the module matrix instead of rasterising the SVG,
// which avoids the tainted-canvas / Safari image decode issues.
function downloadPng(qr, filename) {
  const scale = 12;
  const border = 4;
  const px = (qr.size + border * 2) * scale;
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = '#000';
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c]) ctx.fillRect((c + border) * scale, (r + border) * scale, scale, scale);
    }
  }
  canvas.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

/* ---------------- calculators ---------------- */

const num = (id) => Number($(id).value);

function renderSip() {
  const monthly = num('#sip-amount');
  const rate = num('#sip-rate');
  const years = num('#sip-years');
  const step = num('#sip-step');
  const real = $('#sip-inflation').checked;

  $('#sip-amount-out').textContent = formatINR(monthly);
  $('#sip-rate-out').textContent = `${rate}%`;
  $('#sip-years-out').textContent = `${years} year${years > 1 ? 's' : ''}`;
  $('#sip-step-out').textContent = `${step}%`;

  let rows = sipSchedule(monthly, rate, years, step);
  if (real) {
    rows = rows.map((r) => ({ ...r, value: inflationAdjusted(r.value, 6, r.year) }));
  }
  const last = rows.at(-1);
  const gain = last.value - last.invested;

  $('#sip-total').textContent = formatCompactINR(last.value);
  $('#sip-invested').textContent = formatINR(last.invested);
  $('#sip-gain').textContent = formatINR(gain);
  $('#sip-total-full').textContent = formatINR(last.value);

  // donut: invested share drawn on top of the full ring of "value"
  // (when inflation wipes out gains the invested arc just fills the ring)
  const invPct = Math.min(100, (last.invested / last.value) * 100);
  $('#donut-inv').style.strokeDasharray = `${invPct} 100`;
  $('#donut-gain').style.strokeDasharray = '100 0';

  drawGrowthChart(rows);

  $('#sip-table').innerHTML = rows
    .map(
      (r) =>
        `<tr><td>${r.year}</td><td>${formatINR(r.invested)}</td><td>${formatINR(r.value)}</td><td>${formatINR(r.value - r.invested)}</td></tr>`,
    )
    .join('');
}

// Round a tick step to 1, 2, 2.5 or 5 x 10^k so the axis reads ₹5L, ₹10L ...
// instead of ₹3.75L, ₹7.5L
function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * p >= raw) return m * p;
  }
  return 10 * p;
}

function drawGrowthChart(rows) {
  const svg = $('#growth-chart');
  // draw in real pixels so text stays 11px whatever the screen width
  const W = Math.max(280, Math.round(svg.getBoundingClientRect().width) || 640);
  const H = 240;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const pad = { l: 56, r: 12, t: 24, b: 26 };
  const top = Math.max(...rows.map((r) => Math.max(r.value, r.invested)));
  const step = niceStep(top / 4);
  const ticks = Math.ceil(top / step);
  const maxY = step * ticks;
  const n = rows.length;

  const x = (i) => pad.l + (n === 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (n - 1));
  const y = (v) => H - pad.b - (v / maxY) * (H - pad.t - pad.b);
  const path = (key) => rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`).join('');

  let out = '';
  for (let k = 0; k <= ticks; k++) {
    const v = step * k;
    out += `<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/>`;
    out += `<text class="axis" x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end">${k ? formatCompactINR(v) : '0'}</text>`;
  }
  // keep x labels ~60px apart so they don't collide on phones
  const every = Math.max(1, Math.ceil(n / Math.floor((W - pad.l - pad.r) / 60)));
  rows.forEach((r, i) => {
    if (i % every === 0 || i === n - 1) {
      out += `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="middle">Y${r.year}</text>`;
    }
  });

  const valLine = path('value');
  out += `<path class="area-val" d="${valLine}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z"/>`;
  out += `<path class="line-val" d="${valLine}"/>`;
  out += `<path class="line-inv" d="${path('invested')}"/>`;

  out += `<rect x="${pad.l}" y="4" width="10" height="3" style="fill:var(--purple)"/>`;
  out += `<text class="legend" x="${pad.l + 16}" y="10">Invested</text>`;
  out += `<rect x="${pad.l + 90}" y="4" width="10" height="3" style="fill:var(--green)"/>`;
  out += `<text class="legend" x="${pad.l + 106}" y="10">Value</text>`;

  svg.innerHTML = out;
}

function renderEmi() {
  const P = num('#emi-amount');
  const rate = num('#emi-rate');
  const months = num('#emi-months');
  const r = emi(P, rate, months);

  $('#emi-amount-out').textContent = formatINR(P);
  $('#emi-rate-out').textContent = `${rate}%`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  $('#emi-months-out').textContent = `${months} months${months >= 12 ? ` (${y}y${m ? ` ${m}m` : ''})` : ''}`;

  $('#emi-value').textContent = formatINR(r.emi);
  $('#emi-principal').textContent = formatINR(P);
  $('#emi-interest').textContent = formatINR(r.interest);
  $('#emi-total').textContent = formatINR(r.total);
  $('#emi-bar').style.width = `${(P / r.total) * 100}%`;
}

function renderFd() {
  const P = num('#fd-amount');
  const rate = num('#fd-rate');
  const years = num('#fd-years');
  const r = fdMaturity(P, rate, years);

  $('#fd-amount-out').textContent = formatINR(P);
  $('#fd-rate-out').textContent = `${rate}%`;
  $('#fd-years-out').textContent = `${years} year${years > 1 ? 's' : ''}`;
  $('#fd-value').textContent = formatINR(r.maturity);
  $('#fd-principal').textContent = formatINR(P);
  $('#fd-interest').textContent = formatINR(r.interest);
}

function setupCalculators() {
  $('#panel-sip').addEventListener('input', renderSip);
  $('#panel-emi').addEventListener('input', renderEmi);
  $('#panel-fd').addEventListener('input', renderFd);
  renderSip();
  renderEmi();
  renderFd();

  // tabs, with arrow-key support as per the WAI-ARIA tabs pattern
  const tabs = $$('[role="tab"]');
  const select = (tab, focus = false) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      $(`#${t.getAttribute('aria-controls')}`).hidden = !on;
    }
    if (focus) tab.focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') select(tabs[(i + 1) % tabs.length], true);
      if (e.key === 'ArrowLeft') select(tabs[(i - 1 + tabs.length) % tabs.length], true);
    });
  });

  // product card buttons jump to the right calculator
  for (const btn of $$('[data-tab]')) {
    btn.addEventListener('click', () => {
      select($(`#tab-${btn.dataset.tab}`));
      $('#calc').scrollIntoView({ behavior: 'smooth' });
    });
  }
  for (const btn of $$('[data-scroll]')) {
    btn.addEventListener('click', () => {
      select($('#tab-sip'));
      $(btn.dataset.scroll).scrollIntoView({ behavior: 'smooth' });
    });
  }
}

/* ---------------- gold modal ---------------- */

const SAMPLE_GOLD_PER_GRAM = 7500;
const GOLD_GST = 0.03;

function setupGold() {
  const dialog = $('#gold-modal');
  const input = $('#gold-rupees');
  $('#gold-rate-label').textContent = formatINR(SAMPLE_GOLD_PER_GRAM);

  const update = () => {
    const rupees = Math.max(0, Number(input.value) || 0);
    const grams = rupees / (SAMPLE_GOLD_PER_GRAM * (1 + GOLD_GST));
    $('#gold-grams').textContent = `${grams.toFixed(4)} g`;
  };
  input.addEventListener('input', update);
  update();

  $('[data-modal="gold"]').addEventListener('click', () => dialog.showModal());
  // click on the backdrop closes it
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
}

/* ---------------- merchant bars (sample data) ---------------- */

function setupBars() {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const sales = [5200, 6100, 4800, 7300, 8100, 9800, 7020];
  const max = Math.max(...sales);
  $('#bars').innerHTML = sales
    .map((s, i) => `<div style="--h:${(s / max) * 100}%" data-day="${days[i]}" title="${days[i]}: ${formatINR(s)}"></div>`)
    .join('');
}

/* ---------------- service worker ---------------- */

function registerSw() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW registration failed', err));
  });
}

setupTheme();
setupNav();
setupReveal();
setupQr();
setupCalculators();
setupGold();
setupBars();
registerSw();

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(renderSip, 150);
});
