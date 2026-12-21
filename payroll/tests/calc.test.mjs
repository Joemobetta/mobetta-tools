import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../calc.js');
const P = require('../pdf.js');

const S = C.defaultSettings();

function baseInput(over = {}) {
  return {
    payPerPeriod: 2500, frequency: 'biweekly', taxYear: 2026, state: 'MO', payDate: '2026-01-09',
    filingStatus: 'single', step2: false, dependentsCredit: 0, otherIncome: 0, deductions: 0, extraWithholding: 0,
    moFilingStatus: 'single', moExtraWithholding: 0,
    ...over
  };
}
const noYtd = C.emptyYtd();

test('Example 1: $1,500 weekly, single, Missouri, first check', () => {
  const r = C.calculatePaycheck(baseInput({ payPerPeriod: 1500, frequency: 'weekly' }), noYtd, S);
  // Federal: annual 78,000 - 8,600 = 69,400 -> 5,800 + 22% * 11,500 = 8,330; / 52 = 160.19
  assert.equal(r.federal, 160.19);
  assert.equal(r.socialSecurity, 93.00);
  assert.equal(r.medicare, 21.75);
  assert.equal(r.addlMedicare, 0);
  // Missouri: annual 78,000 - 16,100 = 61,900 -> 263 + 4.7% * 52,464 = 2,728.81; / 52 = 52.48 -> $52
  assert.equal(r.moTax, 52);
  assert.equal(r.totalWithheld, 326.94);
  assert.equal(r.netPay, 1173.06);
  // Employer
  assert.equal(r.employerSS, 93.00);
  assert.equal(r.employerMedicare, 21.75);
  assert.equal(r.futa, 9.00);            // 0.6% of 1,500
  assert.equal(r.suta, 35.64);           // 2.376% of 1,500
  assert.equal(r.totalEmployerTaxes, 159.39);
  assert.equal(r.totalCost, 1659.39);
});

test('Example 2: $2,500 biweekly, single, Missouri, first check', () => {
  const r = C.calculatePaycheck(baseInput(), noYtd, S);
  // Federal: annual 65,000 - 8,600 = 56,400 -> 1,240 + 12% * 36,500 = 5,620; / 26 = 216.15
  assert.equal(r.federal, 216.15);
  assert.equal(r.socialSecurity, 155.00);
  assert.equal(r.medicare, 36.25);
  assert.equal(r.addlMedicare, 0);
  // Missouri: annual 65,000 - 16,100 = 48,900 -> 263 + 4.7% * 39,464 = 2,117.81; / 26 = 81.45 -> $81
  assert.equal(r.moTax, 81);
  assert.equal(r.totalWithheld, 488.40);
  assert.equal(r.netPay, 2011.60);
  assert.equal(r.employerSS, 155.00);
  assert.equal(r.employerMedicare, 36.25);
  assert.equal(r.futa, 15.00);
  assert.equal(r.suta, 59.40);
  assert.equal(r.totalEmployerTaxes, 265.65);
  assert.equal(r.totalCost, 2765.65);
});

test('Missouri formula matches the official MO DOR example ($35,000, married spouse works, monthly = $59)', () => {
  // Official 2026 example: annual 35,000 - 16,100 = 18,900 -> 707.81 a year; / 12 = $59
  const r = C.missouriWithholding(35000 / 12, 12, { filingStatus: 'mfjSpouseWorks', extraWithholding: 0 }, S);
  assert.equal(r, 59);
});

test('Missouri standard deduction for married spouse does not work ($32,200)', () => {
  const r = C.missouriWithholding(2500, 26, { filingStatus: 'mfjSpouseNotWorking', extraWithholding: 0 }, S);
  // annual 65,000 - 32,200 = 32,800 -> 263 + 4.7% * 23,364 = 1,361.11; / 26 = 52.35 -> $52
  assert.equal(r, 52);
});

test('Missouri head of household deduction ($24,150) and extra withholding', () => {
  const r = C.missouriWithholding(1500, 52, { filingStatus: 'hoh', extraWithholding: 0 }, S);
  // annual 78,000 - 24,150 = 53,850 -> 263 + 4.7% * 44,414 = 2,350.46; / 52 = 45.20 -> $45
  assert.equal(r, 45);
  const r2 = C.missouriWithholding(1500, 52, { filingStatus: 'hoh', extraWithholding: 25 }, S);
  assert.equal(r2, 70);
});

test('Federal withholding matches IRS Pub 15-T 2026 reference cases', () => {
  const f = (gross, periods, w4) => C.federalWithholding(gross, periods, w4, S);
  // Single, $60,000 a year, biweekly, standard W-4 -> $193.08
  assert.equal(f(60000 / 26, 26, { filingStatus: 'single' }), 193.08);
  // Married filing jointly, $100,000 a year, monthly -> $636.67
  assert.equal(f(100000 / 12, 12, { filingStatus: 'mfj' }), 636.67);
  // Head of household, $50,000 a year, weekly -> $52.85
  assert.equal(f(50000 / 52, 52, { filingStatus: 'hoh' }), 52.85);
  // Single, $250,000 a year, semimonthly -> $2,137.67
  assert.equal(f(250000 / 24, 24, { filingStatus: 'single' }), 2137.67);
  // Single, $60,000, biweekly, Step 2 checked -> $337.88
  assert.equal(f(60000 / 26, 26, { filingStatus: 'single', step2: true }), 337.88);
  // Single, $60,000, biweekly, Step 3 credits $2,000 -> $116.15
  assert.equal(f(60000 / 26, 26, { filingStatus: 'single', dependentsCredit: 2000 }), 116.15);
  // Married filing separately uses the single table
  assert.equal(f(60000 / 26, 26, { filingStatus: 'mfs' }), 193.08);
});

test('Federal W-4 Steps 3 and 4a-4c: credits, other income, deductions, extra withholding', () => {
  // $2,500 biweekly single: base federal 216.15
  const r0 = C.federalWithholding(2500, 26, { filingStatus: 'single' }, S);
  assert.equal(r0, 216.15);
  // Step 4c extra withholding $50 per check
  assert.equal(C.federalWithholding(2500, 26, { filingStatus: 'single', extraWithholding: 50 }, S), 266.15);
  // Step 3 credit larger than the tax: floor at 0, then add extra
  assert.equal(C.federalWithholding(2500, 26, { filingStatus: 'single', dependentsCredit: 20000, extraWithholding: 10 }, S), 10);
  // Step 4a other income $10,000 a year: annual 65,000 + 10,000 - 8,600 = 66,400 -> 5,800 + 22% * 8,500 = 7,670; / 26 = 295.00
  assert.equal(C.federalWithholding(2500, 26, { filingStatus: 'single', otherIncome: 10000 }, S), 295.00);
  // Step 4b deductions $5,000 a year: annual 65,000 - 5,000 - 8,600 = 51,400 -> 1,240 + 12% * 31,500 = 5,020; / 26 = 193.08
  assert.equal(C.federalWithholding(2500, 26, { filingStatus: 'single', deductions: 5000 }, S), 193.08);
  // Low wage: annual below the zero bracket -> no federal withholding
  assert.equal(C.federalWithholding(300, 26, { filingStatus: 'single' }, S), 0);
});

test('Yearly wage limits: Social Security cap, Additional Medicare over $200,000, FUTA $7,000, MO SUTA $9,000', () => {
  // 52 weekly checks of $5,000 = $260,000 for the year.
  const runs = [];
  for (let i = 0; i < 52; i++) {
    const ytd = C.ytdBefore(C.runsForYear(runs, 2026));
    const calc = C.calculatePaycheck(baseInput({ payPerPeriod: 5000, frequency: 'weekly' }), ytd, S);
    runs.push({ taxYear: 2026, payDate: `2026-01-${String(i + 1).padStart(2, '0')}`, calc });
  }
  const sum = C.summarizeRuns(runs);
  assert.equal(sum.gross, 260000);
  // Social Security stops at the $184,500 wage base (37 checks: 36 * 5,000 = 180,000, check 37 taxes 4,500)
  assert.equal(sum.ssWages, 184500);
  assert.equal(sum.socialSecurity, 11439.00);       // 6.2% of 184,500
  assert.equal(runs[36].calc.socialSecurity, 279.00);
  assert.equal(runs[36].calc.ssWages, 4500);
  assert.equal(runs[37].calc.socialSecurity, 0);
  assert.equal(runs[37].calc.ssWages, 0);
  // Additional Medicare: only wages over $200,000 (40 checks = 200,000; check 41 starts it)
  assert.equal(runs[39].calc.addlMedicare, 0);
  assert.equal(runs[40].calc.addlMedicare, 45.00);  // 0.9% of 5,000
  assert.equal(sum.addlMedicare, 540.00);           // 0.9% of 60,000
  assert.equal(sum.medicare, 3770.00);              // 1.45% of 260,000
  // No employer match on Additional Medicare
  assert.equal(sum.employerMedicare, 3770.00);
  // FUTA: 0.6% of the first $7,000 = $42.00 max
  assert.equal(sum.futaWages, 7000);
  assert.equal(sum.futa, 42.00);
  // Missouri SUTA: 2.376% of the first $9,000 = $213.84 max
  assert.equal(sum.sutaWages, 9000);
  assert.equal(sum.suta, 213.84);
  // W-2 boxes for the year
  assert.equal(sum.w2.box1, 260000);
  assert.equal(sum.w2.box3, 184500);
  assert.equal(sum.w2.box4, 11439.00);
  assert.equal(sum.w2.box5, 260000);
  assert.equal(sum.w2.box6, 3770.00 + 540.00);
});

test('Year-end W-2 worksheet for 52 weekly runs of $1,500 (single, Missouri)', () => {
  const runs = [];
  for (let i = 0; i < 52; i++) {
    const ytd = C.ytdBefore(C.runsForYear(runs, 2026));
    const calc = C.calculatePaycheck(baseInput({ payPerPeriod: 1500, frequency: 'weekly' }), ytd, S);
    runs.push({ taxYear: 2026, payDate: `2026-01-${String(i + 1).padStart(2, '0')}`, calc });
  }
  const sum = C.summarizeRuns(runs);
  assert.equal(sum.w2.box1, 78000);
  assert.equal(sum.w2.box2, 8329.88);          // 160.19 * 52
  assert.equal(sum.w2.box3, 78000);
  assert.equal(sum.w2.box4, 4836.00);          // 6.2% of 78,000
  assert.equal(sum.w2.box5, 78000);
  assert.equal(sum.w2.box6, 1131.00);          // 1.45% of 78,000
  assert.equal(sum.moTax, 2704);               // 52 * 52
  assert.equal(sum.netPay, 60999.12);          // 1,173.06 * 52
  assert.equal(sum.futa, 42.00);               // capped
  assert.equal(sum.suta, 213.84);              // capped
  assert.equal(sum.totalCost, 78000 + 4836 + 1131 + 42 + 213.84);
});

test('Runs are grouped by tax year', () => {
  const runs = [
    { taxYear: 2026, calc: C.calculatePaycheck(baseInput(), noYtd, S) },
    { taxYear: 2027, calc: C.calculatePaycheck(baseInput(), noYtd, S) }
  ];
  assert.equal(C.runsForYear(runs, 2026).length, 1);
  assert.equal(C.summarizeRuns(C.runsForYear(runs, 2027)).gross, 2500);
  assert.equal(C.summarizeRuns(C.runsForYear(runs, 2025)).count, 0);
});

test('Employer cost equals gross plus employer taxes', () => {
  const r = C.calculatePaycheck(baseInput(), noYtd, S);
  assert.equal(r.totalCost, Math.round((r.gross + r.totalEmployerTaxes + Number.EPSILON) * 100) / 100);
  assert.equal(r.totalEmployerTaxes, Math.round((r.employerSS + r.employerMedicare + r.futa + r.suta + Number.EPSILON) * 100) / 100);
});

test('Editable settings change the result (e.g. a custom SUTA rate and 2027-like wage base)', () => {
  const custom = C.defaultSettings();
  custom.missouri.sutaRatePct = 1.0;
  custom.missouri.sutaWageBase = 8500;
  custom.federal.ssWageBase = 192300;
  custom.missouri.moDeductionSingle = 16600;
  const r = C.calculatePaycheck(baseInput(), noYtd, custom);
  assert.equal(r.suta, 25.00);                    // 1.0% of 2,500
  // MO: annual 65,000 - 16,600 = 48,400 -> 263 + 4.7% * 38,964 = 2,094.31; / 26 = 80.55 -> 81
  assert.equal(r.moTax, 81);
  // Settings survive a save/load round trip through mergeSettings
  const merged = C.mergeSettings(C.defaultSettings(), JSON.parse(JSON.stringify(custom)));
  assert.equal(merged.missouri.sutaRatePct, 1.0);
  assert.equal(merged.federal.ssWageBase, 192300);
  assert.deepEqual(merged.missouri.brackets, C.defaultSettings().missouri.brackets);
  // Bad or missing saved settings fall back to the published figures
  assert.deepEqual(C.mergeSettings(C.defaultSettings(), { federal: { ssRatePct: 'oops' } }).federal.ssRatePct, 6.2);
});

test('Settings table text round trip (editable tables in the Settings tab)', () => {
  const text = C.tableToText(S.missouri.brackets);
  assert.deepEqual(C.textToTable(text), S.missouri.brackets);
  const fed = C.tableToText(S.federal.standard.single);
  assert.deepEqual(C.textToTable(fed), S.federal.standard.single);
  assert.equal(C.textToTable('not a table'), null);
  assert.equal(C.textToTable(''), null);
});

test('PDF builders produce valid PDF files (stub and W-2 worksheet)', () => {
  const run = {
    taxYear: 2026, payDate: '2026-01-09', frequency: 'biweekly',
    calc: C.calculatePaycheck(baseInput({ moExtraWithholding: 0, dependentsCredit: 100 }), noYtd, S)
  };
  const ytd = C.summarizeRuns([run]);
  const stub = P.buildPayStubPdf(run, ytd, 'Dec 21, 2026');
  assert.ok(stub.startsWith('%PDF-1.4'));
  assert.ok(stub.trimEnd().endsWith('%%EOF'));
  assert.ok(stub.includes('JOEGETTA MOBETTA LLC'));
  assert.ok(stub.includes('NET PAY'));
  assert.ok(stub.includes('TOTAL COST TO BUSINESS'));
  // $100 dependents credit -> federal 216.15 - 3.85 = 212.31; net 2,500 - 484.56 = 2,015.44
  assert.equal(run.calc.federal, 212.31);
  assert.ok(stub.includes('NET PAY'));
  assert.ok(stub.includes('$2,015.44'));

  const w2 = P.buildW2Pdf(2026, ytd, 1, 'Dec 21, 2026');
  assert.ok(w2.startsWith('%PDF-1.4'));
  assert.ok(w2.trimEnd().endsWith('%%EOF'));
  assert.ok(w2.includes('Box 1'));
  assert.ok(w2.includes('Box 6'));
  assert.ok(w2.includes('NOT an official Form W-2'));
  // xref offset points at the xref table
  const m = /startxref\n(\d+)\n%%EOF/.exec(w2);
  assert.ok(m);
  assert.equal(w2.slice(Number(m[1]), Number(m[1]) + 4), 'xref');
  assert.equal(P.money(-216.15), '-$216.15');
  assert.equal(P.money(1234567.891), '$1,234,567.89');
});
