// Money maths used by the calculators on the page.
// Everything in here is a pure function so it can be unit tested in Node
// without a browser (see tests/finance.test.js).

/**
 * Future value of a monthly SIP.
 *
 * Indian fund houses / AMFI calculators assume the instalment goes in at the
 * *start* of each month, so this is an annuity-due:
 *   FV = P * [((1 + i)^n - 1) / i] * (1 + i),   i = annualRate / 12 / 100
 */
export function sipFutureValue(monthly, annualRate, years) {
  const n = Math.round(years * 12);
  const i = annualRate / 12 / 100;
  if (n <= 0 || monthly <= 0) return 0;
  if (i === 0) return monthly * n;
  return monthly * ((Math.pow(1 + i, n) - 1) / i) * (1 + i);
}

/**
 * Month-by-month simulation of a SIP with an optional yearly step-up.
 * Returns one row per year so the chart and table can use it directly.
 *
 * With stepUp = 0 the final value matches sipFutureValue() (tested).
 */
export function sipSchedule(monthly, annualRate, years, stepUp = 0) {
  const i = annualRate / 12 / 100;
  const rows = [];
  let value = 0;
  let invested = 0;
  let instalment = monthly;

  for (let m = 1; m <= years * 12; m++) {
    value = (value + instalment) * (1 + i);
    invested += instalment;
    if (m % 12 === 0) {
      rows.push({ year: m / 12, invested, value });
      instalment *= 1 + stepUp / 100;
    }
  }
  return rows;
}

/** One-time investment compounded annually. */
export function lumpsumFutureValue(principal, annualRate, years) {
  return principal * Math.pow(1 + annualRate / 100, years);
}

/**
 * Equated monthly instalment for a reducing-balance loan.
 *   EMI = P * r * (1 + r)^n / ((1 + r)^n - 1)
 */
export function emi(principal, annualRate, months) {
  const r = annualRate / 12 / 100;
  if (months <= 0) return { emi: 0, total: 0, interest: 0 };
  const k = Math.pow(1 + r, months);
  const amount = r === 0 ? principal / months : (principal * r * k) / (k - 1);
  const total = amount * months;
  return { emi: amount, total, interest: total - principal };
}

/**
 * Cumulative FD maturity. Most Indian banks compound quarterly, so that is
 * the default. compounding = times per year.
 */
export function fdMaturity(principal, annualRate, years, compounding = 4) {
  const maturity = principal * Math.pow(1 + annualRate / 100 / compounding, compounding * years);
  return { maturity, interest: maturity - principal };
}

/** What a future amount is worth in today's money. */
export function inflationAdjusted(amount, inflationRate, years) {
  return amount / Math.pow(1 + inflationRate / 100, years);
}

/**
 * Indian digit grouping: 12345678 -> "1,23,45,678".
 * Intl.NumberFormat('en-IN') does this too, but Node builds without full ICU
 * sometimes fall back to 12,345,678, so I do it by hand to keep tests stable.
 */
export function formatINR(amount, { decimals = 0, symbol = true } = {}) {
  const negative = amount < 0;
  const fixed = Math.abs(amount).toFixed(decimals);
  const [whole, frac] = fixed.split('.');

  let grouped = whole;
  if (whole.length > 3) {
    const last3 = whole.slice(-3);
    const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${rest},${last3}`;
  }

  const out = (symbol ? '₹' : '') + grouped + (frac ? `.${frac}` : '');
  return negative ? `-${out}` : out;
}

/** Short form used on the chart axis and the donut centre: ₹11.6L, ₹2.4Cr */
export function formatCompactINR(amount) {
  const abs = Math.abs(amount);
  if (abs >= 1e7) return `₹${trim(amount / 1e7)}Cr`;
  if (abs >= 1e5) return `₹${trim(amount / 1e5)}L`;
  if (abs >= 1e3) return `₹${trim(amount / 1e3)}K`;
  return `₹${Math.round(amount)}`;
}

function trim(x) {
  // 11.60 -> "11.6", 2.00 -> "2"
  const a = Math.abs(x);
  const s = x.toFixed(a >= 100 ? 0 : a >= 10 ? 1 : 2);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}
