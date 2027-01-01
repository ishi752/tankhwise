const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPdf } = require('../js/payslip.js');

test('PDF index points at every object and keeps the image bytes intact', () => {
  const jpeg = Uint8Array.from({ length: 1000 }, (_, i) => i % 256);
  const pdf = Buffer.from(buildPdf(jpeg, 20, 30));
  const s = pdf.toString('latin1');
  const xref = Number(s.match(/startxref\n(\d+)/)[1]);
  assert.equal(s.slice(xref, xref + 4), 'xref');
  const offsets = [...s.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map(m => Number(m[1]));
  assert.equal(offsets.length, 5);
  offsets.forEach((o, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, o)));
  assert.ok(pdf.includes(Buffer.from(jpeg)));
});
