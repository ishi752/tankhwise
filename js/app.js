/* Tankhwise interface: reads inputs, calls the engine, paints results. */
(function () {
  'use strict';
  const T = window.Tankhwise;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const MIN_CTC = 100000, MAX_CTC = 100000000;

  /* ---------- formatting ---------- */
  const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  const rupees = n => (n < -0.5 ? '−' : '') + '₹' + inr.format(Math.abs(Math.round(n)));
  const trim = n => String(+n.toFixed(2));
  const short = n => n >= 1e7 ? `₹${trim(n / 1e7)} crore` : n >= 1e5 ? `₹${trim(n / 1e5)} lakh` : rupees(n);
  const axis = n => n >= 1e7 ? `₹${trim(n / 1e7)} Cr` : n >= 1e5 ? `₹${trim(n / 1e5)} L` : n ? `₹${trim(n / 1e3)}K` : '₹0';
  const pct = n => n > 0 && n < 0.01 ? 'Under 1%' : `${Math.round(n * 100)}%`;
  const digits = s => Number(String(s).replace(/\D/g, '').slice(0, 11)) || 0;
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const regimeName = r => r === 'new' ? 'New regime' : 'Old regime';

  /* ---------- state ---------- */
  const offerDefaults = () => [
    { name: 'Offer A', ctc: 1500000, variablePct: 5, basicPct: 50, pfMode: 'capped', state: 'KA' },
    { name: 'Offer B', ctc: 1650000, variablePct: 20, basicPct: 50, pfMode: 'full', state: 'MH' }
  ];
  const fresh = () => ({
    // ctc and pfMode are worked out from the simple answers in applyAnswers().
    salary: { ...T.DEFAULTS, variablePct: 0, monthlySalary: 50000, hasPf: 'yes', isCtc: 'yes', pfBasis: 'capped' },
    pf: { balance: 200000, age: 27, retireAge: 58, growth: 6, interest: T.RULES.pf.interest, pension: true },
    offers: offerDefaults(), target: 100000
  });
  let app = fresh();
  try {
    const saved = JSON.parse(localStorage.getItem('tankhwise-2') || 'null');
    if (saved && saved.salary && saved.pf && Array.isArray(saved.offers) && saved.offers.length === 2) {
      Object.assign(app.salary, saved.salary);
      Object.assign(app.pf, saved.pf);
      app.offers = app.offers.map((o, i) => ({ ...o, ...saved.offers[i] }));
      app.target = saved.target || app.target;
    }
  } catch (e) { /* storage blocked or damaged: start from the example */ }
  const save = () => { try { localStorage.setItem('tankhwise-2', JSON.stringify(app)); } catch (e) { /* not essential */ } };
  const MIN_MONTHLY = 5000, MAX_MONTHLY = 8000000;
  function applyAnswers() {
    const s = app.salary, monthly = Math.min(MAX_MONTHLY, Math.max(MIN_MONTHLY, s.monthlySalary));
    s.pfMode = s.hasPf === 'yes' ? s.pfBasis : 'none';
    s.ctc = s.isCtc === 'yes' ? monthly * 12 : T.ctcFromGross(monthly, s);
  }
  const validCtc = n => Math.min(MAX_CTC, Math.max(MIN_CTC, n));

  /* ---------- inputs ---------- */
  function readInput(el) {
    if (el.dataset.type === 'money') {
      // Reformat with Indian commas while keeping the caret beside the same digit.
      const after = el.value.slice(el.selectionStart).replace(/\D/g, '').length;
      const n = digits(el.value);
      el.value = el.value.trim() === '' ? '' : inr.format(n);
      let pos = el.value.length;
      for (let left = after; left > 0 && pos > 0; pos--) if (/\d/.test(el.value[pos - 1])) left--;
      el.setSelectionRange(pos, pos);
      return n;
    }
    if (el.type === 'checkbox') return el.checked;
    return el.type === 'range' ? Number(el.value) : el.value;
  }
  function writeInput(el, v) {
    if (el === document.activeElement && el.dataset.type === 'money') return;
    if (el.type === 'checkbox') el.checked = v;
    else if (el.type === 'radio') el.checked = el.value === v;
    else el.value = el.dataset.type === 'money' ? inr.format(v) : v;
  }
  const stateOptions = () => Object.entries(T.STATES).map(([k, [name]]) => `<option value="${k}">${name}</option>`).join('');

  /* ---------- shared pieces ---------- */
  const PARTS = [
    ['inHand', 'In hand', '--c-keep'], ['pf', 'Your PF account', '--c-pf'],
    ['tax', 'Taxes', '--c-tax'], ['later', 'Gratuity and NPS', '--c-later']
  ];
  function bar(split, ctc, scaleTo) {
    const parts = PARTS.filter(([k]) => split[k] > 0.5);
    const label = parts.map(([k, name]) => `${name} ${rupees(split[k])}`).join(', ');
    return `<div class="bar" role="img" aria-label="${label}" style="width:${100 * ctc / (scaleTo || ctc)}%">` +
      parts.map(([k, name, c]) => `<i style="flex:${split[k]} 0 0;background:var(${c})" title="${name}: ${rupees(split[k])} a year (${pct(split[k] / ctc)})"></i>`).join('') + '</div>';
  }
  const row = (cells, cls) => `<tr${cls ? ` class="${cls}"` : ''}>${cells.map((c, i) => i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`).join('')}</tr>`;
  const head = cells => `<thead><tr>${cells.map(c => `<th scope="col">${c}</th>`).join('')}</tr></thead>`;

  function rosette(keep) {
    // Waves of the same ring, shifted in phase, cross into an engraved lattice. The share
    // of CTC kept sets the wave count and depth, so each salary gets its own pattern.
    const waves = 8 + Math.round(keep * 16);
    let out = '';
    [[172, 24, 8, '#a796ff', 0.5], [118, 26, 8, '#ffc43d', 0.55], [66, 22, 6, '#a796ff', 0.55]].forEach(([radius, depth, lines, color, opacity], ring) => {
      const n = Math.max(5, waves - ring * 4);
      for (let k = 0; k < lines; k++) {
        let d = '';
        for (let s = 0; s < 480; s++) {
          const t = s / 480 * Math.PI * 2;
          const r = radius + depth * Math.sin(n * t + k / lines * Math.PI * 2);
          d += `${s ? 'L' : 'M'}${(r * Math.cos(t)).toFixed(1)} ${(r * Math.sin(t)).toFixed(1)}`;
        }
        out += `<path d="${d}Z" stroke="${color}" opacity="${opacity}"/>`;
      }
    });
    return out;
  }

  /* ---------- in-hand ---------- */
  let current;
  function drawInHand() {
    const r = current = T.calculate(app.salary);
    const s = r.structure, typed = app.salary.monthlySalary, isCtc = app.salary.isCtc === 'yes';
    $('#salary-words').textContent = typed < MIN_MONTHLY ? 'Enter at least ₹5,000. Showing results for ₹5,000.'
      : typed > MAX_MONTHLY ? 'This works up to ₹80 lakh a month. Showing results for ₹80 lakh.'
      : `${short(typed * 12)} a year`;
    $$('#salary-chips button').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.v) === typed));
    $('#ctc-hint').textContent = isCtc ? 'CTC is the amount in your offer letter. It includes your employer\'s PF share and gratuity.'
      : 'We treat this as the gross salary on your payslip, before PF and tax are cut.';
    $('#pf-basis').hidden = app.salary.hasPf !== 'yes';

    $('#monthly').textContent = rupees(r.monthly);
    $('#monthly-sub').textContent = `${rupees(r.fixedInHand)} a year` +
      (s.variable ? `, plus about ${rupees(r.variableInHand)} from your bonus after tax.` : '.');
    $('#mini-amount').textContent = rupees(r.monthly);
    $('#guilloche').innerHTML = rosette(r.inHand / s.ctc);

    const cut = (name, v) => v > 0.5 ? row([name, rupees(-v / 12)]) : '';
    $('#simple').innerHTML = '<tbody>' + row([isCtc ? 'Monthly CTC' : 'Monthly gross salary', rupees((isCtc ? s.ctc : s.fixedGross) / 12)]) +
      (isCtc ? cut('Bonus, paid separately', s.variable) + cut("Employer's PF share", s.employerPf) + cut('Gratuity', s.gratuity) + cut('Employer NPS', s.employerNps) : '') +
      cut('Your PF', s.employeePf) + cut('Professional tax', r.professionalTax) +
      row(['Income tax', r.fixedTax ? rupees(-r.fixedTax / 12) : 'None']) + row(['In hand', rupees(r.monthly)], 'total final') + '</tbody>';
    $('#simple-note').textContent = s.employeePf ? `PF is still your money. ${rupees(r.split.pf / 12)} goes into your PF account each month.` : '';

    $('#split-main').innerHTML = bar(r.split, s.ctc) + '<div class="keys">' + PARTS.map(([k, name, c]) =>
      `<div class="key"><span><i style="background:var(${c})"></i>${name}</span><b>${rupees(r.split[k])}</b><small>${pct(r.split[k] / s.ctc)} of CTC</small></div>`).join('') + '</div>';

    const warn = $('#basic-warn');
    warn.hidden = !s.basicReduced && app.salary.basicPct >= 50;
    warn.textContent = s.basicReduced ? `Basic is lowered to ${rupees(s.basic / 12)} a month so that PF and gratuity fit in this CTC.`
      : 'The labour codes expect at least 50% of pay to count as wages. Your employer may work out PF and gratuity on more than this.';

    const line = (name, v, cls) => row([name, rupees(v / 12), rupees(v)], cls);
    const some = (name, v) => Math.abs(v) > 0.5 ? line(name, v) : '';
    $('#payslip').innerHTML = head(['', 'Monthly', 'Yearly']) + '<tbody>' +
      row(['You earn', '', ''], 'group') + line('Basic pay', s.basic) + some('HRA', s.hra) + some('Special allowance', s.special) +
      (s.variable ? row(['Variable pay', 'Paid separately', rupees(s.variable)]) : '') +
      row(['Gross salary', rupees(s.fixedGross / 12), rupees(s.gross)], 'total') +
      row(['Taken from your salary', '', ''], 'group') + some('Your PF', -s.employeePf) + some('Professional tax', -r.professionalTax) +
      row([`Income tax (${r.regime} regime)`, rupees(-r.fixedTax / 12), rupees(-r.tax.total)]) +
      row(['In hand', rupees(r.monthly), rupees(r.inHand)], 'total final') +
      (s.employerPf + s.gratuity + s.employerNps > 0.5 ? row(['In your CTC, but not in your salary', '', ''], 'group') +
        some('Employer PF', s.employerPf) + some('Gratuity', s.gratuity) + some('Employer NPS', s.employerNps) : '') + '</tbody>';
    drawTarget();
  }
  function drawTarget() {
    const need = app.target >= 5000 && app.target <= 1e7 ? T.ctcForInHand(app.target, app.salary) : null;
    $('#target-ctc').textContent = need ? short(Math.ceil(need / 1000) * 1000) : '–';
    const gap = need ? need / app.salary.ctc - 1 : 0;
    $('#target-hike').textContent = !need ? 'Enter a target from ₹5,000 to ₹1 crore a month.'
      : gap > 0.005 ? `${(gap * 100).toFixed(0)}% more than your CTC now` : gap < -0.005 ? `${(-gap * 100).toFixed(0)}% less than your CTC now` : 'About the same as your CTC now';
  }

  /* ---------- compare ---------- */
  function buildOffers() {
    $('#offers').innerHTML = app.offers.map((o, i) => `
      <form class="panel" onsubmit="return false" data-offer="${i}">
        <input class="name" data-o="name" maxlength="30" aria-label="Name of offer ${i + 1}" value="${esc(o.name)}">
        <div class="field"><label for="o${i}ctc">Annual CTC</label><div class="money"><span>₹</span><input id="o${i}ctc" data-o="ctc" data-type="money" inputmode="numeric" autocomplete="off"></div><p class="hint" data-ohint></p></div>
        <div class="field"><div class="row"><label for="o${i}v">Variable pay</label><output data-oout="variablePct"></output></div><input type="range" id="o${i}v" data-o="variablePct" min="0" max="50"></div>
        <div class="field"><div class="row"><label for="o${i}b">Basic pay, share of CTC</label><output data-oout="basicPct"></output></div><input type="range" id="o${i}b" data-o="basicPct" min="20" max="70"></div>
        <div class="field"><label for="o${i}p">PF is deducted on</label><select id="o${i}p" data-o="pfMode"><option value="capped">₹25,000 limit</option><option value="full">Full basic</option><option value="none">No PF</option></select></div>
        <div class="field"><label for="o${i}s">State</label><select id="o${i}s" data-o="state">${stateOptions()}</select></div>
        <div class="offer-result"><span class="muted">In hand each month</span><b data-ores></b></div>
      </form>`).join('');
  }
  function drawCompare() {
    const res = app.offers.map((o, i) => {
      const r = T.calculate({ ...app.salary, ...o, ctc: validCtc(o.ctc) });
      const f = $(`[data-offer="${i}"]`);
      $$('[data-o]', f).forEach(el => el.dataset.o === 'name' ? (el !== document.activeElement && (el.value = o.name)) : writeInput(el, o[el.dataset.o]));
      $$('[data-oout]', f).forEach(el => { el.textContent = o[el.dataset.oout] + '%'; });
      $('[data-ohint]', f).textContent = o.ctc < MIN_CTC ? 'Enter at least ₹1,00,000.' : o.ctc > MAX_CTC ? 'This works up to ₹10 crore.' : short(o.ctc);
      $('[data-ores]', f).textContent = rupees(r.monthly);
      return r;
    });
    const names = app.offers.map((o, i) => o.name.trim() || `Offer ${'AB'[i]}`);
    const [a, b] = res;
    const diff = a.monthly - b.monthly, win = diff >= 0 ? 0 : 1, lose = 1 - win;
    const same = Math.abs(diff) < 50;
    $('#verdict').textContent = same ? 'Both offers pay about the same each month.' : `${names[win]} puts ${rupees(Math.abs(diff))} more in your bank each month.`;
    const gap = res[win].inHand - res[lose].inHand, ctcGap = res[lose].structure.ctc - res[win].structure.ctc;
    let why = [];
    if (!same && ctcGap > 0) why.push(`That is despite a CTC ${short(ctcGap)} lower.`);
    if (!same && gap < -500) why.push(`Over a full year, ${names[lose]} comes out ${rupees(-gap)} ahead, but only if its variable pay is paid in full.`);
    else if (!same) why.push(`Over a full year it is ${rupees(gap)} ahead, counting variable pay.`);
    else why.push('Look at the variable pay and PF rows below to decide.');
    $('#verdict-why').textContent = why.join(' ');

    const max = Math.max(a.structure.ctc, b.structure.ctc);
    $('#split-compare').innerHTML = res.map((r, i) => `<div class="compare-bar"><span>${esc(names[i])}, ${short(r.structure.ctc)}</span>${bar(r.split, r.structure.ctc, max)}</div>`).join('') +
      '<div class="legend">' + PARTS.map(([, n, c]) => `<span><i style="background:var(${c})"></i>${n}</span>`).join('') + '</div>';
    const rows = [
      ['In hand each month', r => r.monthly, 1], ['In hand per year, with variable', r => r.inHand, 1], ['Variable pay after tax', r => r.variableInHand, 0],
      ['Income tax per year', r => r.tax.total, -1], ['Into your PF per year', r => r.split.pf, 1], ['Gratuity and NPS per year', r => r.split.later, 0], ['CTC', r => r.structure.ctc, 0]
    ];
    $('#compare-table').innerHTML = head(['', esc(names[0]), esc(names[1])]) + '<tbody>' + rows.map(([n, f, dir]) => {
      const v = res.map(f), d = (v[0] - v[1]) * dir;
      return `<tr><th scope="row">${n}</th>${v.map((x, i) => `<td class="${(i ? -d : d) > 1 ? 'best' : ''}">${rupees(x)}</td>`).join('')}</tr>`;
    }).join('') + row(['Cheaper tax regime', ...res.map(r => r.better === 'new' ? 'New' : 'Old')]) + '</tbody>';
  }

  /* ---------- tax ---------- */
  function drawTax() {
    const r = current, n = r.taxes.new, o = r.taxes.old;
    $('#tax-ctc').textContent = `${rupees(r.structure.ctc / 12)} a month CTC`;
    const room = Math.max(0, T.RULES.limits.c80 - r.structure.employeePf);
    $('#c80-hint').textContent = room ? `Your PF already uses ${rupees(r.structure.employeePf)} of the ₹1,50,000 limit, so up to ${rupees(room)} more counts.` : 'Your PF already fills the ₹1,50,000 limit.';
    const diff = Math.abs(n.total - o.total);
    $('#tax-verdict').textContent = diff < 1 ? (n.total ? 'Both regimes cost the same.' : 'You pay no income tax in either regime.') : `The ${r.better} regime saves you ${rupees(diff)} a year.`;
    const be = T.breakEven(r);
    $('#tax-why').textContent = diff < 1 ? 'The new regime is simpler, because you do not need to submit investment proofs.'
      : r.better === 'old' ? 'Keep your rent receipts and investment proofs ready for your employer.'
      : be === null || !be ? 'Extra deductions would not make the old regime cheaper.'
      : `The old regime would be cheaper only with ${rupees(Math.ceil(be / 1000) * 1000)} more in deductions.`;

    const labels = [...new Set([...o.deductions, ...n.deductions].map(d => d[0]))];
    const get = (t, l) => { const d = t.deductions.find(x => x[0] === l); return d && d[1] > 0.5 ? rupees(-d[1]) : '–'; };
    const both = (l, f, cls) => row([l, f(n), f(o)], cls);
    $('#tax-table').innerHTML = head(['Yearly', 'New regime', 'Old regime']) + '<tbody>' + both('Income from salary', t => rupees(t.income)) +
      labels.map(l => both(l, t => get(t, l))).join('') + both('Taxable income', t => rupees(t.taxable), 'total') +
      both('Tax from slabs', t => rupees(t.slab)) + (n.rebate || o.rebate ? both('Rebate and relief', t => t.rebate ? rupees(-t.rebate) : '–') : '') +
      (n.surcharge > 0.5 || o.surcharge > 0.5 ? both('Surcharge', t => rupees(t.surcharge)) : '') + both('Health and education cess, 4%', t => rupees(t.cess)) +
      both('Income tax', t => rupees(t.total), 'total final') + '</tbody>';

    const t = r.tax;
    $('#slab-title').textContent = `How the ${t.regime} regime taxes each slice`;
    $('#slab-table').innerHTML = head(['Taxable income', 'Rate', 'Your income here', 'Tax']) + '<tbody>' + t.rows.map(s =>
      row([s.upTo === Infinity ? `Above ${short(s.from)}` : s.from ? `${short(s.from)} to ${short(s.upTo)}` : `Up to ${short(s.upTo)}`, pct(s.rate), rupees(s.amount), rupees(s.tax)], s.amount ? '' : 'off')).join('') +
      row(['Total before rebate and cess', '', rupees(t.taxable), rupees(t.slab)], 'total') + '</tbody>';
  }

  /* ---------- PF ---------- */
  let pfRows = [];
  function drawPf() {
    const p = app.pf, s = current.structure, mode = app.salary.pfMode;
    if (p.retireAge <= p.age) p.retireAge = Math.min(60, p.age + 1);
    $$('[data-pf]').forEach(el => writeInput(el, p[el.dataset.pf]));
    $$('[data-pfout]').forEach(el => { const k = el.dataset.pfout; el.textContent = k === 'growth' || k === 'interest' ? `${p[k]}%` : p[k]; });
    pfRows = T.projectPf({ ...p, basicAnnual: s.basic, pfMode: mode });
    const end = pfRows[pfRows.length - 1];
    $('#pf-label').textContent = `Your PF at age ${end.age} could be`;
    $('#pf-total').textContent = short(end.balance);
    $('#pf-summary').textContent = end.balance < 1 ? 'You have no PF deductions or balance. Turn PF on in the In-hand page to see it grow.'
      : `${short(end.contributed)} is paid in, including today's balance, and ${short(end.interest)} is interest.`;
    drawChart();
    $('#pf-table').innerHTML = head(['Age', 'Paid in so far', 'Interest so far', 'Balance']) + '<tbody>' + pfRows.map(x => row([x.age, rupees(x.contributed), rupees(x.interest), rupees(x.balance)])).join('') + '</tbody>';
    const pension = p.pension && mode !== 'none' ? T.RULES.pf.epsRate * Math.min(s.basic / 12, T.RULES.pf.wageCeilingMonthly) : 0;
    $('#pf-month').innerHTML = '<tbody>' + row(['From your salary', rupees(s.employeePf / 12)]) + row(['From your employer', rupees(s.employerPf / 12)]) +
      (pension ? row(['Moved to your pension (EPS)', rupees(-pension)]) : '') + row(['Added to your PF balance', rupees((s.employeePf + s.employerPf) / 12 - pension)], 'total final') + '</tbody>';
    $('#pf-note').textContent = mode === 'capped' ? 'With the ₹25,000 limit, your PF stops rising once basic pay passes ₹25,000 a month.' : mode === 'full' ? 'PF on full basic keeps rising with your salary. It also lowers your in-hand pay.' : '';
  }
  function drawChart() {
    const box = $('#pf-chart'), W = box.clientWidth, H = 290;
    if (!W || pfRows.length < 2) { box.innerHTML = ''; return; }
    const m = { l: 62, r: 10, t: 12, b: 28 };
    const top = Math.max(...pfRows.map(r => r.balance), 1);
    const mag = 10 ** Math.floor(Math.log10(top / 4));
    const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => top / k <= 5);
    const yMax = Math.ceil(top / step) * step, n = pfRows.length - 1;
    const x = i => m.l + i / n * (W - m.l - m.r), y = v => H - m.b - v / yMax * (H - m.t - m.b);
    const path = (f) => pfRows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(f(r)).toFixed(1)}`).join('');
    const back = (f) => pfRows.map((r, i) => `L${x(i).toFixed(1)} ${y(f(r)).toFixed(1)}`).reverse().join('');
    let g = '';
    for (let v = 0; v <= yMax + 1; v += step) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${axis(v)}</text>`;
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(W / 90))));
    for (let i = 0; i <= n; i += every) g += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${i ? '' : 'Age '}${pfRows[i].age}</text>`;
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="PF balance by age, split into money paid in and interest. Figures are in the table below.">${g}
      <path d="${path(r => r.contributed)}${back(() => 0)}Z" fill="var(--c-pf)" opacity=".16"/>
      <path d="${path(r => r.balance)}${back(r => r.contributed)}Z" fill="var(--c-keep)" opacity=".16"/>
      <path d="${path(r => r.contributed)}" fill="none" stroke="var(--c-pf)" stroke-width="2" stroke-linejoin="round"/>
      <path d="${path(r => r.balance)}" fill="none" stroke="var(--c-keep)" stroke-width="2" stroke-linejoin="round"/>
      <g class="cross" visibility="hidden"><line y1="${m.t}" y2="${H - m.b}" stroke="var(--muted)"/><circle r="5" fill="var(--c-pf)" stroke="var(--surface)" stroke-width="2"/><circle r="5" fill="var(--c-keep)" stroke="var(--surface)" stroke-width="2"/></g>
      </svg><div class="tip" hidden></div>`;
    const svg = $('svg', box), cross = $('.cross', box), tip = $('.tip', box);
    svg.onpointermove = e => {
      const i = Math.min(n, Math.max(0, Math.round((e.clientX - svg.getBoundingClientRect().left - m.l) / (W - m.l - m.r) * n)));
      const r = pfRows[i], [c1, c2] = $$('circle', cross);
      cross.setAttribute('visibility', 'visible');
      $('line', cross).setAttribute('x1', x(i)); $('line', cross).setAttribute('x2', x(i));
      c1.setAttribute('cx', x(i)); c1.setAttribute('cy', y(r.contributed)); c2.setAttribute('cx', x(i)); c2.setAttribute('cy', y(r.balance));
      tip.hidden = false;
      tip.innerHTML = `<b>Age ${r.age}: ${short(r.balance)}</b><br>Paid in ${short(r.contributed)}<br>Interest ${short(r.interest)}`;
      const left = x(i) + 14 + tip.offsetWidth > W ? x(i) - tip.offsetWidth - 14 : x(i) + 14;
      tip.style.left = Math.max(0, left) + 'px';
    };
    svg.onpointerleave = () => { cross.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  }

  /* ---------- wiring ---------- */
  function draw() {
    applyAnswers();
    $$('[data-key]').forEach(el => writeInput(el, app.salary[el.dataset.key]));
    $$('[data-out]').forEach(el => { el.textContent = app.salary[el.dataset.out] + '%'; });
    drawInHand(); drawCompare(); drawTax(); drawPf(); save();
  }
  const views = ['in-hand', 'compare', 'tax', 'pf'];
  function route(e) {
    const hash = location.hash.slice(1);
    if (hash === 'main') return;
    const id = views.includes(hash) ? hash : 'in-hand';
    views.forEach(v => { $(`#view-${v}`).hidden = v !== id; });
    $$('nav a').forEach(a => a.getAttribute('href') === '#' + id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    if (e) window.scrollTo(0, 0);
    if (id === 'pf') drawChart();
  }
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
  }

  $('#state').innerHTML = stateOptions();
  $('#salary-chips').innerHTML = [[25000, '25K'], [50000, '50K'], [75000, '75K'], [100000, '1 L'], [200000, '2 L']].map(([v, t]) => `<button type="button" data-v="${v}">₹${t}</button>`).join('');
  buildOffers();
  $('#target').dataset.type = 'money';
  $('#target').value = inr.format(app.target);

  document.addEventListener('input', e => {
    const el = e.target, d = el.dataset;
    if (d.key) app.salary[d.key] = readInput(el);
    else if (d.pf) app.pf[d.pf] = readInput(el);
    else if (d.o) app.offers[el.closest('[data-offer]').dataset.offer][d.o] = readInput(el);
    else if (el.id === 'target') { app.target = readInput(el); drawTarget(); save(); return; }
    else return;
    draw();
  });
  document.addEventListener('focusout', e => { if (e.target.dataset && e.target.dataset.type === 'money' && e.target.value === '') e.target.value = '0'; });
  $('#salary-chips').addEventListener('click', e => { if (e.target.dataset.v) { app.salary.monthlySalary = Number(e.target.dataset.v); draw(); } });
  $('#reset').addEventListener('click', () => { app.salary = fresh().salary; draw(); toast('Everything is reset'); });
  $('#mini').addEventListener('click', () => $('#result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  $('#print').addEventListener('click', () => window.print());
  $('#copy').addEventListener('click', async () => {
    const r = current;
    const text = `CTC: ${short(r.structure.ctc)}\nIn hand each month: ${rupees(r.monthly)}\nIn hand per year, with variable pay: ${rupees(r.inHand)}\nIncome tax: ${rupees(r.tax.total)} (${regimeName(r.regime)})\nPF, you and employer: ${rupees(r.split.pf)}\nWorked out with Tankhwise for ${T.RULES.year}`;
    try { await navigator.clipboard.writeText(text); toast('Summary copied'); }
    catch (e) { toast('Could not copy. Use Print instead.'); }
  });

  /* Payslip download. The logo lives only in this variable, never in storage. */
  let logo = null;
  const slip = $('#slip');
  const monthText = () => {
    const [y, m] = $('#slip-month').value.split('-').map(Number);
    return y && m ? new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : '';
  };
  function drawSlip() {
    const r = current, s = r.structure, per = v => rupees(v / 12);
    const list = rows => rows.filter(x => x[1] > 0.5).map(([n, v]) => [n, per(v)]);
    TankhwisePayslip.render($('#slip-canvas'), {
      logo, company: $('#slip-company').value.trim(), month: monthText(),
      facts: [['Employee', $('#slip-name').value.trim() || 'Your name'], ['State', T.STATES[app.salary.state][0]],
        ['Annual CTC', short(s.ctc)], ['Income tax', regimeName(r.regime)]],
      earnings: list([['Basic pay', s.basic], ['HRA', s.hra], ['Special allowance', s.special]]),
      deductions: list([['Provident fund', s.employeePf], ['Professional tax', r.professionalTax], ['Income tax', r.fixedTax]]),
      gross: ['Gross salary', per(s.fixedGross)], deducted: ['Total deductions', per(s.fixedGross - r.fixedInHand)],
      net: rupees(r.monthly),
      employer: list([['Employer PF', s.employerPf], ['Gratuity', s.gratuity], ['Employer NPS', s.employerNps]]),
      note: `${T.RULES.year} rules. Professional tax is averaged over the year.${s.variable ? ' Variable pay is not included.' : ''}`
    });
  }
  function clearLogo() {
    logo = null; $('#slip-logo').value = ''; $('#slip-logo-clear').hidden = true;
  }
  $('#slip-open').addEventListener('click', async () => {
    if (!$('#slip-month').value) { const d = new Date(); $('#slip-month').value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
    slip.showModal(); drawSlip();
    try { await Promise.all([400, 600, 700].map(w => document.fonts.load(`${w} 20px "Anek Latin"`))); drawSlip(); } catch (e) { /* system font is fine */ }
  });
  $('#slip-close').addEventListener('click', () => slip.close());
  $('#slip-logo-clear').addEventListener('click', () => { clearLogo(); drawSlip(); });
  $('#slip-form').addEventListener('input', e => { if (e.target.type !== 'file') drawSlip(); });
  $('#slip-logo').addEventListener('change', async e => {
    const file = e.target.files[0], hint = $('#slip-logo-hint');
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('This logo is over 5 MB. Choose a smaller file.');
      const img = new Image();
      img.src = url;
      await img.decode().catch(() => { throw new Error('This file could not be opened. Choose a PNG, JPG, WebP or SVG image.'); });
      // Copy to a canvas so the original file can be released.
      const w = img.naturalWidth || 300, h = img.naturalHeight || 150, k = Math.min(1, 1000 / Math.max(w, h));
      const copy = document.createElement('canvas');
      copy.width = Math.max(1, Math.round(w * k)); copy.height = Math.max(1, Math.round(h * k));
      copy.getContext('2d').drawImage(img, 0, 0, copy.width, copy.height);
      logo = copy; $('#slip-logo-clear').hidden = false;
      hint.textContent = 'Logo added. It stays in this browser.'; hint.classList.remove('warn');
    } catch (err) {
      clearLogo(); hint.textContent = err.message; hint.classList.add('warn');
    } finally { URL.revokeObjectURL(url); }
    drawSlip();
  });
  $('#slip-form').addEventListener('submit', async e => {
    e.preventDefault();
    const go = $('#slip-form [type=submit]');
    if (go.disabled) return;
    go.disabled = true; go.textContent = 'Creating PDF…';
    try {
      drawSlip();
      const url = URL.createObjectURL(await TankhwisePayslip.toPdf($('#slip-canvas')));
      const a = document.createElement('a');
      a.href = url; a.download = `estimated-salary-slip-${$('#slip-month').value}.pdf`;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      slip.close(); toast('Payslip downloaded');
    } catch (err) { $('#slip-logo-hint').textContent = 'The PDF could not be created. Try a different logo.'; $('#slip-logo-hint').classList.add('warn'); }
    finally { go.disabled = false; go.textContent = 'Download PDF'; }
  });
  $('#theme').addEventListener('click', () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('tankhwise-theme', root.dataset.theme); } catch (e) { /* not essential */ }
  });
  window.addEventListener('hashchange', route);
  // On phones the result sits below the form, so keep it in view until the note is reached.
  new IntersectionObserver(([e]) => { $('#mini').classList.toggle('off', e.isIntersecting || e.boundingClientRect.top < 0); }).observe($('.note'));
  new ResizeObserver(() => drawChart()).observe($('#view-pf'));
  draw();
  route();
})();
