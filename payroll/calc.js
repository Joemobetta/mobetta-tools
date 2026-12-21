/*
 * calc.js - paycheck math for Solo Paycheck (Joegetta Mobetta LLC).
 * Pure functions only. Works in the browser (window.PayCalc) and in Node (module.exports).
 *
 * Sources for defaults:
 *  - Federal income tax withholding: IRS Publication 15-T (2026), Worksheet 1A
 *    (percentage method for automated payroll systems, Forms W-4 from 2020 or later).
 *  - Social Security / Medicare / Additional Medicare / FUTA: IRS Publication 15 (2026).
 *  - Missouri income tax withholding: 2026 Missouri Withholding Tax Formula
 *    (Missouri DOR, Employer's Tax Guide Form 4282) - percentage formula.
 *  - Missouri SUTA: Missouri DES 2026 new-employer rate 2.376%, wage base $9,000.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PayCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var FREQUENCIES = {
    weekly: { label: 'Weekly', periods: 52 },
    biweekly: { label: 'Biweekly (every 2 weeks)', periods: 26 },
    semimonthly: { label: 'Semimonthly (twice a month)', periods: 24 },
    monthly: { label: 'Monthly', periods: 12 }
  };

  var FEDERAL_STATUSES = [
    { key: 'single', label: 'Single' },
    { key: 'mfj', label: 'Married filing jointly' },
    { key: 'mfs', label: 'Married filing separately' },
    { key: 'hoh', label: 'Head of household' }
  ];

  // Missouri W-4 statuses. The deduction key points at a standard deduction setting.
  var MO_STATUSES = [
    { key: 'single', label: 'Single', deductionKey: 'moDeductionSingle' },
    { key: 'mfjSpouseWorks', label: 'Married, spouse works', deductionKey: 'moDeductionMfjSpouseWorks' },
    { key: 'mfs', label: 'Married filing separately', deductionKey: 'moDeductionMfs' },
    { key: 'mfjSpouseNotWorking', label: 'Married, spouse does not work', deductionKey: 'moDeductionMfjSpouseNotWorking' },
    { key: 'hoh', label: 'Head of household', deductionKey: 'moDeductionHoh' }
  ];

  var STATES = [{ key: 'MO', label: 'Missouri' }];

  function r2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }
  function num(v) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? n : 0;
  }
  function clamp0(n) {
    return n > 0 ? n : 0;
  }

  // Published 2026 figures. Every value can be changed in the Settings tab.
  function defaultSettings() {
    return {
      federal: {
        ssRatePct: 6.2,
        ssWageBase: 184500,
        medicareRatePct: 1.45,
        addlMedicareRatePct: 0.9,
        addlMedicareThreshold: 200000,
        futaRatePct: 0.6,
        futaWageBase: 7000,
        w4AdjustMfj: 12900,
        w4AdjustOther: 8600,
        // Each row: [adjusted annual wage at least, rate %, tentative amount at that point]
        standard: {
          single: [
            [0, 0, 0], [7500, 10, 0], [19900, 12, 1240], [57900, 22, 5800],
            [113200, 24, 17966], [209275, 32, 41024], [263725, 35, 58448], [648100, 37, 192979.25]
          ],
          mfj: [
            [0, 0, 0], [19300, 10, 0], [44100, 12, 2480], [120100, 22, 11600],
            [230700, 24, 35932], [422850, 32, 82048], [531750, 35, 116896], [788000, 37, 206583.5]
          ],
          hoh: [
            [0, 0, 0], [15550, 10, 0], [33250, 12, 1770], [83000, 22, 7740],
            [121250, 24, 16155], [217300, 32, 39207], [271750, 35, 56631], [656150, 37, 191171]
          ]
        },
        step2: {
          single: [
            [0, 0, 0], [8050, 10, 0], [14250, 12, 620], [33250, 22, 2900],
            [60900, 24, 8983], [108938, 32, 20512], [136163, 35, 29224], [328350, 37, 96489.63]
          ],
          mfj: [
            [0, 0, 0], [16100, 10, 0], [28500, 12, 1240], [66500, 22, 5800],
            [121800, 24, 17966], [217875, 32, 41024], [272325, 35, 58448], [400450, 37, 103291.75]
          ],
          hoh: [
            [0, 0, 0], [12075, 10, 0], [20925, 12, 885], [45800, 22, 3870],
            [64925, 24, 8077.5], [112950, 32, 19603.5], [140175, 35, 28315.5], [332375, 37, 95585.5]
          ]
        }
      },
      missouri: {
        sutaRatePct: 2.376,
        sutaWageBase: 9000,
        moDeductionSingle: 16100,
        moDeductionMfjSpouseWorks: 16100,
        moDeductionMfs: 16100,
        moDeductionMfjSpouseNotWorking: 32200,
        moDeductionHoh: 24150,
        // Each row: [Missouri taxable income over, rate %, accumulated tax at that point]
        brackets: [
          [0, 0, 0], [1348, 2, 0], [2696, 2.5, 27], [4044, 3, 61],
          [5392, 3.5, 101], [6740, 4, 148], [8088, 4.5, 202], [9436, 4.7, 263]
        ]
      }
    };
  }

  function fedTableKey(status) {
    if (status === 'mfj') return 'mfj';
    if (status === 'hoh') return 'hoh';
    return 'single'; // single and married filing separately share one table
  }

  function findRow(table, amount) {
    var row = table[0];
    for (var i = 0; i < table.length; i++) {
      if (amount >= table[i][0]) row = table[i];
      else break;
    }
    return row;
  }

  /* ---------- Federal income tax withholding (IRS Pub 15-T 2026, Worksheet 1A) ---------- */
  function federalWithholding(gross, periods, w4, settings) {
    var f = settings.federal;
    var step2 = !!w4.step2;
    var annualWages = gross * periods;
    var adjustment = step2 ? 0 : (w4.filingStatus === 'mfj' ? num(f.w4AdjustMfj) : num(f.w4AdjustOther));
    var adjustedAnnual = clamp0(annualWages + num(w4.otherIncome) - num(w4.deductions) - adjustment);
    var tables = step2 ? f.step2 : f.standard;
    var row = findRow(tables[fedTableKey(w4.filingStatus)], adjustedAnnual);
    var annualTentative = row[2] + (row[1] / 100) * (adjustedAnnual - row[0]);
    var perPeriod = annualTentative / periods;
    perPeriod -= num(w4.dependentsCredit) / periods;
    perPeriod = clamp0(perPeriod);
    perPeriod += num(w4.extraWithholding);
    return r2(clamp0(perPeriod));
  }

  /* ---------- Missouri income tax withholding (2026 Missouri Withholding Tax Formula) ---------- */
  function missouriWithholding(gross, periods, mo, settings) {
    var m = settings.missouri;
    var st = null;
    for (var i = 0; i < MO_STATUSES.length; i++) {
      if (MO_STATUSES[i].key === mo.filingStatus) st = MO_STATUSES[i];
    }
    var deduction = num(m[(st || MO_STATUSES[0]).deductionKey]);
    var annualWage = gross * periods;
    var taxable = clamp0(annualWage - deduction);
    var row = findRow(m.brackets, taxable);
    var annualTax = row[2] + (row[1] / 100) * (taxable - row[0]);
    // Missouri requires withholding rounded to the nearest whole dollar per pay period.
    var perPeriod = Math.round(annualTax / periods);
    perPeriod += num(mo.extraWithholding);
    return r2(clamp0(perPeriod));
  }

  /* ---------- One paycheck, using year-to-date amounts before this check ---------- */
  function calculatePaycheck(input, ytdBefore, settings) {
    var st = settings || defaultSettings();
    var f = st.federal;
    var m = st.missouri;
    var freq = FREQUENCIES[input.frequency] || FREQUENCIES.biweekly;
    var periods = freq.periods;
    var gross = r2(clamp0(num(input.payPerPeriod)));
    var ytd = ytdBefore || {};

    // Social Security: 6.2% up to the annual wage base.
    var ssWages = r2(clamp0(Math.min(gross, num(f.ssWageBase) - num(ytd.ssWages))));
    var socialSecurity = r2(ssWages * num(f.ssRatePct) / 100);

    // Medicare: 1.45% on all wages. Extra 0.9% (employee only) on wages over $200,000 YTD.
    var medicareWages = gross;
    var medicare = r2(medicareWages * num(f.medicareRatePct) / 100);
    var addlMedicareWages = r2(clamp0(Math.min(gross, num(ytd.medicareWages) + gross - num(f.addlMedicareThreshold))));
    var addlMedicare = r2(addlMedicareWages * num(f.addlMedicareRatePct) / 100);

    var federal = federalWithholding(gross, periods, input, st);
    var moTax = input.state === 'MO' || !input.state
      ? missouriWithholding(gross, periods, input, st)
      : 0;

    var totalWithheld = r2(federal + socialSecurity + medicare + addlMedicare + moTax);
    var netPay = r2(gross - totalWithheld);

    // Employer side.
    var employerSS = socialSecurity; // same rate and wage base as the employee share
    var employerMedicare = r2(medicareWages * num(f.medicareRatePct) / 100);
    var futaWages = r2(clamp0(Math.min(gross, num(f.futaWageBase) - num(ytd.futaWages))));
    var futa = r2(futaWages * num(f.futaRatePct) / 100);
    var sutaWages = r2(clamp0(Math.min(gross, num(m.sutaWageBase) - num(ytd.sutaWages))));
    var suta = r2(sutaWages * num(m.sutaRatePct) / 100);
    var totalEmployerTaxes = r2(employerSS + employerMedicare + futa + suta);
    var totalCost = r2(gross + totalEmployerTaxes);

    return {
      periods: periods,
      annualGross: r2(gross * periods),
      gross: gross,
      federal: federal,
      socialSecurity: socialSecurity,
      medicare: medicare,
      addlMedicare: addlMedicare,
      moTax: moTax,
      totalWithheld: totalWithheld,
      netPay: netPay,
      employerSS: employerSS,
      employerMedicare: employerMedicare,
      futa: futa,
      suta: suta,
      totalEmployerTaxes: totalEmployerTaxes,
      totalCost: totalCost,
      // wage amounts that count toward the yearly limits
      ssWages: ssWages,
      medicareWages: medicareWages,
      addlMedicareWages: addlMedicareWages,
      futaWages: futaWages,
      sutaWages: sutaWages
    };
  }

  function emptyYtd() {
    return {
      gross: 0, federal: 0, socialSecurity: 0, medicare: 0, addlMedicare: 0, moTax: 0,
      totalWithheld: 0, netPay: 0, employerSS: 0, employerMedicare: 0, futa: 0, suta: 0,
      totalEmployerTaxes: 0, totalCost: 0,
      ssWages: 0, medicareWages: 0, addlMedicareWages: 0, futaWages: 0, sutaWages: 0
    };
  }

  /* ---------- Totals for a list of saved runs (already filtered by tax year) ---------- */
  function summarizeRuns(runs) {
    var t = emptyYtd();
    t.count = 0;
    for (var i = 0; i < runs.length; i++) {
      var c = runs[i].calc || {};
      t.count++;
      for (var k in t) {
        if (k !== 'count' && Object.prototype.hasOwnProperty.call(c, k)) t[k] += num(c[k]);
      }
    }
    for (var key in t) {
      if (key !== 'count') t[key] = r2(t[key]);
    }
    t.w2 = {
      box1: t.gross,
      box2: t.federal,
      box3: t.ssWages,
      box4: t.socialSecurity,
      box5: t.medicareWages,
      box6: r2(t.medicare + t.addlMedicare)
    };
    return t;
  }

  function ytdBefore(runs) {
    var s = summarizeRuns(runs);
    return {
      gross: s.gross,
      ssWages: s.ssWages,
      medicareWages: s.medicareWages,
      addlMedicareWages: s.addlMedicareWages,
      futaWages: s.futaWages,
      sutaWages: s.sutaWages
    };
  }

  function runsForYear(runs, taxYear) {
    return (runs || []).filter(function (r) { return Number(r.taxYear) === Number(taxYear); });
  }

  /* ---------- Table text (for the editable settings tab): "atLeast, ratePct, base" per line ---------- */
  function tableToText(table) {
    return (table || []).map(function (r) { return r.join(', '); }).join('\n');
  }
  function textToTable(text) {
    var rows = [];
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var parts = line.replace(/,/g, ' ').trim().split(/\s+/);
      if (parts.length < 3) return;
      var a = parseFloat(parts[0]), b = parseFloat(parts[1]), c = parseFloat(parts[2]);
      if (isFinite(a) && isFinite(b) && isFinite(c)) rows.push([a, b, c]);
    });
    rows.sort(function (x, y) { return x[0] - y[0]; });
    return rows.length ? rows : null;
  }

  function mergeSettings(base, saved) {
    var out = defaultSettings();
    if (!saved) return out;
    if (saved.federal) {
      for (var k in out.federal) {
        if (k === 'standard' || k === 'step2') continue;
        if (typeof saved.federal[k] === 'number' && isFinite(saved.federal[k])) out.federal[k] = saved.federal[k];
      }
      ['standard', 'step2'].forEach(function (mode) {
        if (!saved.federal[mode]) return;
        ['single', 'mfj', 'hoh'].forEach(function (status) {
          var t = saved.federal[mode][status];
          if (Array.isArray(t) && t.length && t.every(function (r) { return Array.isArray(r) && r.length === 3; })) {
            out.federal[mode][status] = t;
          }
        });
      });
    }
    if (saved.missouri) {
      for (var k2 in out.missouri) {
        if (k2 === 'brackets') continue;
        if (typeof saved.missouri[k2] === 'number' && isFinite(saved.missouri[k2])) out.missouri[k2] = saved.missouri[k2];
      }
      if (Array.isArray(saved.missouri.brackets) && saved.missouri.brackets.length &&
          saved.missouri.brackets.every(function (r) { return Array.isArray(r) && r.length === 3; })) {
        out.missouri.brackets = saved.missouri.brackets;
      }
    }
    return out;
  }

  return {
    FREQUENCIES: FREQUENCIES,
    FEDERAL_STATUSES: FEDERAL_STATUSES,
    MO_STATUSES: MO_STATUSES,
    STATES: STATES,
    defaultSettings: defaultSettings,
    mergeSettings: mergeSettings,
    federalWithholding: federalWithholding,
    missouriWithholding: missouriWithholding,
    calculatePaycheck: calculatePaycheck,
    emptyYtd: emptyYtd,
    summarizeRuns: summarizeRuns,
    ytdBefore: ytdBefore,
    runsForYear: runsForYear,
    tableToText: tableToText,
    textToTable: textToTable,
    round2: r2
  };
});
