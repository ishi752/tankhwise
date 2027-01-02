const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../js/engine.js');
const near = (a, b, tol = 1) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test('new regime: known tax amounts', () => {
  assert.equal(T.incomeTax(1200000, 'new').total, 0);
  assert.equal(T.incomeTax(1600000, 'new').total, 124800);   // 1,20,000 + 4%
  assert.equal(T.incomeTax(2400000, 'new').total, 312000);   // 3,00,000 + 4%
  assert.equal(T.incomeTax(3000000, 'new').total, 499200);   // 4,80,000 + 4%
});

test('new regime: marginal relief just above 12 lakh', () => {
  assert.equal(T.incomeTax(1210000, 'new').total, 10400);    // capped at 10,000 + 4%
  assert.equal(T.incomeTax(1300000, 'new').total, 78000);    // relief has run out
});

test('old regime: known tax amounts', () => {
  assert.equal(T.incomeTax(500000, 'old').total, 0);
  assert.equal(T.incomeTax(1000000, 'old').total, 117000);   // 1,12,500 + 4%
});

test('surcharge has marginal relief at 50 lakh', () => {
  const at = T.incomeTax(5000000, 'new').total;
  assert.equal(at, 1123200);
  near(T.incomeTax(5010000, 'new').total - at, 10400);
  assert.equal(T.incomeTax(8000000, 'new').total, Math.round(1980000 * 1.1 * 1.04));
});

test('every rupee of CTC is accounted for', () => {
  for (const ctc of [150000, 600000, 1200000, 2500000, 9000000, 60000000])
    for (const pfMode of ['capped', 'full', 'none'])
      for (const basicPct of [30, 50, 80])
        for (const variablePct of [0, 20, 60]) {
          const r = T.calculate({ ctc, pfMode, basicPct, variablePct, employerNpsPct: 10 });
          near(r.split.inHand + r.split.pf + r.split.tax + r.split.later, ctc);
          assert.ok(r.structure.hra >= -0.01 && r.structure.special >= 0);
          near(r.monthly * 12 + r.variableInHand, r.inHand);
        }
});

test('PF uses the 25,000 wage ceiling unless on full basic', () => {
  assert.equal(T.calculate({ ctc: 2400000, pfMode: 'capped' }).structure.employeePf, 36000);
  assert.equal(T.calculate({ ctc: 2400000, pfMode: 'full' }).structure.employeePf, 144000);
  assert.equal(T.calculate({ ctc: 2400000, pfMode: 'none' }).structure.employeePf, 0);
});

test('hand-worked payslip: 12 lakh, no variable, Maharashtra', () => {
  const r = T.calculate({ ctc: 1200000, variablePct: 0, basicPct: 50, state: 'MH' });
  const gratuity = 600000 * 15 / 26 / 12;
  near(r.structure.gross, 1200000 - 36000 - gratuity, 0.01);
  assert.equal(r.tax.total, 0);
  near(r.inHand, 1200000 - 36000 - gratuity - 36000 - 2500, 0.01);
});

test('HRA exemption is the lowest of the three limits', () => {
  const hra = o => T.calculate({ ctc: 2000000, variablePct: 0, ...o }).taxes.old.deductions.find(d => d[0] === 'HRA exemption')[1];
  near(hra({ rentMonthly: 20000 }), 240000 - 100000);        // rent less 10% of basic
  near(hra({ rentMonthly: 100000 }), 400000);                // HRA actually received
  near(hra({ rentMonthly: 100000, hraPct: 50, metro: false }), 400000); // 40% of basic
  assert.equal(hra({ rentMonthly: 0 }), 0);
});

test('professional tax', () => {
  const pt = (s, m) => T.STATES[s][1](m);
  assert.equal(pt('MH', 50000), 2500);
  assert.equal(pt('KA', 24999), 0);
  assert.equal(pt('KA', 25000), 2500);
  assert.equal(pt('WB', 20000), 0);
  assert.equal(pt('WB', 150000), 2496);
  assert.equal(pt('TN', 50000), 2500);
  assert.equal(pt('DL', 500000), 0);
  for (const k of Object.keys(T.STATES)) for (const m of [1, 9000, 22000, 99999.5, 1e7]) assert.ok(pt(k, m) <= 2500);
});

test('Kerala half-yearly slabs, at both edges of every band', () => {
  const halfYear = income => T.STATES.KL[1](income / 6) / 2;
  const slabs = [[0, 11999, 0], [12000, 17999, 320], [18000, 29999, 450], [30000, 44999, 600],
    [45000, 99999, 750], [100000, 124999, 1000], [125000, 1e7, 1250]];
  for (const [from, to, tax] of slabs) {
    assert.equal(halfYear(from), tax);
    assert.equal(halfYear(to), tax);
    assert.equal(halfYear(to + 0.5), tax);
  }
});

test('break-even deductions really do equalise the regimes', () => {
  const r = T.calculate({ ctc: 2500000, rentMonthly: 0 });
  const x = T.breakEven(r);
  assert.ok(x > 0);
  const old = T.incomeTax(r.taxes.old.taxable - x, 'old').total;
  near(old, r.taxes.new.total, 5);
});

test('reverse calculator round-trips', () => {
  for (const target of [20000, 75000, 100000, 250000, 1000000]) {
    const ctc = T.ctcForInHand(target, {});
    near(T.calculate({ ctc }).monthly, target, 5);
  }
});

test('gross monthly salary converts to the CTC that produces it', () => {
  for (const gross of [5000, 25000, 50000, 200000, 8000000])
    for (const pfMode of ['capped', 'full', 'none'])
      for (const variablePct of [0, 20])
        near(T.calculate({ ctc: T.ctcFromGross(gross, { pfMode, variablePct }), pfMode, variablePct }).structure.fixedGross / 12, gross, 0.01);
});

test('hand-worked payslip: 50,000 gross with PF, Maharashtra', () => {
  const o = { variablePct: 0, pfMode: 'capped', state: 'MH' };
  const r = T.calculate({ ...o, ctc: T.ctcFromGross(50000, o) });
  assert.ok(r.structure.basic / 12 > 25000);           // so PF is the full 3,000
  near(r.monthly, 50000 - 3000 - 2500 / 12, 0.01);     // no income tax at this level
});

test('PF projection', () => {
  const base = { age: 30, retireAge: 32, balance: 100000, basicAnnual: 300000, growth: 0, interest: 0, pfMode: 'capped', pension: false };
  assert.equal(T.projectPf(base)[2].balance, 100000 + 2 * 72000);
  near(T.projectPf({ ...base, pension: true })[2].balance, 100000 + 2 * (72000 - 24990));
  near(T.projectPf({ ...base, pfMode: 'none', interest: 10 })[2].balance, 121000);
  assert.equal(T.projectPf({ ...base, retireAge: 30 }).length, 1);
});
