/* app.js - Solo Paycheck UI, storage, stubs, W-2 worksheet, settings
 *
 * MOUNT HOOK (to embed inside another page, e.g. the admin area):
 *
 *   <link rel="stylesheet" href="/tools/payroll/styles.css">
 *   <div id="payroll"></div>
 *   <script src="/tools/payroll/calc.js"></script>
 *   <script src="/tools/payroll/pdf.js"></script>
 *   <script src="/tools/payroll/app.js"></script>
 *   <script>
 *     var payroll = SoloPaycheck.mount(document.getElementById('payroll'), {
 *       storageKey: 'solo-paycheck-v1',
 *       initialTab: 'pay'
 *     });
 *   </script>
 *
 * When the invoicing app.js is loaded first, JoegettaMobetta.mountPayroll is
 * also available and takes the same arguments.
 *
 * The mount fills the container, keeps all styles scoped under .sp-app, and
 * returns a small controller:
 *   payroll.setTab('runs'), payroll.getRuns(), payroll.getSettings(),
 *   payroll.getTotals(year?), payroll.destroy()
 *
 * Printing uses #printArea on <body> and the class body.sp-printing.
 */
(function (global) {
  'use strict';

  var C = global.PayCalc;
  var P = global.PayPdf;
  var VERSION = '1.0.0';
  var DEFAULT_STORAGE_KEY = 'solo-paycheck-v1';
  var TABS = ['pay', 'runs', 'yearend', 'settings'];

  function money(n) { return P.money(n); }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function toNum(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fmtDate(iso) {
    if (!iso) return '-';
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return String(iso);
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function shellHtml(iconBase) {
    var icon = esc(iconBase + 'icon-192.png');
    return [
      '<header class="top">',
        '<div class="top-inner">',
          '<div class="brand">',
            '<img src="' + icon + '" alt="" width="36" height="36">',
            '<div>',
              '<h1>Solo Paycheck</h1>',
              '<p>Joegetta Mobetta LLC &middot; Joseph Goree</p>',
            '</div>',
          '</div>',
        '</div>',
      '</header>',
      '<nav class="tabs no-print" id="tabs" aria-label="Main sections">',
        '<button type="button" data-tab="pay" class="active" aria-current="page">Pay</button>',
        '<button type="button" data-tab="runs">Runs</button>',
        '<button type="button" data-tab="yearend">Year-End</button>',
        '<button type="button" data-tab="settings">Settings</button>',
      '</nav>',
      '<main id="main">',
        '<div class="notice no-print" role="note">',
          '<strong>Estimates only.</strong> This tool helps Joseph pay himself and save for taxes. It does not file payroll taxes or forms. Check with a tax pro.',
        '</div>',
        '<section id="tab-pay" class="tab-panel" data-panel="pay">',
          '<div id="payForm">',
            '<div class="card">',
              '<h2>Pay details</h2>',
              '<div class="grid2">',
                '<label class="field">',
                  '<span>Pay per period (gross)</span>',
                  '<div class="money-input"><span>$</span><input id="f-pay" type="number" inputmode="decimal" min="0" step="0.01" value="2500"></div>',
                '</label>',
                '<label class="field">',
                  '<span>Pay frequency</span>',
                  '<select id="f-freq">',
                    '<option value="weekly">Weekly (52/year)</option>',
                    '<option value="biweekly" selected>Biweekly (26/year)</option>',
                    '<option value="semimonthly">Semimonthly (24/year)</option>',
                    '<option value="monthly">Monthly (12/year)</option>',
                  '</select>',
                '</label>',
                '<label class="field">',
                  '<span>Tax year</span>',
                  '<input id="f-year" type="number" inputmode="numeric" min="2000" max="2100" step="1" value="2026">',
                '</label>',
                '<label class="field">',
                  '<span>State</span>',
                  '<select id="f-state">',
                    '<option value="MO" selected>Missouri</option>',
                  '</select>',
                '</label>',
                '<label class="field span2">',
                  '<span>Pay date</span>',
                  '<input id="f-date" type="date">',
                '</label>',
              '</div>',
            '</div>',
            '<div class="card">',
              '<h2>Federal W-4 <span class="muted">(Form W-4 from 2020 or later)</span></h2>',
              '<div class="grid2">',
                '<label class="field span2">',
                  '<span>Filing status (Step 1c)</span>',
                  '<select id="f-status">',
                    '<option value="single" selected>Single</option>',
                    '<option value="mfj">Married filing jointly</option>',
                    '<option value="mfs">Married filing separately</option>',
                    '<option value="hoh">Head of household</option>',
                  '</select>',
                '</label>',
                '<label class="field span2 check">',
                  '<input id="f-step2" type="checkbox">',
                  '<span>Step 2: multiple jobs or spouse works (box checked)</span>',
                '</label>',
                '<label class="field">',
                  '<span>Dependents credit (Step 3)</span>',
                  '<div class="money-input"><span>$</span><input id="f-credit" type="number" inputmode="decimal" min="0" step="0.01" value="0"></div>',
                '</label>',
                '<label class="field">',
                  '<span>Extra withholding per paycheck (Step 4c)</span>',
                  '<div class="money-input"><span>$</span><input id="f-extra" type="number" inputmode="decimal" min="0" step="0.01" value="0"></div>',
                '</label>',
                '<label class="field">',
                  '<span>Other income, annual (Step 4a)</span>',
                  '<div class="money-input"><span>$</span><input id="f-other" type="number" inputmode="decimal" min="0" step="0.01" value="0"></div>',
                '</label>',
                '<label class="field">',
                  '<span>Deductions, annual (Step 4b)</span>',
                  '<div class="money-input"><span>$</span><input id="f-deduct" type="number" inputmode="decimal" min="0" step="0.01" value="0"></div>',
                '</label>',
              '</div>',
            '</div>',
            '<div class="card">',
              '<h2>Missouri W-4 <span class="muted">(Form MO W-4)</span></h2>',
              '<div class="grid2">',
                '<label class="field span2">',
                  '<span>Missouri filing status</span>',
                  '<select id="f-mo-status">',
                    '<option value="single" selected>Single</option>',
                    '<option value="mfjSpouseWorks">Married, spouse works</option>',
                    '<option value="mfs">Married filing separately</option>',
                    '<option value="mfjSpouseNotWorking">Married, spouse does not work</option>',
                    '<option value="hoh">Head of household</option>',
                  '</select>',
                '</label>',
                '<label class="field span2">',
                  '<span>Missouri extra withholding per paycheck (Line 2)</span>',
                  '<div class="money-input"><span>$</span><input id="f-mo-extra" type="number" inputmode="decimal" min="0" step="0.01" value="0"></div>',
                '</label>',
              '</div>',
            '</div>',
          '</div>',
          '<div class="card result" id="resultCard" aria-live="polite"></div>',
          '<div id="payError" class="error-box" hidden></div>',
          '<div class="actions no-print">',
            '<button type="button" class="btn primary" id="btn-save">Save pay run</button>',
            '<button type="button" class="btn" id="btn-print-stub">Print stub</button>',
            '<button type="button" class="btn" id="btn-pdf-stub">Save stub PDF</button>',
          '</div>',
        '</section>',
        '<section id="tab-runs" class="tab-panel" data-panel="runs" hidden>',
          '<div id="runsContent"></div>',
        '</section>',
        '<section id="tab-yearend" class="tab-panel" data-panel="yearend" hidden>',
          '<div id="yearendContent"></div>',
        '</section>',
        '<section id="tab-settings" class="tab-panel" data-panel="settings" hidden>',
          '<div id="settingsContent"></div>',
        '</section>',
      '</main>',
      '<div id="modal" class="modal no-print" hidden>',
        '<div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="modalTitle">',
          '<div class="modal-head">',
            '<h2 id="modalTitle">Pay stub</h2>',
            '<button type="button" class="btn small" id="modalClose" aria-label="Close">Close</button>',
          '</div>',
          '<div class="modal-actions">',
            '<button type="button" class="btn primary" id="modalPrint">Print</button>',
            '<button type="button" class="btn" id="modalPdf">Save PDF</button>',
          '</div>',
          '<div id="modalBody" class="doc"></div>',
        '</div>',
      '</div>',
      '<div id="toast" class="toast no-print" aria-live="polite" hidden></div>'
    ].join('');
  }

  function createApp(container, options) {
    if (!container) throw new Error('SoloPaycheck.mount: container element is required');
    var opts = options || {};
    var STORAGE_KEY = typeof opts.storageKey === 'string' && opts.storageKey ? opts.storageKey : DEFAULT_STORAGE_KEY;
    var DEFAULT_YEAR = 2026; // year of the published figures shipped with the app
    var iconBase = typeof opts.iconBase === 'string' && opts.iconBase ? opts.iconBase : 'icons/';

    var root = document.createElement('div');
    root.className = 'sp-app';
    root.innerHTML = shellHtml(iconBase);
    container.innerHTML = '';
    container.appendChild(root);

    function $(sel, r) { return (r || root).querySelector(sel); }
    function $$(sel, r) { return Array.prototype.slice.call((r || root).querySelectorAll(sel)); }

  var state = {
    settings: C.defaultSettings(),
    runs: [],
    ui: { tab: TABS.indexOf(opts.initialTab) !== -1 ? opts.initialTab : 'pay', year: null, modal: null }
  };
  var printAreaEl = null;
  var onDocClick = null;
  var onDocKeydown = null;

  /* ---------------- storage ---------------- */
  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        state.settings = C.mergeSettings(C.defaultSettings(), data.settings);
        state.runs = Array.isArray(data.runs) ? data.runs : [];
      }
    } catch (e) { /* private mode or bad data: start fresh */ }
  }
  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, settings: state.settings, runs: state.runs }));
    } catch (e) {
      toast('Could not save on this device. Check browser storage settings.');
    }
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2600);
  }
  function showError(msg) {
    var el = $('#payError');
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.textContent = msg;
    el.hidden = false;
  }

  /* ---------------- pay form ---------------- */
  function readForm() {
    var year = Math.round(toNum($('#f-year').value));
    if (year < 2000 || year > 2100) year = DEFAULT_YEAR;
    return {
      payPerPeriod: toNum($('#f-pay').value),
      frequency: $('#f-freq').value,
      taxYear: year,
      state: $('#f-state').value,
      payDate: $('#f-date').value || todayISO(),
      filingStatus: $('#f-status').value,
      step2: $('#f-step2').checked,
      dependentsCredit: toNum($('#f-credit').value),
      otherIncome: toNum($('#f-other').value),
      deductions: toNum($('#f-deduct').value),
      extraWithholding: toNum($('#f-extra').value),
      moFilingStatus: $('#f-mo-status').value,
      moExtraWithholding: toNum($('#f-mo-extra').value)
    };
  }

  function ytdFor(input) {
    return C.ytdBefore(C.runsForYear(state.runs, input.taxYear));
  }

  function rowsHtml(rows) {
    return rows.map(function (r) { return r; }).join('');
  }

  function renderResult() {
    var input = readForm();
    var ytd = ytdFor(input);
    var c = C.calculatePaycheck(input, ytd, state.settings);
    var freq = C.FREQUENCIES[input.frequency];
    var f = state.settings.federal;
    var m = state.settings.missouri;
    var left = {
      ss: Math.max(0, f.ssWageBase - ytd.ssWages),
      futa: Math.max(0, f.futaWageBase - ytd.futaWages),
      suta: Math.max(0, m.sutaWageBase - ytd.sutaWages)
    };
    var html = '';
    html += '<h2>This paycheck</h2>';
    html += '<p class="sub">' + esc(freq.label) + ' &middot; gross ' + money(c.gross) + ' &middot; ' + (c.annualGross ? money(c.annualGross) + ' a year' : '') + '</p>';
    html += '<div class="net-row"><span class="lbl">Net take-home pay</span><span class="amt">' + money(c.netPay) + '</span></div>';
    html += '<table class="rows"><tbody>';
    html += '<tr class="group-title"><td colspan="2">Employee &middot; taken from this paycheck</td></tr>';
    html += '<tr><td>Gross pay</td><td>' + money(c.gross) + '</td></tr>';
    html += '<tr><td>Federal income tax</td><td>' + money(-c.federal) + '</td></tr>';
    html += '<tr><td>Social Security (' + f.ssRatePct + '%)</td><td>' + money(-c.socialSecurity) + '</td></tr>';
    html += '<tr><td>Medicare (' + f.medicareRatePct + '%)</td><td>' + money(-c.medicare) + '</td></tr>';
    html += '<tr' + (c.addlMedicare === 0 ? ' class="zero"' : '') + '><td>Additional Medicare (' + f.addlMedicareRatePct + '%, wages over ' + money(f.addlMedicareThreshold) + ' YTD)</td><td>' + money(-c.addlMedicare) + '</td></tr>';
    html += '<tr><td>Missouri income tax</td><td>' + money(-c.moTax) + '</td></tr>';
    html += '<tr class="total"><td>Total withheld</td><td>' + money(-c.totalWithheld) + '</td></tr>';
    html += '<tr class="group-title"><td colspan="2">Employer &middot; paid by the business</td></tr>';
    html += '<tr><td>Employer Social Security (' + f.ssRatePct + '%)</td><td>' + money(c.employerSS) + '</td></tr>';
    html += '<tr><td>Employer Medicare (' + f.medicareRatePct + '%)</td><td>' + money(c.employerMedicare) + '</td></tr>';
    html += '<tr><td>FUTA (' + f.futaRatePct + '% on first ' + money(f.futaWageBase) + ')</td><td>' + money(c.futa) + '</td></tr>';
    html += '<tr><td>Missouri SUTA (' + m.sutaRatePct + '% new-employer rate, first ' + money(m.sutaWageBase) + ')</td><td>' + money(c.suta) + '</td></tr>';
    html += '<tr class="sub-row"><td>Total employer taxes</td><td>' + money(c.totalEmployerTaxes) + '</td></tr>';
    html += '<tr class="total"><td>Total cost to the business</td><td>' + money(c.totalCost) + '</td></tr>';
    html += '</tbody></table>';
    html += '<p class="note">Year-to-date before this check (' + input.taxYear + ' saved runs): gross ' + money(ytd.gross) + '. Wage limits left: Social Security ' + money(left.ss) + ' &middot; FUTA ' + money(left.futa) + ' &middot; Missouri SUTA ' + money(left.suta) + '.</p>';
    html += '<p class="note">Methods: federal income tax uses the IRS Publication 15-T (2026) percentage method (Worksheet 1A). Missouri income tax uses the 2026 Missouri Withholding Tax Formula (Missouri DOR), rounded to whole dollars each pay period. Social Security, Medicare, FUTA and SUTA are taken from IRS Publication 15 (2026) and the Missouri DES 2026 rate table. Figures are editable in Settings.</p>';
    $('#resultCard').innerHTML = html;
  }

  function saveRun() {
    var input = readForm();
    if (!(input.payPerPeriod > 0)) {
      showError('Enter pay per period first. It must be more than $0.');
      $('#f-pay').focus();
      return;
    }
    showError('');
    var ytd = ytdFor(input);
    var calc = C.calculatePaycheck(input, ytd, state.settings);
    var run = {
      id: uid(),
      createdAt: new Date().toISOString(),
      taxYear: input.taxYear,
      payDate: input.payDate,
      payPerPeriod: input.payPerPeriod,
      frequency: input.frequency,
      state: input.state,
      filingStatus: input.filingStatus,
      step2: input.step2,
      dependentsCredit: input.dependentsCredit,
      otherIncome: input.otherIncome,
      deductions: input.deductions,
      extraWithholding: input.extraWithholding,
      moFilingStatus: input.moFilingStatus,
      moExtraWithholding: input.moExtraWithholding,
      calc: calc
    };
    state.runs.push(run);
    save();
    toast('Pay run saved for ' + fmtDate(run.payDate) + '.');
    renderAll();
    updatePreview();
  }

  function deleteRun(id) {
    var run = state.runs.filter(function (r) { return r.id === id; })[0];
    if (!run) return;
    if (!window.confirm('Delete the pay run for ' + fmtDate(run.payDate) + ' (' + money(run.calc.gross) + ' gross)? Year-to-date totals will change.')) return;
    state.runs = state.runs.filter(function (r) { return r.id !== id; });
    save();
    toast('Pay run deleted.');
    renderAll();
    updatePreview();
  }

  /* ---------------- years / runs helpers ---------------- */
  function yearList() {
    var seen = {};
    state.runs.forEach(function (r) { seen[Number(r.taxYear)] = true; });
    var years = Object.keys(seen).map(Number).sort(function (a, b) { return b - a; });
    if (!years.length) years = [DEFAULT_YEAR];
    return years;
  }
  function selectedYear() {
    var years = yearList();
    if (state.ui.year && years.indexOf(Number(state.ui.year)) !== -1) return Number(state.ui.year);
    state.ui.year = years[0];
    return years[0];
  }
  function sortedRuns(year) {
    return C.runsForYear(state.runs, year).slice().sort(function (a, b) {
      if (a.payDate !== b.payDate) return a.payDate < b.payDate ? -1 : 1;
      return String(a.createdAt).localeCompare(String(b.createdAt));
    });
  }
  function yearSelectHtml(id, year) {
    var years = yearList();
    return '<div class="toolbar"><label for="' + id + '">Tax year</label><select id="' + id + '" data-year-select>' +
      years.map(function (y) { return '<option value="' + y + '"' + (y === year ? ' selected' : '') + '>' + y + '</option>'; }).join('') +
      '</select></div>';
  }

  function ytdTableHtml(s) {
    return '<table class="rows"><tbody>' +
      '<tr class="group-title"><td colspan="2">Employee &middot; year to date</td></tr>' +
      '<tr><td>Gross pay</td><td>' + money(s.gross) + '</td></tr>' +
      '<tr><td>Federal income tax withheld</td><td>' + money(s.federal) + '</td></tr>' +
      '<tr><td>Social Security withheld</td><td>' + money(s.socialSecurity) + '</td></tr>' +
      '<tr><td>Medicare withheld (1.45%)</td><td>' + money(s.medicare) + '</td></tr>' +
      '<tr><td>Additional Medicare withheld (0.9%)</td><td>' + money(s.addlMedicare) + '</td></tr>' +
      '<tr><td>Missouri income tax withheld</td><td>' + money(s.moTax) + '</td></tr>' +
      '<tr class="total"><td>Net take-home pay</td><td>' + money(s.netPay) + '</td></tr>' +
      '<tr class="group-title"><td colspan="2">Employer &middot; year to date</td></tr>' +
      '<tr><td>Employer Social Security</td><td>' + money(s.employerSS) + '</td></tr>' +
      '<tr><td>Employer Medicare</td><td>' + money(s.employerMedicare) + '</td></tr>' +
      '<tr><td>FUTA</td><td>' + money(s.futa) + '</td></tr>' +
      '<tr><td>Missouri SUTA</td><td>' + money(s.suta) + '</td></tr>' +
      '<tr class="sub-row"><td>Total employer taxes</td><td>' + money(s.totalEmployerTaxes) + '</td></tr>' +
      '<tr class="total"><td>Total cost to the business</td><td>' + money(s.totalCost) + '</td></tr>' +
      '</tbody></table>';
  }

  /* ---------------- Runs tab ---------------- */
  function renderRuns() {
    var year = selectedYear();
    var runs = sortedRuns(year);
    var summary = C.summarizeRuns(runs);
    var html = yearSelectHtml('runs-year', year);

    html += '<div class="card"><h2>Year-to-date totals &middot; ' + year + '</h2>' +
      '<p class="sub muted" style="margin:0 0 8px;color:var(--muted);font-size:0.84rem">' + runs.length + ' saved pay run' + (runs.length === 1 ? '' : 's') + ' in ' + year + '.</p>' +
      ytdTableHtml(summary) + '</div>';

    html += '<div class="card"><h2>Saved pay runs</h2>';
    if (!runs.length) {
      html += '<p class="empty">No saved pay runs for ' + year + ' yet. Go to the Pay tab, check the numbers, and tap <strong>Save pay run</strong>.</p>';
    } else {
      var acc = [];
      runs.forEach(function (run) {
        acc.push(run);
        var after = C.summarizeRuns(acc);
        var c = run.calc;
        var freq = C.FREQUENCIES[run.frequency];
        html += '<div class="run-item">' +
          '<div class="run-top"><span class="run-date">' + fmtDate(run.payDate) + '</span>' +
          '<span class="run-meta">' + esc(freq ? freq.label : run.frequency) + ' &middot; ' + esc(run.filingStatus.toUpperCase()) + (run.step2 ? ' &middot; Step 2 checked' : '') + '</span></div>' +
          '<div class="run-figs">' +
          '<span>Gross <b>' + money(c.gross) + '</b></span>' +
          '<span>Federal <b>' + money(c.federal) + '</b></span>' +
          '<span>MO <b>' + money(c.moTax) + '</b></span>' +
          '<span>Net <b>' + money(c.netPay) + '</b></span>' +
          '<span>YTD net <b>' + money(after.netPay) + '</b></span>' +
          '</div>' +
          '<div class="run-btns">' +
          '<button type="button" class="btn" data-action="stub" data-id="' + run.id + '">View stub</button>' +
          '<button type="button" class="btn danger" data-action="delete-run" data-id="' + run.id + '">Delete</button>' +
          '</div></div>';
      });
    }
    html += '</div>';
    $('#runsContent').innerHTML = html;

    var sel = $('#runs-year');
    if (sel) sel.addEventListener('change', function () { state.ui.year = Number(sel.value); renderRuns(); });
  }

  /* ---------------- stub + W-2 documents ---------------- */
  function stubDocHtml(run, ytd) {
    var c = run.calc;
    var freq = C.FREQUENCIES[run.frequency];
    var f = state.settings.federal;
    var m = state.settings.missouri;
    return '<div class="doc">' +
      '<h2>JOEGETTA MOBETTA LLC</h2>' +
      '<p class="doc-sub">Pay stub (estimate) &middot; Employee: Joseph Goree</p>' +
      '<table class="rows"><tbody>' +
      '<tr><td>Pay date</td><td>' + fmtDate(run.payDate) + '</td></tr>' +
      '<tr><td>Pay frequency</td><td>' + esc(freq ? freq.label : run.frequency) + '</td></tr>' +
      '<tr><td>Tax year</td><td>' + run.taxYear + '</td></tr>' +
      '<tr><td>State</td><td>Missouri</td></tr>' +
      '</tbody></table>' +
      '<h3>Earnings</h3>' +
      '<table class="rows"><tbody><tr><td>Gross pay</td><td>' + money(c.gross) + '</td></tr></tbody></table>' +
      '<h3>Employee taxes withheld</h3>' +
      '<table class="rows"><tbody>' +
      '<tr><td>Federal income tax</td><td>' + money(c.federal) + '</td></tr>' +
      '<tr><td>Social Security (' + f.ssRatePct + '%)</td><td>' + money(c.socialSecurity) + '</td></tr>' +
      '<tr><td>Medicare (' + f.medicareRatePct + '%)</td><td>' + money(c.medicare) + '</td></tr>' +
      '<tr><td>Additional Medicare (' + f.addlMedicareRatePct + '%)</td><td>' + money(c.addlMedicare) + '</td></tr>' +
      '<tr><td>Missouri income tax</td><td>' + money(c.moTax) + '</td></tr>' +
      '<tr class="strong"><td>Total withheld</td><td>' + money(c.totalWithheld) + '</td></tr>' +
      '</tbody></table>' +
      '<div class="net-row"><span class="lbl">Net pay</span><span class="amt">' + money(c.netPay) + '</span></div>' +
      '<h3>Year to date (through this check)</h3>' +
      '<table class="rows"><tbody>' +
      '<tr><td>Gross pay</td><td>' + money(ytd.gross) + '</td></tr>' +
      '<tr><td>Federal income tax</td><td>' + money(ytd.federal) + '</td></tr>' +
      '<tr><td>Social Security</td><td>' + money(ytd.socialSecurity) + '</td></tr>' +
      '<tr><td>Medicare (including additional)</td><td>' + money(ytd.medicare + ytd.addlMedicare) + '</td></tr>' +
      '<tr><td>Missouri income tax</td><td>' + money(ytd.moTax) + '</td></tr>' +
      '<tr><td>Net pay</td><td>' + money(ytd.netPay) + '</td></tr>' +
      '</tbody></table>' +
      '<h3>Employer cost (paid by the business, not taken from pay)</h3>' +
      '<table class="rows"><tbody>' +
      '<tr><td>Employer Social Security</td><td>' + money(c.employerSS) + '</td></tr>' +
      '<tr><td>Employer Medicare</td><td>' + money(c.employerMedicare) + '</td></tr>' +
      '<tr><td>FUTA (' + f.futaRatePct + '% on first ' + money(f.futaWageBase) + ')</td><td>' + money(c.futa) + '</td></tr>' +
      '<tr><td>Missouri SUTA (' + m.sutaRatePct + '% new-employer rate)</td><td>' + money(c.suta) + '</td></tr>' +
      '<tr class="strong"><td>Total employer taxes</td><td>' + money(c.totalEmployerTaxes) + '</td></tr>' +
      '<tr class="total"><td>Total cost to business</td><td>' + money(c.totalCost) + '</td></tr>' +
      '</tbody></table>' +
      '<p class="doc-foot">Estimate only. Not an official pay stub or tax form. This tool does not file payroll taxes. Keep with your payroll records and check with a tax pro.</p>' +
      '</div>';
  }

  function w2DocHtml(year, summary, count) {
    var w = summary.w2;
    function cell(box, title, num, desc) {
      return '<div class="w2cell"><div class="b">Box ' + box + '</div><div class="d">' + title + '</div><div class="n">' + money(num) + '</div>' + (desc ? '<div class="d">' + desc + '</div>' : '') + '</div>';
    }
    return '<div class="doc">' +
      '<h2>JOEGETTA MOBETTA LLC</h2>' +
      '<p class="doc-sub">W-2 worksheet (estimate) &middot; Employee: Joseph Goree &middot; Tax year ' + year + '</p>' +
      '<h3>Form W-2 boxes 1&ndash;6</h3>' +
      '<div class="w2box">' +
      cell(1, 'Wages, tips, other compensation', w.box1, 'Total gross pay') +
      cell(2, 'Federal income tax withheld', w.box2, 'Federal withholding') +
      cell(3, 'Social Security wages', w.box3, 'Capped at the Social Security wage base') +
      cell(4, 'Social Security tax withheld', w.box4, '6.2% of box 3') +
      cell(5, 'Medicare wages and tips', w.box5, 'All gross pay') +
      cell(6, 'Medicare tax withheld', w.box6, '1.45% plus 0.9% additional') +
      '</div>' +
      '<p class="note">Box 1 equals total gross pay because this tool does not track 401(k) or section 125 pre-tax deductions. Box 6 includes the 0.9% Additional Medicare tax. Boxes 7&ndash;14 are not tracked.</p>' +
      '<h3>Year totals (from ' + count + ' saved pay run' + (count === 1 ? '' : 's') + ')</h3>' +
      '<table class="rows"><tbody>' +
      '<tr><td>Gross pay</td><td>' + money(summary.gross) + '</td></tr>' +
      '<tr><td>Total withheld from Joseph</td><td>' + money(summary.totalWithheld) + '</td></tr>' +
      '<tr><td>Net take-home pay</td><td>' + money(summary.netPay) + '</td></tr>' +
      '<tr><td>Employer Social Security</td><td>' + money(summary.employerSS) + '</td></tr>' +
      '<tr><td>Employer Medicare</td><td>' + money(summary.employerMedicare) + '</td></tr>' +
      '<tr><td>FUTA</td><td>' + money(summary.futa) + '</td></tr>' +
      '<tr><td>Missouri SUTA</td><td>' + money(summary.suta) + '</td></tr>' +
      '<tr class="strong"><td>Total cost to the business</td><td>' + money(summary.totalCost) + '</td></tr>' +
      '</tbody></table>' +
      '<p class="doc-foot">Worksheet only &ndash; NOT an official Form W-2. Give it to Joseph or his tax preparer as a summary of the saved pay runs. Estimates only. Check with a tax pro.</p>' +
      '</div>';
  }

  function ytdAfterRun(run) {
    var runs = sortedRuns(run.taxYear);
    var acc = [];
    for (var i = 0; i < runs.length; i++) {
      acc.push(runs[i]);
      if (runs[i].id === run.id) break;
    }
    return C.summarizeRuns(acc);
  }

  function openStubModal(run) {
    var ytd = ytdAfterRun(run);
    var html = stubDocHtml(run, ytd);
    openModal({
      title: 'Pay stub',
      html: html,
      printHtml: html,
      pdf: function () {
        downloadPdf('pay-stub-' + (run.payDate || run.taxYear) + '.pdf', P.buildPayStubPdf(run, ytd, fmtDate(todayISO())));
      }
    });
  }

  function openW2Modal(year, summary, count) {
    var html = w2DocHtml(year, summary, count);
    openModal({
      title: 'W-2 worksheet ' + year,
      html: html,
      printHtml: html,
      pdf: function () {
        downloadPdf('w2-worksheet-' + year + '.pdf', P.buildW2Pdf(year, summary, count, fmtDate(todayISO())));
      }
    });
  }

  /* ---------------- modal ---------------- */
  function openModal(opts) {
    state.ui.modal = opts;
    $('#modalTitle').textContent = opts.title;
    $('#modalBody').innerHTML = opts.html;
    $('#modal').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#modalClose').focus();
  }
  function closeModal() {
    state.ui.modal = null;
    $('#modal').hidden = true;
    document.body.style.overflow = '';
  }

  /* ---------------- Year-End tab ---------------- */
  function renderYearEnd() {
    var year = selectedYear();
    var runs = sortedRuns(year);
    var summary = C.summarizeRuns(runs);
    var html = yearSelectHtml('ye-year', year);

    if (!runs.length) {
      html += '<div class="card"><h2>Year-end summary &middot; ' + year + '</h2>' +
        '<p class="empty">No saved pay runs for ' + year + ' yet. Save pay runs in the Pay tab, then come back here for the W-2 worksheet (boxes 1&ndash;6).</p></div>';
    } else {
      html += '<div class="card"><h2>W-2 worksheet &middot; ' + year + '</h2>' +
        '<p class="note" style="margin-top:0">For Joseph or his tax preparer. Boxes 1&ndash;6, based on ' + runs.length + ' saved pay run' + (runs.length === 1 ? '' : 's') + '. This is a worksheet, not an official Form W-2.</p>' +
        '<div class="inline-doc" style="border:0;padding:0">' + w2DocHtml(year, summary, runs.length) + '</div>' +
        '<div class="actions" style="margin-top:12px">' +
        '<button type="button" class="btn primary" data-action="w2-print">Print worksheet</button>' +
        '<button type="button" class="btn" data-action="w2-pdf">Save worksheet PDF</button>' +
        '</div></div>';

      html += '<div class="card"><h2>Full year totals &middot; ' + year + '</h2>' + ytdTableHtml(summary) +
        '<p class="note">Taxable wage totals: Social Security wages ' + money(summary.ssWages) + ' &middot; FUTA wages ' + money(summary.futaWages) + ' &middot; Missouri SUTA wages ' + money(summary.sutaWages) + '.</p></div>';
    }
    $('#yearendContent').innerHTML = html;

    var sel = $('#ye-year');
    if (sel) sel.addEventListener('change', function () { state.ui.year = Number(sel.value); renderYearEnd(); });
  }

  /* ---------------- Settings tab ---------------- */
  var FEDERAL_FIELDS = [
    { key: 'ssRatePct', label: 'Social Security rate (employee and employer)', unit: '%', step: '0.001' },
    { key: 'ssWageBase', label: 'Social Security wage base (per year)', unit: '$', step: '100' },
    { key: 'medicareRatePct', label: 'Medicare rate (employee and employer)', unit: '%', step: '0.001' },
    { key: 'addlMedicareRatePct', label: 'Additional Medicare rate (employee only)', unit: '%', step: '0.001' },
    { key: 'addlMedicareThreshold', label: 'Additional Medicare threshold (wages over, per year)', unit: '$', step: '100' },
    { key: 'futaRatePct', label: 'FUTA rate after state credit', unit: '%', step: '0.001' },
    { key: 'futaWageBase', label: 'FUTA wage base (per year)', unit: '$', step: '100' },
    { key: 'w4AdjustMfj', label: 'W-4 annual adjustment: married filing jointly (Step 2 not checked)', unit: '$', step: '100' },
    { key: 'w4AdjustOther', label: 'W-4 annual adjustment: all other statuses (Step 2 not checked)', unit: '$', step: '100' }
  ];
  var MO_FIELDS = [
    { key: 'sutaRatePct', label: 'Missouri SUTA new-employer rate', unit: '%', step: '0.001' },
    { key: 'sutaWageBase', label: 'Missouri SUTA wage base (per year)', unit: '$', step: '100' },
    { key: 'moDeductionSingle', label: 'MO standard deduction: Single', unit: '$', step: '50' },
    { key: 'moDeductionMfjSpouseWorks', label: 'MO standard deduction: Married, spouse works', unit: '$', step: '50' },
    { key: 'moDeductionMfs', label: 'MO standard deduction: Married filing separately', unit: '$', step: '50' },
    { key: 'moDeductionMfjSpouseNotWorking', label: 'MO standard deduction: Married, spouse does not work', unit: '$', step: '50' },
    { key: 'moDeductionHoh', label: 'MO standard deduction: Head of household', unit: '$', step: '50' }
  ];
  var FED_TABLES = [
    { mode: 'standard', status: 'single', label: 'Standard table &middot; Single or married filing separately' },
    { mode: 'standard', status: 'mfj', label: 'Standard table &middot; Married filing jointly' },
    { mode: 'standard', status: 'hoh', label: 'Standard table &middot; Head of household' },
    { mode: 'step2', status: 'single', label: 'Step 2 checked table &middot; Single or married filing separately' },
    { mode: 'step2', status: 'mfj', label: 'Step 2 checked table &middot; Married filing jointly' },
    { mode: 'step2', status: 'hoh', label: 'Step 2 checked table &middot; Head of household' }
  ];

  function fieldHtml(section, def) {
    var val = state.settings[section][def.key];
    var id = 'set-' + section + '-' + def.key;
    return '<label class="field" style="margin-bottom:10px"><span>' + def.label + '</span>' +
      (def.unit === '$'
        ? '<div class="money-input"><span>$</span><input id="' + id + '" data-setting="' + section + '.' + def.key + '" type="number" inputmode="decimal" step="' + def.step + '" value="' + val + '"></div>'
        : '<input id="' + id + '" data-setting="' + section + '.' + def.key + '" type="number" inputmode="decimal" step="' + def.step + '" value="' + val + '">') +
      '</label>';
  }

  function renderSettings() {
    var html = '';
    html += '<div class="card settings-section">' +
      '<h3>Federal figures <span class="editable-tag">Editable</span></h3>' +
      '<p class="src">Defaults are the published 2026 figures: IRS Publication 15-T (2026) for federal income tax withholding, and IRS Publication 15 (Circular E, 2026) for Social Security, Medicare, Additional Medicare and FUTA. Every value on this tab is editable. Save after you change a value.</p>' +
      FEDERAL_FIELDS.map(function (d) { return fieldHtml('federal', d); }).join('') +
      '<details class="table-edit"><summary>Federal annual withholding tables (2026) &mdash; editable</summary>' +
      '<p class="hint">One row per line: <strong>at least wage, rate %, tentative amount at that point</strong>. Example: <code>57900, 22, 5800</code> means 22% of the amount over $57,900 plus $5,800.</p>' +
      FED_TABLES.map(function (t) {
        return '<label class="field" style="margin-bottom:10px"><span>' + t.label + '</span>' +
          '<textarea id="set-table-' + t.mode + '-' + t.status + '" data-table="' + t.mode + '.' + t.status + '" spellcheck="false">' +
          esc(C.tableToText(state.settings.federal[t.mode][t.status])) + '</textarea></label>';
      }).join('') +
      '</details>' +
      '<p class="note">FUTA: 6.0% less the 5.4% state credit = 0.6% on the first $7,000. Missouri is not a FUTA credit-reduction state for 2026. Additional Medicare (0.9%) is withheld on wages over $200,000 in a calendar year, employee only.</p>' +
      '</div>';

    html += '<div class="card settings-section">' +
      '<h3>Missouri figures <span class="editable-tag">Editable</span></h3>' +
      '<p class="src">Defaults are the published 2026 figures: Missouri Withholding Tax Formula (Missouri DOR, Employer\'s Tax Guide Form 4282, 2026) and Missouri DES 2026 tax rates (new-employer rate 2.376%, taxable wage base $9,000).</p>' +
      MO_FIELDS.map(function (d) { return fieldHtml('missouri', d); }).join('') +
      '<label class="field" style="margin-bottom:4px"><span>Missouri withholding brackets &mdash; editable</span>' +
      '<textarea id="set-table-mo-brackets" data-table="mo.brackets" spellcheck="false">' +
      esc(C.tableToText(state.settings.missouri.brackets)) + '</textarea></label>' +
      '<p class="hint" style="font-size:0.78rem;color:var(--muted);margin:4px 0 0">One row per line: <strong>Missouri taxable income over, rate %, tax at that point</strong>. The formula result is rounded to the nearest whole dollar each pay period, as Missouri requires.</p>' +
      '</div>';

    html += '<div class="actions">' +
      '<button type="button" class="btn primary" data-action="save-settings">Save settings</button>' +
      '<button type="button" class="btn" data-action="reset-settings">Reset to published 2026 figures</button>' +
      '</div>';

    html += '<div class="card settings-section">' +
      '<h3>Saved data</h3>' +
      '<p class="src">Pay runs and settings are stored only on this device (browser storage). Nothing is sent anywhere. ' + state.runs.length + ' pay run' + (state.runs.length === 1 ? '' : 's') + ' saved.</p>' +
      '<button type="button" class="btn danger" data-action="clear-runs">Delete all saved pay runs</button>' +
      '</div>';

    $('#settingsContent').innerHTML = html;
  }

  function setPath(obj, path, value) {
    var parts = path.split('.');
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
    cur[parts[parts.length - 1]] = value;
  }

  function saveSettingsFromForm() {
    var next = C.defaultSettings(); // keeps the shape, then fills from the inputs
    var badInput = false;
    $$('#settingsContent input[data-setting]').forEach(function (inp) {
      var v = parseFloat(inp.value);
      if (!isFinite(v) || v < 0) { badInput = true; return; }
      setPath(next, inp.dataset.setting, v);
    });
    if (badInput) { toast('One setting is not a valid number. Nothing was saved.'); return; }

    var tableError = null;
    FED_TABLES.forEach(function (t) {
      var el = $('#set-table-' + t.mode + '-' + t.status);
      var parsed = C.textToTable(el.value);
      if (parsed && parsed[0][0] === 0) next.federal[t.mode][t.status] = parsed;
      else tableError = 'Could not read the federal table: ' + t.label.replace(/&middot;/g, '-') + '. Use one row per line: at least, rate %, amount.';
    });
    var moEl = $('#set-table-mo-brackets');
    var moParsed = C.textToTable(moEl.value);
    if (moParsed && moParsed[0][0] === 0) next.missouri.brackets = moParsed;
    else tableError = tableError || 'Could not read the Missouri brackets. Use one row per line: over, rate %, tax.';
    if (tableError) { toast(tableError); return; }

    state.settings = next;
    save();
    renderSettings();
    updatePreview();
    toast('Settings saved.');
  }

  function resetSettings() {
    if (!window.confirm('Reset all figures to the published 2026 defaults?')) return;
    state.settings = C.defaultSettings();
    save();
    renderSettings();
    updatePreview();
    toast('Figures reset to the published 2026 defaults.');
  }

  function clearRuns() {
    if (!state.runs.length) { toast('There are no saved pay runs.'); return; }
    if (!window.confirm('Delete all ' + state.runs.length + ' saved pay runs? This cannot be undone.')) return;
    state.runs = [];
    state.ui.year = null;
    save();
    renderAll();
    updatePreview();
    toast('All saved pay runs deleted.');
  }

  /* ---------------- PDF download ---------------- */
  function downloadPdf(filename, pdfString) {
    try {
      var bytes = P.toBytes(pdfString);
      var blob = new Blob([bytes], { type: 'application/pdf' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      toast('PDF saved: ' + filename);
    } catch (e) {
      toast('Could not create the PDF here. Use Print and choose "Save as PDF".');
    }
  }

  function printHtml(html) {
    var area = document.getElementById('printArea');
    if (!area) {
      area = document.createElement('div');
      area.id = 'printArea';
      area.setAttribute('aria-hidden', 'true');
      document.body.appendChild(area);
      printAreaEl = area;
    }
    area.innerHTML = html;
    document.body.classList.add('sp-printing');
    var cleaned = false;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('sp-printing');
      global.removeEventListener('afterprint', cleanup);
    }
    global.addEventListener('afterprint', cleanup);

    setTimeout(function () {
      try { global.print(); } catch (e) { /* ignore */ }
      // Safety cleanup for browsers that do not fire afterprint.
      setTimeout(cleanup, 800);
    }, 40);
  }

  /* ---------------- tabs + global events ---------------- */
  function setTab(name) {
    state.ui.tab = name;
    $$('#tabs button').forEach(function (b) {
      var on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $$('.tab-panel').forEach(function (p) { p.hidden = p.dataset.panel !== name; });
    if (name === 'runs') renderRuns();
    if (name === 'yearend') renderYearEnd();
    if (name === 'settings') renderSettings();
    if (name === 'pay') updatePreview();
    window.scrollTo(0, 0);
  }

  function updatePreview() {
    try { renderResult(); } catch (e) { /* keep the page usable */ }
  }

  function renderAll() {
    updatePreview();
    if (state.ui.tab === 'runs') renderRuns();
    if (state.ui.tab === 'yearend') renderYearEnd();
    if (state.ui.tab === 'settings') renderSettings();
  }

  function bind() {
    $('#f-date').value = todayISO();

    var form = $('#payForm');
    form.addEventListener('input', function () { showError(''); updatePreview(); });
    form.addEventListener('change', function () { showError(''); updatePreview(); });

    $('#btn-save').addEventListener('click', saveRun);
    $('#btn-print-stub').addEventListener('click', function () {
      var input = readForm();
      if (!(input.payPerPeriod > 0)) { showError('Enter pay per period first.'); return; }
      var c = C.calculatePaycheck(input, ytdFor(input), state.settings);
      var preview = {
        id: '__preview__', taxYear: input.taxYear, payDate: input.payDate, frequency: input.frequency, calc: c
      };
      printHtml(stubDocHtml(preview, C.summarizeRuns(sortedRuns(input.taxYear))));
    });
    $('#btn-pdf-stub').addEventListener('click', function () {
      var input = readForm();
      if (!(input.payPerPeriod > 0)) { showError('Enter pay per period first.'); return; }
      var c = C.calculatePaycheck(input, ytdFor(input), state.settings);
      var preview = {
        id: '__preview__', taxYear: input.taxYear, payDate: input.payDate, frequency: input.frequency, calc: c
      };
      var draft = C.summarizeRuns(sortedRuns(input.taxYear));
      downloadPdf('pay-stub-draft-' + input.payDate + '.pdf', P.buildPayStubPdf(preview, draft, fmtDate(todayISO())));
    });

    $('#tabs').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-tab]');
      if (b) setTab(b.dataset.tab);
    });

    onDocClick = function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn || !root.contains(btn)) return;
      var action = btn.dataset.action;
      if (action === 'stub') {
        var run = state.runs.filter(function (r) { return r.id === btn.dataset.id; })[0];
        if (run) openStubModal(run);
      } else if (action === 'delete-run') {
        deleteRun(btn.dataset.id);
      } else if (action === 'w2-print' || action === 'w2-pdf') {
        var year = selectedYear();
        var runs = sortedRuns(year);
        var summary = C.summarizeRuns(runs);
        if (action === 'w2-print') printHtml(w2DocHtml(year, summary, runs.length));
        else downloadPdf('w2-worksheet-' + year + '.pdf', P.buildW2Pdf(year, summary, runs.length, fmtDate(todayISO())));
      } else if (action === 'save-settings') {
        saveSettingsFromForm();
      } else if (action === 'reset-settings') {
        resetSettings();
      } else if (action === 'clear-runs') {
        clearRuns();
      }
    };
    document.addEventListener('click', onDocClick);

    $('#modalClose').addEventListener('click', closeModal);
    $('#modal').addEventListener('click', function (e) { if (e.target === $('#modal')) closeModal(); });
    onDocKeydown = function (e) { if (e.key === 'Escape' && state.ui.modal) closeModal(); };
    document.addEventListener('keydown', onDocKeydown);
    $('#modalPrint').addEventListener('click', function () { if (state.ui.modal) printHtml(state.ui.modal.printHtml); });
    $('#modalPdf').addEventListener('click', function () { if (state.ui.modal && state.ui.modal.pdf) state.ui.modal.pdf(); });
  }

  /* ---------------- start ---------------- */
  load();
  bind();
  updatePreview();
  if (state.ui.tab !== 'pay') setTab(state.ui.tab);

  /* ---------------- Controller ---------------- */
  return {
    version: VERSION,
    root: root,
    setTab: setTab,
    getRuns: function () { return JSON.parse(JSON.stringify(state.runs)); },
    getSettings: function () { return JSON.parse(JSON.stringify(state.settings)); },
    getTotals: function (year) {
      var y = Number(year) || selectedYear();
      return JSON.parse(JSON.stringify(C.summarizeRuns(sortedRuns(y))));
    },
    destroy: function () {
      closeModal();
      clearTimeout(toastTimer);
      if (onDocClick) document.removeEventListener('click', onDocClick);
      if (onDocKeydown) document.removeEventListener('keydown', onDocKeydown);
      document.body.classList.remove('sp-printing');
      if (printAreaEl && printAreaEl.parentNode) printAreaEl.parentNode.removeChild(printAreaEl);
      if (root.parentNode) root.parentNode.removeChild(root);
    }
  };
  }

  /* ---------------- Public API ---------------- */
  var api = {
    version: VERSION,
    mount: function (container, options) {
      var el = typeof container === 'string' ? document.querySelector(container) : container;
      return createApp(el, options);
    }
  };

  global.SoloPaycheck = api;
  if (global.JoegettaMobetta && typeof global.JoegettaMobetta === 'object') {
    global.JoegettaMobetta.mountPayroll = api.mount;
  } else {
    global.JoegettaMobetta = { mountPayroll: api.mount };
  }
})(window);
