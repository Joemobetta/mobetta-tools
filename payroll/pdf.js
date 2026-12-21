/*
 * pdf.js - tiny dependency-free PDF writer for the pay stub and the W-2 worksheet.
 * Works in the browser (window.PayPdf) and in Node (module.exports).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PayPdf = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var PAGE_W = 612;
  var PAGE_H = 792;

  function ascii(s) {
    return String(s)
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/\u2026/g, '...')
      .replace(/\u00a0/g, ' ')
      .replace(/[^\x20-\x7E]/g, '?');
  }
  function esc(s) {
    return ascii(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }
  function f2(n) {
    return (Math.round(n * 100) / 100).toFixed(2);
  }
  function money(n) {
    var v = Math.round((Number(n) + Number.EPSILON) * 100) / 100;
    var neg = v < 0;
    v = Math.abs(v);
    var s = v.toFixed(2);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-$' : '$') + parts[0] + '.' + parts[1];
  }

  function create() {
    var pages = [];
    var cur = null;
    var api = {
      addPage: function () { cur = []; pages.push(cur); return api; },
      text: function (str, x, y, size, bold) {
        cur.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + (size || 10).toFixed(1) + ' Tf ' +
          f2(x) + ' ' + f2(y) + ' Td (' + esc(str) + ') Tj ET');
        return api;
      },
      line: function (x1, y1, x2, y2, w) {
        cur.push((w || 0.6).toFixed(2) + ' w ' + f2(x1) + ' ' + f2(y1) + ' m ' + f2(x2) + ' ' + f2(y2) + ' l S');
        return api;
      },
      build: function () {
        var n = pages.length;
        var objs = [];
        var kids = [];
        for (var i = 0; i < n; i++) kids.push((5 + i) + ' 0 R');
        objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
        objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>';
        objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
        objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
        for (var p = 0; p < n; p++) {
          var pageNo = 5 + p;
          var contentNo = 5 + n + p;
          var stream = pages[p].join('\n');
          objs[pageNo] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PAGE_W + ' ' + PAGE_H + '] ' +
            '/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + contentNo + ' 0 R >>';
          objs[contentNo] = '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
        }
        var out = '%PDF-1.4\n';
        var offsets = [];
        var total = objs.length - 1;
        for (var o = 1; o <= total; o++) {
          offsets[o] = out.length;
          out += o + ' 0 obj\n' + objs[o] + '\nendobj\n';
        }
        var xref = out.length;
        out += 'xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n';
        for (var x = 1; x <= total; x++) {
          out += String(offsets[x]).padStart(10, '0') + ' 00000 n \n';
        }
        out += 'trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
        return out;
      }
    };
    return api;
  }

  /* Shared page layout helpers */
  function Layout(doc) {
    this.doc = doc;
    this.y = PAGE_H - 56;
    this.L = 54;
    this.R = PAGE_W - 54;
    this.VX = 350; // value column
  }
  Layout.prototype.heading = function (title, subtitle) {
    this.doc.text(title, this.L, this.y, 16, true); this.y -= 15;
    if (subtitle) { this.doc.text(subtitle, this.L, this.y, 10, false); this.y -= 13; }
    this.doc.line(this.L, this.y, this.R, this.y, 1.1); this.y -= 18;
  };
  Layout.prototype.section = function (title) {
    this.y -= 4;
    this.doc.text(title, this.L, this.y, 10.5, true);
    this.y -= 5;
    this.doc.line(this.L, this.y, this.R, this.y, 0.6);
    this.y -= 14;
  };
  Layout.prototype.row = function (label, value, bold) {
    this.doc.text(label, this.L + 4, this.y, bold ? 10.5 : 10, !!bold);
    this.doc.text(value, this.VX, this.y, bold ? 10.5 : 10, !!bold);
    this.y -= 15;
  };
  Layout.prototype.note = function (text, size) {
    this.doc.text(text, this.L, this.y, size || 8.5, false);
    this.y -= 12;
  };

  function freqLabel(periods) {
    if (periods === 52) return 'Weekly (52 per year)';
    if (periods === 26) return 'Biweekly (26 per year)';
    if (periods === 24) return 'Semimonthly (24 per year)';
    if (periods === 12) return 'Monthly (12 per year)';
    return periods + ' periods per year';
  }

  function buildPayStubPdf(run, ytd, generatedOn) {
    var doc = create(); doc.addPage();
    var p = new Layout(doc);
    var c = run.calc;
    p.heading('JOEGETTA MOBETTA LLC', 'Pay stub (estimate) - Employee: Joseph Goree');

    p.row('Pay date', run.payDate || '-');
    p.row('Pay frequency', freqLabel(c.periods));
    p.row('Tax year', String(run.taxYear));
    p.row('State', 'Missouri');

    p.section('EARNINGS');
    p.row('Gross pay', money(c.gross));

    p.section('EMPLOYEE TAXES WITHHELD');
    p.row('Federal income tax', money(c.federal));
    p.row('Social Security (6.2%)', money(c.socialSecurity));
    p.row('Medicare (1.45%)', money(c.medicare));
    p.row('Additional Medicare (0.9%)', money(c.addlMedicare));
    p.row('Missouri income tax', money(c.moTax));
    p.row('Total withheld', money(c.totalWithheld), true);
    p.y -= 3;
    p.doc.line(p.L, p.y + 8, p.R, p.y + 8, 0.6);
    p.row('NET PAY', money(c.netPay), true);

    p.section('YEAR TO DATE (THROUGH THIS CHECK)');
    p.row('Gross pay', money(ytd.gross));
    p.row('Federal income tax', money(ytd.federal));
    p.row('Social Security', money(ytd.socialSecurity));
    p.row('Medicare', money(ytd.medicare + ytd.addlMedicare));
    p.row('Missouri income tax', money(ytd.moTax));
    p.row('Net pay', money(ytd.netPay));

    p.section('EMPLOYER COST (PAID BY THE BUSINESS, NOT TAKEN FROM PAY)');
    p.row('Employer Social Security', money(c.employerSS));
    p.row('Employer Medicare', money(c.employerMedicare));
    p.row('FUTA (0.6% on first $7,000)', money(c.futa));
    p.row('Missouri SUTA (new-employer rate)', money(c.suta));
    p.row('Total employer taxes', money(c.totalEmployerTaxes), true);
    p.row('TOTAL COST TO BUSINESS', money(c.totalCost), true);

    p.y = 58;
    p.doc.line(p.L, p.y + 14, p.R, p.y + 14, 0.6);
    p.note('Estimate only. Not an official pay stub or tax form. This tool does not file payroll taxes.');
    p.note('Generated by Solo Paycheck (Joegetta Mobetta LLC) on ' + (generatedOn || '') + '.');
    return doc.build();
  }

  function buildW2Pdf(year, summary, runCount, generatedOn) {
    var doc = create(); doc.addPage();
    var p = new Layout(doc);
    var w = summary.w2;
    p.heading('JOEGETTA MOBETTA LLC', 'W-2 worksheet (estimate) - Employee: Joseph Goree - Tax year ' + year);

    p.section('FORM W-2 BOXES 1-6');
    p.row('Box 1  Wages, tips, other compensation', money(w.box1), true);
    p.row('Box 2  Federal income tax withheld', money(w.box2), true);
    p.row('Box 3  Social Security wages', money(w.box3), true);
    p.row('Box 4  Social Security tax withheld', money(w.box4), true);
    p.row('Box 5  Medicare wages and tips', money(w.box5), true);
    p.row('Box 6  Medicare tax withheld', money(w.box6), true);
    p.note('Box 1 = total gross pay (no 401(k) or section 125 deductions are tracked in this tool).');
    p.note('Box 3 is capped at the Social Security wage base. Box 6 includes the 0.9% Additional Medicare tax.');

    p.section('YEAR TOTALS (FROM ' + runCount + ' SAVED PAY RUNS)');
    p.row('Gross pay', money(summary.gross));
    p.row('Total withheld from Joseph', money(summary.totalWithheld));
    p.row('Net take-home pay', money(summary.netPay));
    p.row('Employer taxes (SS, Medicare, FUTA, SUTA)', money(summary.totalEmployerTaxes), false);
    p.row('Total cost to the business', money(summary.totalCost), true);

    p.section('EMPLOYER TAX DETAIL');
    p.row('Employer Social Security', money(summary.employerSS));
    p.row('Employer Medicare', money(summary.employerMedicare));
    p.row('FUTA', money(summary.futa));
    p.row('Missouri SUTA', money(summary.suta));
    p.row('Additional Medicare withheld (employee)', money(summary.addlMedicare));

    p.y = 86;
    p.doc.line(p.L, p.y + 14, p.R, p.y + 14, 0.6);
    p.note('Worksheet only - NOT an official Form W-2. Give it to Joseph or his tax preparer as a summary.');
    p.note('Estimates based on the saved pay runs and the figures in the Settings tab. Check with a tax pro.');
    p.note('Generated by Solo Paycheck on ' + (generatedOn || '') + '.');
    return doc.build();
  }

  function toBytes(pdfString) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(pdfString);
    return pdfString;
  }

  return {
    create: create,
    money: money,
    buildPayStubPdf: buildPayStubPdf,
    buildW2Pdf: buildW2Pdf,
    toBytes: toBytes
  };
});
