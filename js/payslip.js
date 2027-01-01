/*
 * Draws an estimated salary slip on a canvas and wraps it in a one-page A4 PDF.
 * Runs entirely in the browser: the logo is never uploaded or stored.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TankhwisePayslip = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const W = 827, H = 1169, SCALE = 2, M = 56;   // A4 at 100 dpi, drawn at double resolution
  const INK = '#221840', MUTED = '#625a7a', LINE = '#dfd8ee', NOTE = '#2b1d66';
  const FONT = '"Anek Latin", "Segoe UI", sans-serif';

  function render(canvas, d) {
    canvas.width = W * SCALE; canvas.height = H * SCALE;
    const c = canvas.getContext('2d');
    c.scale(SCALE, SCALE);
    c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);

    const text = (s, x, y, o) => {
      o = o || {};
      let size = o.size || 15;
      c.fillStyle = o.color || INK; c.textAlign = o.align || 'left';
      do { c.font = `${o.weight || 400} ${size}px ${FONT}`; } while (o.max && c.measureText(s).width > o.max && --size > 9);
      c.fillText(s, x, y, o.max);
    };
    const rule = (x1, x2, y, color, w) => { c.strokeStyle = color || LINE; c.lineWidth = w || 1; c.beginPath(); c.moveTo(x1, y); c.lineTo(x2, y); c.stroke(); };

    c.save();
    c.translate(W / 2, H / 2 + 20); c.rotate(-Math.PI / 5);
    text('ESTIMATE', 0, 40, { size: 130, weight: 700, color: '#f3f0fa', align: 'center' });
    c.restore();

    let nameX = M;
    if (d.logo) {
      const k = Math.min(170 / d.logo.width, 68 / d.logo.height);
      const w = d.logo.width * k, h = d.logo.height * k;
      c.drawImage(d.logo, M, M + (68 - h) / 2, w, h);
      nameX += w + 18;
    }
    text(d.company || 'Company name', nameX, M + 43, { size: 25, weight: 650, max: W - M - 225 - nameX });
    text('Estimated salary slip', W - M, M + 30, { size: 19, weight: 650, align: 'right' });
    text(d.month, W - M, M + 54, { color: MUTED, align: 'right' });
    rule(M, W - M, M + 92, INK, 2);

    let y = M + 126;
    d.facts.forEach(([label, value], i) => {
      const x = M + (i % 2) * 370, row = y + Math.floor(i / 2) * 52;
      text(label, x, row, { size: 13, color: MUTED });
      text(value, x, row + 21, { size: 17, weight: 600, max: 340 });
    });
    y += Math.ceil(d.facts.length / 2) * 52 + 26;

    const table = (title, rows, total, x, w, top, lines) => {
      text(title, x, top, { size: 17, weight: 650 });
      rule(x, x + w, top + 13);
      rows.forEach(([label, value], i) => {
        text(label, x, top + 41 + i * 33, { max: w - 105 });
        text(value, x + w, top + 41 + i * 33, { align: 'right' });
      });
      if (!total) return;
      const end = top + 26 + lines * 33;
      rule(x, x + w, end);
      text(total[0], x, end + 27, { weight: 700 });
      text(total[1], x + w, end + 27, { weight: 700, align: 'right' });
    };
    const col = 340, lines = Math.max(d.earnings.length, d.deductions.length);
    table('Earnings', d.earnings, d.gross, M, col, y, lines);
    table('Deductions', d.deductions, d.deducted, W - M - col, col, y, lines);
    y += lines * 33 + 88;

    c.fillStyle = NOTE; c.beginPath();
    if (c.roundRect) c.roundRect(M, y, W - 2 * M, 84, 10); else c.rect(M, y, W - 2 * M, 84);
    c.fill();
    text('In hand this month', M + 24, y + 50, { size: 18, color: '#fff', weight: 550 });
    text(d.net, W - M - 24, y + 55, { size: 36, weight: 700, color: '#fff', align: 'right' });
    y += 130;

    if (d.employer.length) table('Paid by the employer, not part of in-hand pay', d.employer, null, M, W - 2 * M, y, 0);

    rule(M, W - M, H - 92);
    text('This is an estimate calculated with Tankhwise. It was not issued by an employer and is not proof of income.', M, H - 66, { size: 13, color: MUTED, max: W - 2 * M });
    text(d.note, M, H - 46, { size: 13, color: MUTED, max: W - 2 * M });
  }

  /* Smallest valid PDF holding one full-page JPEG. */
  function buildPdf(jpeg, width, height) {
    const enc = s => Uint8Array.from(s, ch => ch.charCodeAt(0));
    const page = 'q 595 0 0 842 0 0 cm /I Do Q';
    const parts = [], offsets = [];
    let size = 0;
    const add = b => { const u = typeof b === 'string' ? enc(b) : b; parts.push(u); size += u.length; };
    const obj = (n, ...body) => { offsets[n] = size; add(`${n} 0 obj\n`); body.forEach(add); add('\nendobj\n'); };
    add('%PDF-1.4\n');
    obj(1, '<</Type/Catalog/Pages 2 0 R>>');
    obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>');
    obj(3, '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I 5 0 R>>>>/Contents 4 0 R>>');
    obj(4, `<</Length ${page.length}>>\nstream\n${page}\nendstream`);
    obj(5, `<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>\nstream\n`, jpeg, '\nendstream');
    const xref = size;
    add('xref\n0 6\n0000000000 65535 f \n' + [1, 2, 3, 4, 5].map(n => String(offsets[n]).padStart(10, '0') + ' 00000 n \n').join(''));
    add(`trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(size);
    let at = 0;
    parts.forEach(p => { out.set(p, at); at += p.length; });
    return out;
  }

  async function toPdf(canvas) {
    const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.93));
    if (!blob) throw new Error('Could not create the image');
    return new Blob([buildPdf(new Uint8Array(await blob.arrayBuffer()), canvas.width, canvas.height)], { type: 'application/pdf' });
  }
  return { render, buildPdf, toPdf };
});
