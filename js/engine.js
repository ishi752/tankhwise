/*
 * Tankhwise calculation engine. No DOM access, so it runs in the browser and in Node tests.
 * Every rate lives in RULES: when a Budget changes something, this is the only block to edit.
 * All amounts are annual rupees unless a name says "monthly".
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Tankhwise = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const L = 100000;
  const CR = 100 * L;

  const RULES = {
    year: 'FY 2026-27',
    cess: 0.04,
    new: {
      standardDeduction: 75000,
      slabs: [[4 * L, 0], [8 * L, 0.05], [12 * L, 0.10], [16 * L, 0.15], [20 * L, 0.20], [24 * L, 0.25], [Infinity, 0.30]],
      rebateLimit: 12 * L, rebateMax: 60000, rebateMarginalRelief: true,
      surcharge: [[50 * L, 0.10], [1 * CR, 0.15], [2 * CR, 0.25]],
      employerNps: 0.14
    },
    old: {
      standardDeduction: 50000,
      slabs: [[2.5 * L, 0], [5 * L, 0.05], [10 * L, 0.20], [Infinity, 0.30]],
      rebateLimit: 5 * L, rebateMax: 12500, rebateMarginalRelief: false,
      surcharge: [[50 * L, 0.10], [1 * CR, 0.15], [2 * CR, 0.25], [5 * CR, 0.37]],
      employerNps: 0.10
    },
    limits: { c80: 150000, d80: 100000, nps1b: 50000, homeLoan: 200000 },
    pf: { rate: 0.12, wageCeilingMonthly: 25000, epsRate: 0.0833, interest: 8.25 },
    gratuity: 15 / 26 / 12,
    employerRetirementTaxFree: 750000
  };

  /* Professional tax: each function takes monthly salary and returns the tax for a full year. */
  const band = (value, bands) => bands.find(([upTo]) => value <= upTo)[1];
  const STATES = {
    AP: ['Andhra Pradesh', m => 12 * band(m, [[15000, 0], [20000, 150], [Infinity, 200]])],
    AS: ['Assam', m => m <= 15000 ? 0 : m < 25000 ? 2160 : 2496],
    BR: ['Bihar', m => band(m * 12, [[3 * L, 0], [5 * L, 1000], [10 * L, 2000], [Infinity, 2500]])],
    DL: ['Delhi', () => 0],
    GJ: ['Gujarat', m => m <= 12000 ? 0 : 2400],
    HR: ['Haryana', () => 0],
    KA: ['Karnataka', m => m < 25000 ? 0 : 2500],
    // Half-yearly rates from 1 October 2024, G.O.(Rt) 1149/2024/LSGD. Paise are dropped so that
    // 17,999.50 stays below the 18,000 slab; the tiny offset absorbs floating-point error.
    KL: ['Kerala', m => 2 * band(Math.floor(m * 6 + 1e-6), [[11999, 0], [17999, 320], [29999, 450], [44999, 600], [99999, 750], [124999, 1000], [Infinity, 1250]])],
    MP: ['Madhya Pradesh', m => band(m * 12, [[2.25 * L, 0], [3 * L, 1500], [4 * L, 2000], [Infinity, 2500]])],
    MH: ['Maharashtra', m => band(m, [[7500, 0], [10000, 2100], [Infinity, 2500]])],
    OD: ['Odisha', () => 0],
    RJ: ['Rajasthan', () => 0],
    TN: ['Tamil Nadu (Chennai)', m => 2 * band(m * 6, [[21000, 0], [30000, 180], [45000, 425], [60000, 930], [75000, 1025], [Infinity, 1250]])],
    TG: ['Telangana', m => 12 * band(m, [[15000, 0], [20000, 150], [Infinity, 200]])],
    UP: ['Uttar Pradesh', () => 0],
    WB: ['West Bengal', m => 12 * band(m, [[20000, 0], [30000, 100], [50000, 140], [100000, 170], [Infinity, 208]])],
    XX: ['Other / no professional tax', () => 0]
  };

  const DEFAULTS = {
    ctc: 12 * L, variablePct: 10, basicPct: 50, hraPct: 40,
    pfMode: 'capped',          // capped | full | none
    gratuityInCtc: true, employerNpsPct: 0,
    state: 'MH', metro: true, rentMonthly: 20000,
    c80: 0, d80: 0, nps1b: 0, homeLoan: 0,
    regime: 'auto'             // auto | new | old
  };

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));

  /* Slab tax + surcharge for a taxable income, before cess and rebate. */
  function slabTax(income, rules) {
    let tax = 0, from = 0;
    const rows = [];
    for (const [upTo, rate] of rules.slabs) {
      const amount = Math.max(0, Math.min(income, upTo) - from);
      rows.push({ from, upTo, rate, amount, tax: amount * rate });
      tax += amount * rate;
      from = upTo;
    }
    return { tax, rows };
  }

  function withSurcharge(income, rules) {
    const base = slabTax(income, rules).tax;
    let rate = 0, threshold = 0, lowerRate = 0;
    for (const [above, r] of rules.surcharge) {
      if (income > above) { lowerRate = rate; rate = r; threshold = above; }
    }
    if (!rate) return base;
    // Marginal relief: crossing a threshold can never cost more than the income above it.
    const atThreshold = slabTax(threshold, rules).tax * (1 + lowerRate);
    return Math.min(base * (1 + rate), atThreshold + (income - threshold));
  }

  function incomeTax(taxable, regime) {
    const rules = RULES[regime];
    const income = Math.round(Math.max(0, taxable) / 10) * 10;
    const { tax: slab, rows } = slabTax(income, rules);
    let tax = withSurcharge(income, rules);
    const surcharge = tax - slab;
    let rebate = 0;
    if (income <= rules.rebateLimit) rebate = Math.min(tax, rules.rebateMax);
    else if (rules.rebateMarginalRelief) rebate = Math.max(0, tax - (income - rules.rebateLimit));
    tax -= rebate;
    const cess = tax * RULES.cess;
    return { taxable: income, rows, slab, surcharge, rebate, cess, total: Math.round(tax + cess) };
  }

  const pfFor = (basic, mode) =>
    mode === 'none' ? 0
      : RULES.pf.rate * (mode === 'full' ? basic : Math.min(basic, RULES.pf.wageCeilingMonthly * 12));

  /* Split CTC into payslip components. Basic shrinks if the employer costs would not fit. */
  function structure(input) {
    const ctc = Math.max(0, Number(input.ctc) || 0);
    const variable = ctc * clamp(input.variablePct, 0, 60) / 100;
    const costs = b => {
      const employerPf = pfFor(b, input.pfMode);
      const gratuity = input.gratuityInCtc ? b * RULES.gratuity : 0;
      const employerNps = b * clamp(input.employerNpsPct, 0, 14) / 100;
      return { employerPf, gratuity, employerNps, total: employerPf + gratuity + employerNps };
    };
    const fixedCtc = ctc - variable;
    let basic = Math.min(ctc * clamp(input.basicPct, 10, 80) / 100, fixedCtc);
    let basicReduced = false;
    if (basic + costs(basic).total > fixedCtc) {
      let lo = 0, hi = basic;
      for (let i = 0; i < 50; i++) {
        const mid = (lo + hi) / 2;
        if (mid + costs(mid).total > fixedCtc) hi = mid; else lo = mid;
      }
      basic = lo;
      basicReduced = true;
    }
    const c = costs(basic);
    const fixedGross = fixedCtc - c.total;
    const hra = Math.min(basic * clamp(input.hraPct, 0, 50) / 100, fixedGross - basic);
    const special = Math.max(0, fixedGross - basic - hra);
    return {
      ctc, variable, basic, hra, special, fixedGross, gross: fixedGross + variable, basicReduced,
      employerPf: c.employerPf, gratuity: c.gratuity, employerNps: c.employerNps,
      employeePf: pfFor(basic, input.pfMode)
    };
  }

  function taxFor(s, input, regime, variable, professionalTax, extraDeduction) {
    const rules = RULES[regime];
    const npsAllowed = Math.min(s.employerNps, s.basic * rules.employerNps);
    const perquisite = Math.max(0, s.employerPf + s.employerNps - RULES.employerRetirementTaxFree);
    const income = s.fixedGross + variable + s.employerNps + perquisite;
    const d = [['Standard deduction', rules.standardDeduction]];
    if (npsAllowed) d.push(['Employer NPS', npsAllowed]);
    if (regime === 'old') {
      const lim = RULES.limits;
      const rent = (Number(input.rentMonthly) || 0) * 12;
      const hraExempt = Math.max(0, Math.min(s.hra, rent - 0.1 * s.basic, s.basic * (input.metro ? 0.5 : 0.4)));
      d.push(['HRA exemption', hraExempt]);
      d.push(['Professional tax', professionalTax]);
      d.push(['80C, including your PF', Math.min(lim.c80, s.employeePf + Math.max(0, Number(input.c80) || 0))]);
      d.push(['Health insurance (80D)', clamp(input.d80, 0, lim.d80)]);
      d.push(['Own NPS (80CCD 1B)', clamp(input.nps1b, 0, lim.nps1b)]);
      d.push(['Home loan interest', clamp(input.homeLoan, 0, lim.homeLoan)]);
    }
    const deducted = d.reduce((t, x) => t + x[1], 0) + (extraDeduction || 0);
    return Object.assign({ regime, income, deductions: d, deducted }, incomeTax(income - deducted, regime));
  }

  function calculate(raw) {
    const input = Object.assign({}, DEFAULTS, raw);
    const s = structure(input);
    const state = STATES[input.state] || STATES.XX;
    const professionalTax = state[1](s.fixedGross / 12);
    const taxes = {
      new: taxFor(s, input, 'new', s.variable, professionalTax),
      old: taxFor(s, input, 'old', s.variable, professionalTax)
    };
    const better = taxes.old.total < taxes.new.total ? 'old' : 'new';
    const regime = input.regime === 'auto' ? better : input.regime;
    const tax = taxes[regime];
    const inHand = s.gross - s.employeePf - professionalTax - tax.total;
    // A normal month has no variable pay in it, so tax it as if the variable pay were zero.
    const fixedTax = taxFor(s, input, regime, 0, professionalTax).total;
    const fixedInHand = s.fixedGross - s.employeePf - professionalTax - fixedTax;
    return {
      input, structure: s, professionalTax, taxes, better, regime, tax, fixedTax,
      inHand, fixedInHand, monthly: fixedInHand / 12, variableInHand: inHand - fixedInHand,
      split: {
        inHand,
        pf: s.employeePf + s.employerPf,
        tax: tax.total + professionalTax,
        later: s.gratuity + s.employerNps
      }
    };
  }

  /* Extra old-regime deductions needed before it beats the new regime. null if it cannot. */
  function breakEven(result) {
    const { structure: s, input, professionalTax, taxes } = result;
    if (taxes.old.total <= taxes.new.total) return 0;
    const at = x => taxFor(s, input, 'old', s.variable, professionalTax, x).total;
    let lo = 0, hi = taxes.old.taxable;
    if (at(hi) > taxes.new.total) return null;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (at(mid) > taxes.new.total) lo = mid; else hi = mid;
    }
    return hi;
  }

  /* Smallest CTC that reaches a monthly in-hand target with the same salary structure. */
  function ctcForInHand(targetMonthly, raw) {
    if (!(targetMonthly > 0)) return null;
    const at = ctc => calculate(Object.assign({}, raw, { ctc })).monthly;
    let lo = targetMonthly * 12, hi = lo;
    while (at(hi) < targetMonthly) {
      lo = hi; hi *= 1.02;
      if (hi > 1000 * CR) return null;
    }
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (at(mid) < targetMonthly) lo = mid; else hi = mid;
    }
    return hi;
  }

  /* CTC behind a gross monthly salary, for people who know their payslip but not their CTC. */
  function ctcFromGross(grossMonthly, raw) {
    const target = Math.max(0, Number(grossMonthly) || 0) * 12;
    const input = Object.assign({}, DEFAULTS, raw);
    const at = ctc => structure(Object.assign({}, input, { ctc })).fixedGross;
    let lo = 0, hi = target + 1;
    while (at(hi) < target) { lo = hi; hi *= 2; }
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (at(mid) < target) lo = mid; else hi = mid;
    }
    return hi;
  }

  /* Year-by-year EPF balance. Interest accrues on monthly balances and is credited once a year. */
  function projectPf(o) {
    const years = Math.max(0, Math.floor(o.retireAge - o.age));
    const rate = o.interest / 100;
    let basic = o.basicAnnual, balance = Number(o.balance) || 0, put = balance;
    const rows = [{ age: o.age, balance, contributed: put, interest: 0 }];
    for (let y = 1; y <= years; y++) {
      const own = pfFor(basic, o.pfMode);
      const pension = o.pension && o.pfMode !== 'none'
        ? RULES.pf.epsRate * Math.min(basic, RULES.pf.wageCeilingMonthly * 12) : 0;
      const yearly = own * 2 - pension;
      balance += balance * rate + yearly * rate * (5.5 / 12) + yearly;
      put += yearly;
      rows.push({ age: o.age + y, balance, contributed: put, interest: balance - put });
      basic *= 1 + o.growth / 100;
    }
    return rows;
  }

  return { RULES, STATES, DEFAULTS, calculate, incomeTax, breakEven, ctcForInHand, ctcFromGross, projectPf };
});
