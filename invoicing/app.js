/*!
 * Joegetta Mobetta LLC — Invoice & Estimate Maker
 *
 * Free, offline, no-account tools. No dependencies, no network calls.
 * Data is saved in localStorage on the device.
 *
 * MOUNT HOOK (for embedding inside another site's admin area behind a login):
 *
 *   <link rel="stylesheet" href="/path/to/styles.css">
 *   <script src="/path/to/app.js"></script>
 *   <div id="tools"></div>
 *   <script>
 *     var tools = JoegettaMobetta.mount(document.getElementById('tools'), {
 *       tool: 'both',              // 'invoice' | 'estimate' | 'both'
 *       storagePrefix: 'jm_',      // change if the admin site has its own data rules
 *       initialTool: 'invoice',    // used when tool === 'both'
 *       initialView: 'edit'        // 'edit' | 'saved'
 *     });
 *   </script>
 *
 * The mount fills the container, keeps all styles scoped under .jm-app,
 * and returns a small controller:
 *   tools.setTool('estimate'), tools.open(id), tools.newBlank('invoice'),
 *   tools.getDocuments(type?), tools.getBusiness(), tools.setBusiness(patch),
 *   tools.printCurrent(), tools.destroy()
 *
 * Printing uses #jm-print-root on <body> and the class body.jm-printing,
 * so a host admin page does not need to do anything extra for Print / PDF.
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';

  var SERVICES = [
    'Lawn Care',
    'Leaf Removal',
    'Overgrowth Removal',
    'Gutter Cleans',
    'Gutter Cleaning',
    'Gutter Guard Installation',
    'Pressure Washing',
    'House Washing',
    'Roof Washing',
    'Window Cleaning',
    'Moving',
    'Junking',
    'Hedge and Shrub Trimming'
  ];

  var DEFAULT_BUSINESS = {
    name: 'Joegetta Mobetta LLC',
    owner: 'Joseph Goree',
    phone: '(816) 955-1803',
    email: 'joseph@joemobetta.com',
    website: 'joemobetta.com',
    serviceArea: 'Gladstone, North Kansas City, Northland, Greater Kansas City',
    paymentInstructions: 'Make checks payable to Joegetta Mobetta LLC. Call or text (816) 955-1803 to arrange payment.'
  };

  var STATUS = {
    invoice: [
      { value: 'draft', label: 'Draft' },
      { value: 'sent', label: 'Sent' },
      { value: 'paid', label: 'Paid' }
    ],
    estimate: [
      { value: 'draft', label: 'Draft' },
      { value: 'sent', label: 'Sent' },
      { value: 'accepted', label: 'Accepted' },
      { value: 'declined', label: 'Declined' }
    ]
  };

  var BIZ_FIELDS = ['name', 'owner', 'phone', 'email', 'website', 'serviceArea', 'paymentInstructions'];

  /* ---------------- Small helpers ---------------- */

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) v = 0;
    return usd.format(v);
  }

  function toNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? n : 0;
  }

  function round2(n) {
    return Math.round((n + (n >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100) / 100;
  }

  function isoDate(d) {
    var y = d.getFullYear();
    var m = ('0' + (d.getMonth() + 1)).slice(-2);
    var day = ('0' + d.getDate()).slice(-2);
    return y + '-' + m + '-' + day;
  }

  function addDays(iso, days) {
    var p = String(iso).split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    if (isNaN(d.getTime())) d = new Date();
    d.setDate(d.getDate() + days);
    return isoDate(d);
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    var p = String(iso).split('-');
    if (p.length !== 3) return String(iso);
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function fmtPct(n) {
    return String(Math.round(toNum(n) * 1000) / 1000);
  }

  function uid() {
    return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function lsGet(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function lsSet(key, val) {
    try {
      global.localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (e) {
      return false;
    }
  }

  function statusLabel(type, status) {
    var list = STATUS[type] || STATUS.invoice;
    for (var i = 0; i < list.length; i++) {
      if (list[i].value === status) return list[i].label;
    }
    return 'Draft';
  }

  function statusOptions(type, current) {
    var list = STATUS[type] || STATUS.invoice;
    return list.map(function (s) {
      return '<option value="' + s.value + '"' + (current === s.value ? ' selected' : '') + '>' + s.label + '</option>';
    }).join('');
  }

  /* ---------------- Document shape and math ---------------- */

  function blankLine() {
    return { service: '', description: '', qty: '1', unitPrice: '' };
  }

  function lineTotal(l) {
    return round2(toNum(l.qty) * toNum(l.unitPrice));
  }

  function compute(doc) {
    var subtotal = 0;
    var lines = doc.lines || [];
    for (var i = 0; i < lines.length; i++) {
      subtotal = round2(subtotal + lineTotal(lines[i]));
    }
    var out = { subtotal: subtotal };
    if (doc.type === 'estimate') {
      var dep = round2(toNum(doc.deposit));
      out.total = subtotal;
      out.deposit = dep;
      out.remaining = round2(subtotal - dep);
    } else {
      var rate = toNum(doc.taxRate);
      var tax = round2(subtotal * rate / 100);
      var total = round2(subtotal + tax);
      var paid = round2(toNum(doc.amountPaid));
      out.rate = rate;
      out.tax = tax;
      out.total = total;
      out.amountPaid = paid;
      out.balanceDue = round2(total - paid);
    }
    return out;
  }

  function normalizeDoc(d) {
    if (!d || typeof d !== 'object') return d;
    d.customer = d.customer || {};
    ['name', 'phone', 'email', 'address'].forEach(function (k) {
      d.customer[k] = d.customer[k] == null ? '' : String(d.customer[k]);
    });
    if (!Array.isArray(d.lines)) d.lines = [];
    d.lines = d.lines.map(function (l) {
      l = l || {};
      return {
        service: l.service == null ? '' : String(l.service),
        description: l.description == null ? '' : String(l.description),
        qty: l.qty == null ? '1' : String(l.qty),
        unitPrice: l.unitPrice == null ? '' : String(l.unitPrice)
      };
    });
    if (!d.lines.length) d.lines = [blankLine()];
    ['number', 'date', 'dueDate', 'validUntil', 'notes', 'taxRate', 'amountPaid', 'deposit', 'paymentInstructions', 'status', 'id'].forEach(function (k) {
      if (d[k] == null) d[k] = '';
    });
    if (!d.id) d.id = uid();
    if (!d.status) d.status = 'draft';
    if (!STATUS[d.type]) d.type = 'invoice';
    return d;
  }

  /* ---------------- Print sheet ---------------- */

  var printRoot = null;

  function ensurePrintRoot() {
    if (!printRoot || !document.body.contains(printRoot)) {
      printRoot = document.getElementById('jm-print-root');
      if (!printRoot) {
        printRoot = document.createElement('div');
        printRoot.id = 'jm-print-root';
        document.body.appendChild(printRoot);
      }
    }
    return printRoot;
  }

  function bizContactLine(biz) {
    var parts = [];
    if (biz.phone) parts.push(esc(biz.phone));
    if (biz.email) parts.push(esc(biz.email));
    if (biz.website) parts.push(esc(biz.website));
    return parts.join(' &nbsp;·&nbsp; ');
  }

  function buildPrintSheet(doc, biz) {
    var c = doc.customer || {};
    var t = compute(doc);
    var isInv = doc.type !== 'estimate';
    var title = isInv ? 'INVOICE' : 'ESTIMATE';
    var noun = isInv ? 'Invoice' : 'Estimate';
    var h = [];

    // Header
    h.push('<div class="jm-sheet">');
    h.push('<header class="jm-sheet-head"><div class="jm-s-business">');
    h.push('<div class="jm-s-bizname">' + esc(biz.name || DEFAULT_BUSINESS.name) + '</div>');
    if (biz.owner) h.push('<div class="jm-s-bizline">Owner: ' + esc(biz.owner) + '</div>');
    var contact = bizContactLine(biz);
    if (contact) h.push('<div class="jm-s-bizline">' + contact + '</div>');
    if (biz.serviceArea) h.push('<div class="jm-s-bizline">Service area: ' + esc(biz.serviceArea) + '</div>');
    h.push('</div><div class="jm-s-doctitle">');
    h.push('<div class="jm-s-title">' + title + '</div>');
    h.push('<div class="jm-s-sub">' + esc(doc.number || '—') + '</div>');
    h.push('</div></header>');
    h.push('<div class="jm-s-bar"></div>');

    // Bill to + dates
    h.push('<section class="jm-s-meta"><div class="jm-s-billto">');
    h.push('<div class="jm-s-label">' + (isInv ? 'Bill To' : 'Prepared For') + '</div>');
    h.push('<div class="jm-s-cname">' + esc(c.name || 'Customer') + '</div>');
    if (c.address) h.push('<div class="jm-s-custline">' + esc(c.address).replace(/\n/g, '<br>') + '</div>');
    if (c.phone) h.push('<div class="jm-s-custline">' + esc(c.phone) + '</div>');
    if (c.email) h.push('<div class="jm-s-custline">' + esc(c.email) + '</div>');
    h.push('</div><div class="jm-s-dates">');
    h.push('<div><span>' + noun + ' #</span><strong>' + esc(doc.number || '—') + '</strong></div>');
    h.push('<div><span>Date</span><strong>' + fmtDate(doc.date) + '</strong></div>');
    if (isInv) {
      h.push('<div><span>Due date</span><strong>' + fmtDate(doc.dueDate) + '</strong></div>');
    } else {
      h.push('<div><span>Valid until</span><strong>' + fmtDate(doc.validUntil) + '</strong></div>');
    }
    h.push('<div><span>Status</span><strong>' + statusLabel(doc.type, doc.status) + '</strong></div>');
    h.push('</div></section>');

    // Line items
    var lines = (doc.lines || []).filter(function (l) {
      return l.service || l.description || toNum(l.unitPrice);
    });
    if (!lines.length) lines = [blankLine()];
    h.push('<table class="jm-s-table"><thead><tr>');
    h.push('<th>Description</th><th class="jm-s-num">Qty</th><th class="jm-s-num">Unit Price</th><th class="jm-s-num">Amount</th>');
    h.push('</tr></thead><tbody>');
    lines.forEach(function (l) {
      var desc = '';
      if (l.service) desc += '<div class="jm-s-svc">' + esc(l.service) + '</div>';
      if (l.description) desc += '<div class="jm-s-desc">' + esc(l.description).replace(/\n/g, '<br>') + '</div>';
      if (!desc) desc = '<div class="jm-s-desc">&nbsp;</div>';
      h.push('<tr><td>' + desc + '</td>');
      h.push('<td class="jm-s-num">' + esc(l.qty || '') + '</td>');
      h.push('<td class="jm-s-num">' + money(toNum(l.unitPrice)) + '</td>');
      h.push('<td class="jm-s-num jm-s-amt">' + money(lineTotal(l)) + '</td></tr>');
    });
    h.push('</tbody></table>');

    // Totals
    h.push('<div class="jm-s-totalswrap"><table class="jm-s-totals"><tbody>');
    h.push('<tr><td>Subtotal</td><td>' + money(t.subtotal) + '</td></tr>');
    if (isInv) {
      if (t.rate > 0) h.push('<tr><td>Tax (' + esc(fmtPct(t.rate)) + '%)</td><td>' + money(t.tax) + '</td></tr>');
      h.push('<tr class="jm-s-totalrow"><td>Total</td><td>' + money(t.total) + '</td></tr>');
      if (t.amountPaid > 0) h.push('<tr><td>Amount paid</td><td>-' + money(t.amountPaid) + '</td></tr>');
      h.push('<tr class="jm-s-duerow"><td>Balance due</td><td>' + money(t.balanceDue) + '</td></tr>');
    } else {
      h.push('<tr class="jm-s-totalrow"><td>Total</td><td>' + money(t.total) + '</td></tr>');
      if (t.deposit > 0) {
        h.push('<tr class="jm-s-duerow"><td>Deposit due on acceptance</td><td>' + money(t.deposit) + '</td></tr>');
        h.push('<tr><td>Balance after deposit</td><td>' + money(t.remaining) + '</td></tr>');
      }
    }
    h.push('</tbody></table></div>');

    // Notes and payment
    if (doc.notes && String(doc.notes).trim()) {
      h.push('<div class="jm-s-block"><h3>Notes</h3><p>' + esc(doc.notes) + '</p></div>');
    }
    if (isInv && doc.paymentInstructions && String(doc.paymentInstructions).trim()) {
      h.push('<div class="jm-s-block"><h3>Payment Instructions</h3><p>' + esc(doc.paymentInstructions) + '</p></div>');
    }
    if (!isInv) {
      h.push('<div class="jm-s-sign">');
      h.push('<div class="jm-s-signline">Accepted by (signature)</div>');
      h.push('<div class="jm-s-signline jm-s-signshort">Date</div>');
      h.push('</div>');
    }

    // Footer
    h.push('<div class="jm-s-foot"><strong>' + esc(biz.name || DEFAULT_BUSINESS.name) + '</strong> · ' +
      (biz.phone ? esc(biz.phone) + ' · ' : '') +
      (biz.website ? esc(biz.website) + ' · ' : '') +
      'Thank you for your business!</div>');
    h.push('</div>');
    return h.join('');
  }

  function printDocument(doc, biz) {
    var pr = ensurePrintRoot();
    pr.innerHTML = buildPrintSheet(doc, biz);
    document.body.classList.add('jm-printing');

    var cleaned = false;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('jm-printing');
      global.removeEventListener('afterprint', cleanup);
    }
    global.addEventListener('afterprint', cleanup);

    setTimeout(function () {
      try {
        global.print();
      } catch (e) { /* ignore */ }
      // Safety cleanup for browsers that do not fire afterprint.
      setTimeout(cleanup, 800);
    }, 40);
  }

  /* ================= App instance ================= */

  function createApp(container, options) {
    if (!container) throw new Error('JoegettaMobetta.mount: container element is required');
    var opts = options || {};
    var toolOpt = (opts.tool === 'invoice' || opts.tool === 'estimate') ? opts.tool : 'both';
    var prefix = opts.storagePrefix || 'jm_tools_';
    var K = {
      biz: prefix + 'business',
      docs: prefix + 'documents',
      counter: prefix + 'counters'
    };

    // ----- State -----
    var business = {};
    BIZ_FIELDS.forEach(function (k) {
      business[k] = typeof opts.business?.[k] === 'string' ? opts.business[k] : DEFAULT_BUSINESS[k];
    });
    var storedBiz = lsGet(K.biz, null);
    if (storedBiz && typeof storedBiz === 'object') {
      BIZ_FIELDS.forEach(function (k) {
        if (typeof storedBiz[k] === 'string') business[k] = storedBiz[k];
      });
    }

    var documents = lsGet(K.docs, []);
    if (!Array.isArray(documents)) documents = [];
    documents = documents.map(normalizeDoc).filter(function (d) { return d && d.id; });

    var counters = lsGet(K.counter, null);
    if (!counters || typeof counters !== 'object') counters = { invoice: 1001, estimate: 1001 };
    if (typeof counters.invoice !== 'number') counters.invoice = 1001;
    if (typeof counters.estimate !== 'number') counters.estimate = 1001;

    var state = {
      tool: toolOpt === 'both' ? (opts.initialTool === 'estimate' ? 'estimate' : 'invoice') : toolOpt,
      view: opts.initialView === 'saved' ? 'saved' : 'edit',
      showBiz: false,
      bizBuilt: false,
      search: '',
      drafts: {},
      dirty: {},
      saveTimers: {},
      bizTimer: null,
      saveError: ''
    };

    // ----- Shell -----
    var root = document.createElement('div');
    root.className = 'jm-app';
    container.innerHTML = '';
    container.appendChild(root);

    root.innerHTML = [
      '<header class="jm-top">',
        '<div class="jm-brand">',
          '<div class="jm-logo" aria-hidden="true">JM</div>',
          '<div class="jm-brand-text"><div class="jm-brand-name" data-role="brandname"></div><div class="jm-brand-sub" data-role="brandsub"></div></div>',
        '</div>',
        '<button type="button" class="jm-btn jm-btn-ghost jm-btn-sm" data-act="toggle-biz" aria-expanded="false">Business info</button>',
      '</header>',
      '<section class="jm-biz jm-card" data-role="bizpanel" hidden></section>',
      '<div class="jm-toolbar">',
        toolOpt === 'both'
          ? '<div class="jm-seg" role="tablist" aria-label="Choose tool">' +
              '<button type="button" role="tab" data-act="tool" data-tool="invoice">Invoices</button>' +
              '<button type="button" role="tab" data-act="tool" data-tool="estimate">Estimates</button>' +
            '</div>'
          : '',
      '</div>',
      '<nav class="jm-tabs" aria-label="Views">',
        '<button type="button" data-act="view" data-view="edit">Create</button>',
        '<button type="button" data-act="view" data-view="saved">Saved <span class="jm-count" data-role="count"></span></button>',
      '</nav>',
      '<main class="jm-main" data-role="main"></main>',
      '<footer class="jm-foot">Saved on this device. Works offline. No account needed.</footer>'
    ].join('');

    var mainEl = root.querySelector('[data-role="main"]');
    var bizPanel = root.querySelector('[data-role="bizpanel"]');

    /* ---------------- Data functions ---------------- */

    function nextNumber(type) {
      var base = type === 'estimate' ? 'EST-' : 'INV-';
      var n = counters[type] || 1001;
      counters[type] = n + 1;
      lsSet(K.counter, counters);
      return base + n;
    }

    function createDoc(type) {
      var today = isoDate(new Date());
      return {
        id: uid(),
        type: type,
        number: nextNumber(type),
        status: 'draft',
        date: today,
        dueDate: type === 'invoice' ? addDays(today, 14) : '',
        validUntil: type === 'estimate' ? addDays(today, 30) : '',
        customer: { name: '', phone: '', email: '', address: '' },
        lines: [blankLine()],
        notes: '',
        taxRate: '',
        amountPaid: '',
        deposit: '',
        paymentInstructions: type === 'invoice' ? (business.paymentInstructions || '') : '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        saved: false
      };
    }

    function currentDraft() {
      var type = state.tool;
      if (!state.drafts[type]) state.drafts[type] = createDoc(type);
      return state.drafts[type];
    }

    function findDoc(id) {
      for (var i = 0; i < documents.length; i++) {
        if (documents[i].id === id) return documents[i];
      }
      return null;
    }

    function docsOf(type) {
      return documents.filter(function (d) { return d && d.type === type; }).sort(function (a, b) {
        var da = a.date || '', db = b.date || '';
        if (da !== db) return da < db ? 1 : -1;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
    }

    function persist(doc) {
      doc.updatedAt = Date.now();
      var idx = -1;
      for (var i = 0; i < documents.length; i++) {
        if (documents[i].id === doc.id) { idx = i; break; }
      }
      if (idx >= 0) documents[idx] = doc; else documents.push(doc);
      var ok = lsSet(K.docs, documents);
      doc.saved = true;
      return ok;
    }

    function flushSavedDrafts() {
      Object.keys(state.drafts).forEach(function (type) {
        var doc = state.drafts[type];
        if (doc && doc.saved && state.dirty[type]) {
          clearTimeout(state.saveTimers[type]);
          persist(doc);
          state.dirty[type] = false;
        }
      });
    }

    function scheduleAutoSave(type) {
      clearTimeout(state.saveTimers[type]);
      state.saveTimers[type] = setTimeout(function () {
        var doc = state.drafts[type];
        if (doc && doc.saved && state.dirty[type]) {
          persist(doc);
          state.dirty[type] = false;
          if (state.tool === type) updateSaveState();
        }
      }, 450);
    }

    function scheduleBizSave() {
      clearTimeout(state.bizTimer);
      state.bizTimer = setTimeout(function () {
        lsSet(K.biz, business);
      }, 300);
    }

    /* ---------------- Editor view ---------------- */

    function bizField(label, key, type) {
      return '<label class="jm-field"><span>' + esc(label) + '</span>' +
        '<input type="' + (type || 'text') + '" data-biz="' + key + '" value="' + esc(business[key]) + '" autocomplete="off"></label>';
    }

    function bizPanelHTML() {
      return '<h2>Business info</h2>' +
        '<p class="jm-hint">These details show on every invoice and estimate. Changes save automatically on this device.</p>' +
        bizField('Business name', 'name') +
        bizField('Owner', 'owner') +
        '<div class="jm-grid2">' +
          bizField('Phone', 'phone', 'tel') +
          bizField('Email', 'email', 'email') +
        '</div>' +
        bizField('Website', 'website') +
        bizField('Service area', 'serviceArea') +
        '<label class="jm-field"><span>Default payment instructions (used on new invoices)</span>' +
        '<textarea rows="3" data-biz="paymentInstructions">' + esc(business.paymentInstructions) + '</textarea></label>';
    }

    function lineHTML(l, i) {
      var opts = '<option value="">Custom / type your own</option>' + SERVICES.map(function (s) {
        return '<option value="' + esc(s) + '"' + (l.service === s ? ' selected' : '') + '>' + esc(s) + '</option>';
      }).join('');
      return '<div class="jm-line" data-i="' + i + '">' +
        '<div class="jm-line-head"><span class="jm-line-num">Item ' + (i + 1) + '</span>' +
        '<button type="button" class="jm-iconbtn" data-act="del-line" data-i="' + i + '" aria-label="Remove item ' + (i + 1) + '">Remove</button></div>' +
        '<label class="jm-field"><span>Service</span><select data-line="' + i + '" data-f="service">' + opts + '</select></label>' +
        '<label class="jm-field"><span>Description</span><input type="text" data-line="' + i + '" data-f="description" value="' + esc(l.description) + '" placeholder="' + (l.service ? 'Short details (optional)' : 'Describe the work') + '" autocomplete="off"></label>' +
        '<div class="jm-line-grid">' +
          '<label class="jm-field"><span>Qty</span><input type="number" inputmode="decimal" min="0" step="any" data-line="' + i + '" data-f="qty" value="' + esc(l.qty) + '"></label>' +
          '<label class="jm-field"><span>Unit price</span><input type="number" inputmode="decimal" min="0" step="0.01" data-line="' + i + '" data-f="unitPrice" value="' + esc(l.unitPrice) + '" placeholder="0.00"></label>' +
          '<div class="jm-lt"><span>Line total</span><strong data-lt="' + i + '">' + money(lineTotal(l)) + '</strong></div>' +
        '</div>' +
      '</div>';
    }

    function totalsHTML(doc) {
      var isInv = doc.type !== 'estimate';
      if (isInv) {
        return '<section class="jm-card jm-totals" data-role="totals">' +
          '<h2>Totals</h2>' +
          '<div class="jm-trow"><span>Subtotal</span><span data-t="subtotal">' + money(0) + '</span></div>' +
          '<div class="jm-trow jm-inputrow"><label for="jm-tax">Tax rate</label>' +
            '<span class="jm-pctwrap"><input id="jm-tax" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Optional" data-f="taxRate" value="' + esc(doc.taxRate) + '"> %</span></div>' +
          '<div class="jm-trow" data-t="taxrow" hidden><span>Tax (<span data-t="taxlabel"></span>%)</span><span data-t="tax">' + money(0) + '</span></div>' +
          '<div class="jm-trow jm-total"><span>Total</span><span data-t="total">' + money(0) + '</span></div>' +
          '<div class="jm-trow jm-inputrow"><label for="jm-paid">Amount paid</label>' +
            '<span class="jm-moneywrap">$ <input id="jm-paid" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" data-f="amountPaid" value="' + esc(doc.amountPaid) + '"></span></div>' +
          '<div class="jm-trow jm-due"><span>Balance due</span><span data-t="balanceDue">' + money(0) + '</span></div>' +
        '</section>';
      }
      return '<section class="jm-card jm-totals" data-role="totals">' +
        '<h2>Totals</h2>' +
        '<div class="jm-trow"><span>Subtotal</span><span data-t="subtotal">' + money(0) + '</span></div>' +
        '<div class="jm-trow jm-total"><span>Total</span><span data-t="total">' + money(0) + '</span></div>' +
        '<div class="jm-trow jm-inputrow"><label for="jm-deposit">Deposit / due on acceptance</label>' +
          '<span class="jm-moneywrap">$ <input id="jm-deposit" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Optional" data-f="deposit" value="' + esc(doc.deposit) + '"></span></div>' +
        '<div class="jm-trow" data-t="remainingrow" hidden><span>Balance after deposit</span><span data-t="remaining">' + money(0) + '</span></div>' +
      '</section>';
    }

    function editorHTML() {
      var doc = currentDraft();
      var isInv = doc.type !== 'estimate';
      var noun = isInv ? 'invoice' : 'estimate';
      var c = doc.customer;

      var h = [];
      h.push('<div class="jm-editor">');
      h.push('<div class="jm-editor-head"><span class="jm-docnum" data-role="docnum">' + esc(doc.number || '—') + '</span>' +
        '<span class="jm-status jm-st-' + esc(doc.status) + '" data-role="statusbadge">' + statusLabel(doc.type, doc.status) + '</span></div>');

      // Customer
      h.push('<section class="jm-card"><h2>Customer</h2>');
      h.push('<label class="jm-field"><span>Name <em>*</em></span><input type="text" data-f="customer.name" value="' + esc(c.name) + '" placeholder="Customer name" autocomplete="off"></label>');
      h.push('<div class="jm-row2">');
      h.push('<label class="jm-field"><span>Phone</span><input type="tel" data-f="customer.phone" value="' + esc(c.phone) + '" placeholder="Phone" autocomplete="off"></label>');
      h.push('<label class="jm-field"><span>Email</span><input type="email" data-f="customer.email" value="' + esc(c.email) + '" placeholder="Email" autocomplete="off"></label>');
      h.push('</div>');
      h.push('<label class="jm-field"><span>Job address</span><textarea rows="2" data-f="customer.address" placeholder="Street, city, state, ZIP">' + esc(c.address) + '</textarea></label>');
      h.push('<p class="jm-err" data-role="err" hidden></p>');
      h.push('</section>');

      // Line items
      h.push('<section class="jm-card"><h2>Line items</h2>');
      h.push('<div data-role="lines">' + doc.lines.map(lineHTML).join('') + '</div>');
      h.push('<button type="button" class="jm-btn jm-btn-soft jm-addline" data-act="add-line">+ Add line item</button>');
      h.push('</section>');

      // Details
      h.push('<section class="jm-card"><h2>Details</h2><div class="jm-grid2">');
      h.push('<label class="jm-field"><span>' + (isInv ? 'Invoice' : 'Estimate') + ' number</span><input type="text" data-f="number" value="' + esc(doc.number) + '" autocomplete="off"></label>');
      h.push('<label class="jm-field"><span>Status</span><select data-f="status">' + statusOptions(doc.type, doc.status) + '</select></label>');
      h.push('<label class="jm-field"><span>Date</span><input type="date" data-f="date" value="' + esc(doc.date) + '"></label>');
      if (isInv) {
        h.push('<label class="jm-field"><span>Due date</span><input type="date" data-f="dueDate" value="' + esc(doc.dueDate) + '"></label>');
      } else {
        h.push('<label class="jm-field"><span>Valid until</span><input type="date" data-f="validUntil" value="' + esc(doc.validUntil) + '"></label>');
      }
      h.push('</div></section>');

      // Totals
      h.push(totalsHTML(doc));

      // Notes and payment
      h.push('<section class="jm-card"><h2>Notes' + (isInv ? ' &amp; payment' : '') + '</h2>');
      h.push('<label class="jm-field"><span>Notes</span><textarea rows="3" data-f="notes" placeholder="' + (isInv ? 'Anything the customer should know' : 'What the estimate covers, terms, timelines') + '">' + esc(doc.notes) + '</textarea></label>');
      if (isInv) {
        h.push('<label class="jm-field"><span>Payment instructions</span><textarea rows="3" data-f="paymentInstructions" placeholder="How the customer should pay">' + esc(doc.paymentInstructions) + '</textarea></label>');
      }
      h.push('</section>');

      // Bottom actions
      h.push('<div class="jm-footrow">');
      h.push('<button type="button" class="jm-btn jm-btn-ghost" data-act="new">Start a new blank ' + noun + '</button>');
      if (doc.saved) h.push('<button type="button" class="jm-btn jm-btn-danger-ghost" data-act="delete" data-id="' + esc(doc.id) + '">Delete this ' + noun + '</button>');
      h.push('</div>');

      h.push('<div class="jm-actionbar"><div class="jm-actionbar-inner">');
      h.push('<div class="jm-savestate" data-role="savestate"></div>');
      h.push('<div class="jm-actionbtns">');
      h.push('<button type="button" class="jm-btn jm-btn-soft" data-act="save">Save</button>');
      h.push('<button type="button" class="jm-btn jm-btn-primary jm-btn-print" data-act="print">Print / Save as PDF</button>');
      h.push('</div></div></div>');

      h.push('</div>');
      return h.join('');
    }

    function updateLineTotal(i, line) {
      var el = root.querySelector('[data-lt="' + i + '"]');
      if (el) el.textContent = money(lineTotal(line));
    }

    function updateTotalsUI() {
      var doc = state.drafts[state.tool];
      if (!doc) return;
      var wrap = root.querySelector('[data-role="totals"]');
      if (!wrap) return;
      var t = compute(doc);
      function set(sel, val) {
        var el = wrap.querySelector(sel);
        if (el) el.textContent = val;
      }
      set('[data-t="subtotal"]', money(t.subtotal));
      set('[data-t="total"]', money(t.total));
      if (doc.type !== 'estimate') {
        set('[data-t="taxlabel"]', fmtPct(t.rate));
        set('[data-t="tax"]', money(t.tax));
        var taxRow = wrap.querySelector('[data-t="taxrow"]');
        if (taxRow) taxRow.hidden = !(t.rate > 0);
        set('[data-t="balanceDue"]', money(t.balanceDue));
        var bal = wrap.querySelector('[data-t="balanceDue"]');
        if (bal) bal.classList.toggle('jm-zero', Math.abs(t.balanceDue) < 0.005);
      } else {
        set('[data-t="remaining"]', money(t.remaining));
        var remRow = wrap.querySelector('[data-t="remainingrow"]');
        if (remRow) remRow.hidden = !(t.deposit > 0);
      }
    }

    function updateStatusUI() {
      var doc = state.drafts[state.tool];
      var badge = root.querySelector('[data-role="statusbadge"]');
      if (badge && doc) {
        badge.textContent = statusLabel(doc.type, doc.status);
        badge.className = 'jm-status jm-st-' + doc.status;
      }
    }

    function updateSaveState() {
      var el = root.querySelector('[data-role="savestate"]');
      var doc = state.drafts[state.tool];
      if (!el || !doc) return;
      if (state.saveError) {
        el.textContent = state.saveError;
        el.className = 'jm-savestate jm-bad';
      } else if (!doc.saved) {
        el.textContent = 'Not saved yet';
        el.className = 'jm-savestate jm-warn';
      } else if (state.dirty[state.tool]) {
        el.textContent = 'Saving changes…';
        el.className = 'jm-savestate';
      } else {
        el.textContent = 'Saved on this device ✓';
        el.className = 'jm-savestate';
      }
    }

    function countEl() {
      return root.querySelector('[data-role="count"]');
    }

    function updateCounts() {
      var el = countEl();
      if (el) el.textContent = '(' + docsOf(state.tool).length + ')';
    }

    function showError(msg) {
      var err = root.querySelector('[data-role="err"]');
      var input = root.querySelector('[data-f="customer.name"]');
      if (err) {
        err.textContent = msg;
        err.hidden = false;
      }
      if (input) {
        input.classList.add('jm-invalid');
        try { input.focus(); } catch (e) { /* ignore */ }
      }
    }

    function clearError() {
      var err = root.querySelector('[data-role="err"]');
      var input = root.querySelector('[data-f="customer.name"]');
      if (err) { err.hidden = true; err.textContent = ''; }
      if (input) input.classList.remove('jm-invalid');
    }

    function refreshLines() {
      var doc = state.drafts[state.tool];
      var wrap = root.querySelector('[data-role="lines"]');
      if (!wrap || !doc) return;
      wrap.innerHTML = doc.lines.map(lineHTML).join('');
    }

    /* ---------------- Saved list view ---------------- */

    function matches(d, q) {
      var parts = [d.number, statusLabel(d.type, d.status), d.date, d.dueDate, d.validUntil, d.notes, d.taxRate, d.amountPaid, d.deposit];
      var c = d.customer || {};
      parts.push(c.name, c.phone, c.email, c.address);
      (d.lines || []).forEach(function (l) { parts.push(l.service, l.description); });
      for (var i = 0; i < parts.length; i++) {
        if (String(parts[i] == null ? '' : parts[i]).toLowerCase().indexOf(q) !== -1) return true;
      }
      return false;
    }

    function filteredDocs() {
      var all = docsOf(state.tool);
      var q = state.search.trim().toLowerCase();
      if (!q) return all;
      return all.filter(function (d) { return matches(d, q); });
    }

    function listSummaryHTML(shown) {
      var isInv = state.tool !== 'estimate';
      var noun = isInv ? 'invoice' : 'estimate';
      var total = 0, paid = 0, balance = 0, accepted = 0;
      shown.forEach(function (d) {
        var t = compute(d);
        total = round2(total + t.total);
        if (isInv) {
          paid = round2(paid + t.amountPaid);
          balance = round2(balance + Math.max(0, t.balanceDue));
        } else if (d.status === 'accepted') {
          accepted = round2(accepted + t.total);
        }
      });
      var mainLine = '<strong>' + shown.length + '</strong> ' + noun + (shown.length === 1 ? '' : 's') + ' · Total <strong>' + money(total) + '</strong>';
      var subLine = isInv
        ? 'Paid ' + money(paid) + ' · Balance due ' + money(balance)
        : 'Accepted ' + money(accepted);
      return '<div class="jm-sum-main">' + mainLine + '</div><div class="jm-sum-sub">' + subLine + '</div>';
    }

    function listBodyHTML(shown) {
      var isInv = state.tool !== 'estimate';
      if (!shown.length) {
        var hasAny = docsOf(state.tool).length > 0;
        return '<div class="jm-empty">' + (hasAny ? 'No matches for your search.' : 'No saved ' + (isInv ? 'invoices' : 'estimates') + ' yet. Create one, then press Save.') + '</div>';
      }
      return shown.map(function (d) {
        var t = compute(d);
        var c = d.customer || {};
        var meta = fmtDate(d.date);
        var moneyLine;
        if (isInv) {
          meta += ' · Due ' + fmtDate(d.dueDate);
          moneyLine = '<span>Total <strong>' + money(t.total) + '</strong></span>' +
            (t.balanceDue > 0.005 ? '<span>Balance due <strong>' + money(t.balanceDue) + '</strong></span>' : '<span>Paid in full</span>');
        } else {
          meta += ' · Good until ' + fmtDate(d.validUntil);
          moneyLine = '<span>Total <strong>' + money(t.total) + '</strong></span>' +
            (t.deposit > 0 ? '<span>Deposit <strong>' + money(t.deposit) + '</strong></span>' : '');
        }
        var addr = c.address ? String(c.address).split('\n')[0] : '';
        return '<article class="jm-item">' +
          '<div class="jm-item-top"><span class="jm-item-num">' + esc(d.number || '—') + '</span>' +
            '<span class="jm-status jm-st-' + esc(d.status) + '">' + statusLabel(d.type, d.status) + '</span></div>' +
          '<div class="jm-item-cust">' + esc(c.name || 'No customer name') + '</div>' +
          '<div class="jm-item-meta">' + esc(meta) + (addr ? ' · ' + esc(addr) : '') + '</div>' +
          '<div class="jm-item-money">' + moneyLine + '</div>' +
          '<div class="jm-item-actions">' +
            '<button type="button" class="jm-btn jm-btn-primary" data-act="open" data-id="' + esc(d.id) + '">Open</button>' +
            '<button type="button" class="jm-btn" data-act="print-saved" data-id="' + esc(d.id) + '">Print</button>' +
            '<button type="button" class="jm-btn" data-act="duplicate" data-id="' + esc(d.id) + '">Duplicate</button>' +
            '<button type="button" class="jm-btn jm-btn-danger-ghost" data-act="delete" data-id="' + esc(d.id) + '">Delete</button>' +
          '</div>' +
        '</article>';
      }).join('');
    }

    function listHTML() {
      var isInv = state.tool !== 'estimate';
      var noun = isInv ? 'invoice' : 'estimate';
      return '<div class="jm-list">' +
        '<div class="jm-search"><input type="search" data-role="search" value="' + esc(state.search) + '" placeholder="Search ' + noun + 's by number, name, address, service…" aria-label="Search saved ' + noun + 's" autocomplete="off"></div>' +
        '<div class="jm-summary" data-role="listsummary"></div>' +
        '<div data-role="listbody"></div>' +
      '</div>';
    }

    function renderListBody() {
      var shown = filteredDocs();
      var sum = root.querySelector('[data-role="listsummary"]');
      var body = root.querySelector('[data-role="listbody"]');
      if (sum) sum.innerHTML = listSummaryHTML(shown);
      if (body) body.innerHTML = listBodyHTML(shown);
    }

    /* ---------------- Render ---------------- */

    function render() {
      root.querySelector('[data-role="brandname"]').textContent = business.name || DEFAULT_BUSINESS.name;
      root.querySelector('[data-role="brandsub"]').textContent = toolOpt === 'both'
        ? 'Invoice & Estimate Maker'
        : (toolOpt === 'estimate' ? 'Estimate Maker' : 'Invoice Maker');

      Array.prototype.forEach.call(root.querySelectorAll('[data-act="tool"]'), function (b) {
        var on = b.getAttribute('data-tool') === state.tool;
        b.classList.toggle('jm-on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      Array.prototype.forEach.call(root.querySelectorAll('[data-act="view"]'), function (b) {
        b.classList.toggle('jm-on', b.getAttribute('data-view') === state.view);
      });

      bizPanel.hidden = !state.showBiz;
      var bizBtn = root.querySelector('[data-act="toggle-biz"]');
      if (bizBtn) bizBtn.setAttribute('aria-expanded', state.showBiz ? 'true' : 'false');

      updateCounts();

      if (state.view === 'saved') {
        mainEl.innerHTML = listHTML();
        renderListBody();
      } else {
        mainEl.innerHTML = editorHTML();
        updateTotalsUI();
        updateStatusUI();
        updateSaveState();
      }
    }

    /* ---------------- Actions ---------------- */

    function scrollToTop() {
      try {
        var rect = root.getBoundingClientRect();
        if (rect.top < 0) root.scrollIntoView({ block: 'start' });
      } catch (e) { /* ignore */ }
    }

    function setTool(t) {
      if (t !== 'invoice' && t !== 'estimate') return;
      if (toolOpt !== 'both' && t !== toolOpt) return;
      if (state.tool === t) return;
      state.tool = t;
      state.search = '';
      state.saveError = '';
      render();
      scrollToTop();
    }

    function setView(v) {
      state.view = v === 'saved' ? 'saved' : 'edit';
      render();
      scrollToTop();
    }

    function toggleBiz() {
      state.showBiz = !state.showBiz;
      if (state.showBiz && !state.bizBuilt) {
        bizPanel.innerHTML = bizPanelHTML();
        state.bizBuilt = true;
      }
      bizPanel.hidden = !state.showBiz;
      var bizBtn = root.querySelector('[data-act="toggle-biz"]');
      if (bizBtn) bizBtn.setAttribute('aria-expanded', state.showBiz ? 'true' : 'false');
    }

    function markDirty() {
      var type = state.tool;
      state.dirty[type] = true;
      updateSaveState();
      var doc = state.drafts[type];
      if (doc && doc.saved) scheduleAutoSave(type);
    }

    function addLine() {
      var doc = currentDraft();
      doc.lines.push(blankLine());
      refreshLines();
      updateTotalsUI();
      clearError();
      markDirty();
      var idx = doc.lines.length - 1;
      var wrap = root.querySelector('[data-role="lines"]');
      var last = wrap ? wrap.querySelector('.jm-line[data-i="' + idx + '"]') : null;
      if (last) {
        try {
          last.scrollIntoView({ block: 'nearest' });
          var sel = last.querySelector('select');
          if (sel) sel.focus();
        } catch (e) { /* ignore */ }
      }
    }

    function removeLine(i) {
      var doc = currentDraft();
      if (isNaN(i) || i < 0 || i >= doc.lines.length) return;
      doc.lines.splice(i, 1);
      if (!doc.lines.length) doc.lines.push(blankLine());
      refreshLines();
      updateTotalsUI();
      markDirty();
    }

    function saveCurrent() {
      var doc = state.drafts[state.tool];
      if (!doc) return false;
      if (!doc.customer.name || !String(doc.customer.name).trim()) {
        showError('Add a customer name first.');
        return false;
      }
      clearError();
      state.saveError = '';
      var ok = persist(doc);
      if (!ok) state.saveError = 'Could not save on this device. Storage may be full or blocked.';
      state.dirty[state.tool] = false;
      clearTimeout(state.saveTimers[state.tool]);
      updateSaveState();
      updateCounts();
      return ok;
    }

    // Save and refresh the editor shell (used when a new doc becomes saved).
    function saveAndRender() {
      var doc = state.drafts[state.tool];
      if (!doc) return false;
      var wasSaved = doc.saved;
      if (!saveCurrent()) return false;
      if (!wasSaved) {
        var isInv = doc.type !== 'estimate';
        var noun = isInv ? 'invoice' : 'estimate';
        // Re-render so the "Delete this" button appears; focus is not in a field after clicking Save.
        mainEl.innerHTML = editorHTML();
        updateTotalsUI();
        updateStatusUI();
        updateSaveState();
        void noun;
      }
      return true;
    }

    function printCurrent() {
      if (!saveAndRender()) return;
      printDocument(state.drafts[state.tool], business);
    }

    function newBlank(type) {
      var t = type === 'estimate' ? 'estimate' : (type === 'invoice' ? 'invoice' : state.tool);
      if (toolOpt !== 'both' && t !== toolOpt) t = state.tool;
      state.tool = t;
      // Flush pending saves for the outgoing draft first.
      flushSavedDrafts();
      state.drafts[t] = createDoc(t);
      state.dirty[t] = false;
      state.saveError = '';
      state.view = 'edit';
      render();
      scrollToTop();
    }

    function openDoc(id) {
      var d = findDoc(id);
      if (!d) return;
      flushSavedDrafts();
      var copy = normalizeDoc(JSON.parse(JSON.stringify(d)));
      copy.saved = true;
      state.tool = copy.type;
      state.drafts[copy.type] = copy;
      state.dirty[copy.type] = false;
      state.saveError = '';
      state.view = 'edit';
      render();
      scrollToTop();
    }

    function duplicateDoc(id) {
      var d = findDoc(id);
      if (!d) return;
      flushSavedDrafts();
      var copy = normalizeDoc(JSON.parse(JSON.stringify(d)));
      var today = isoDate(new Date());
      copy.id = uid();
      copy.number = nextNumber(copy.type);
      copy.date = today;
      if (copy.type === 'invoice') {
        copy.dueDate = addDays(today, 14);
        copy.amountPaid = '';
      } else {
        copy.validUntil = addDays(today, 30);
      }
      copy.status = 'draft';
      copy.createdAt = Date.now();
      copy.updatedAt = Date.now();
      copy.saved = false;
      state.tool = copy.type;
      state.drafts[copy.type] = copy;
      state.dirty[copy.type] = false;
      state.saveError = '';
      state.view = 'edit';
      render();
      scrollToTop();
    }

    function deleteDoc(id) {
      var d = findDoc(id);
      if (!d) return;
      var ok = global.confirm('Delete ' + (d.number || 'this document') + '? This cannot be undone.');
      if (!ok) return;
      documents = documents.filter(function (x) { return x.id !== id; });
      lsSet(K.docs, documents);
      Object.keys(state.drafts).forEach(function (t) {
        if (state.drafts[t] && state.drafts[t].id === id) {
          state.drafts[t] = null;
          state.dirty[t] = false;
          clearTimeout(state.saveTimers[t]);
        }
      });
      render();
    }

    function printSaved(id) {
      var d = findDoc(id);
      if (d) printDocument(d, business);
    }

    /* ---------------- Events ---------------- */

    function onInput(e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;

      // Business panel fields (available in any view).
      if (t.hasAttribute('data-biz')) {
        business[t.getAttribute('data-biz')] = t.value;
        scheduleBizSave();
        var bn = root.querySelector('[data-role="brandname"]');
        if (bn) bn.textContent = business.name || DEFAULT_BUSINESS.name;
        return;
      }

      // Saved list search.
      if (t.getAttribute('data-role') === 'search') {
        state.search = t.value;
        renderListBody();
        return;
      }

      if (state.view !== 'edit') return;
      var doc = state.drafts[state.tool];
      if (!doc) return;

      // Line item inputs.
      if (t.hasAttribute('data-line')) {
        var i = parseInt(t.getAttribute('data-line'), 10);
        var line = doc.lines[i];
        if (!line) return;
        var lf = t.getAttribute('data-f');
        line[lf] = t.value;
        if (lf === 'qty' || lf === 'unitPrice') {
          updateLineTotal(i, line);
          updateTotalsUI();
        }
        clearError();
        markDirty();
        return;
      }

      var f = t.getAttribute('data-f');
      if (!f) return;
      if (f.indexOf('customer.') === 0) {
        doc.customer[f.slice(9)] = t.value;
        if (f === 'customer.name') clearError();
      } else {
        doc[f] = t.value;
        if (f === 'taxRate' || f === 'amountPaid' || f === 'deposit') updateTotalsUI();
        if (f === 'number') {
          var dn = root.querySelector('[data-role="docnum"]');
          if (dn) dn.textContent = t.value || '—';
        }
      }
      markDirty();
    }

    function onChange(e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      if (t.hasAttribute('data-biz')) {
        // Handled by onInput as well; keep for selects if any are added later.
        return;
      }
      if (state.view !== 'edit') return;
      var doc = state.drafts[state.tool];
      if (!doc) return;

      if (t.hasAttribute('data-line') && t.getAttribute('data-f') === 'service') {
        var i = parseInt(t.getAttribute('data-line'), 10);
        var line = doc.lines[i];
        if (!line) return;
        line.service = t.value;
        refreshLines();
        updateTotalsUI();
        markDirty();
        return;
      }
      if (t.getAttribute('data-f') === 'status') {
        doc.status = t.value;
        updateStatusUI();
        markDirty();
      }
    }

    function onClick(e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!btn || !root.contains(btn)) return;
      var act = btn.getAttribute('data-act');
      switch (act) {
        case 'toggle-biz': toggleBiz(); break;
        case 'tool': setTool(btn.getAttribute('data-tool')); break;
        case 'view': setView(btn.getAttribute('data-view')); break;
        case 'add-line': addLine(); break;
        case 'del-line': removeLine(parseInt(btn.getAttribute('data-i'), 10)); break;
        case 'save': saveAndRender(); break;
        case 'print': printCurrent(); break;
        case 'new': newBlank(); break;
        case 'open': openDoc(btn.getAttribute('data-id')); break;
        case 'print-saved': printSaved(btn.getAttribute('data-id')); break;
        case 'duplicate': duplicateDoc(btn.getAttribute('data-id')); break;
        case 'delete': deleteDoc(btn.getAttribute('data-id')); break;
      }
    }

    function onVisibility() {
      if (document.visibilityState === 'hidden') flushSavedDrafts();
    }

    function beforeUnload() {
      flushSavedDrafts();
    }

    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    root.addEventListener('click', onClick);
    document.addEventListener('visibilitychange', onVisibility);
    global.addEventListener('beforeunload', beforeUnload);

    // First render.
    render();

    /* ---------------- Controller ---------------- */

    return {
      version: VERSION,
      root: root,
      setTool: setTool,
      setView: setView,
      open: openDoc,
      newBlank: newBlank,
      getDocuments: function (type) {
        var list = type ? documents.filter(function (d) { return d.type === type; }) : documents.slice();
        return JSON.parse(JSON.stringify(list));
      },
      getBusiness: function () { return JSON.parse(JSON.stringify(business)); },
      setBusiness: function (patch) {
        if (patch && typeof patch === 'object') {
          BIZ_FIELDS.forEach(function (k) {
            if (typeof patch[k] === 'string') business[k] = patch[k];
          });
          lsSet(K.biz, business);
          if (state.bizBuilt) bizPanel.innerHTML = bizPanelHTML();
          render();
        }
      },
      printCurrent: printCurrent,
      destroy: function () {
        flushSavedDrafts();
        clearTimeout(state.bizTimer);
        Object.keys(state.saveTimers).forEach(function (k) { clearTimeout(state.saveTimers[k]); });
        root.removeEventListener('input', onInput);
        root.removeEventListener('change', onChange);
        root.removeEventListener('click', onClick);
        document.removeEventListener('visibilitychange', onVisibility);
        global.removeEventListener('beforeunload', beforeUnload);
        if (root.parentNode) root.parentNode.removeChild(root);
      }
    };
  }

  /* ---------------- Public API ---------------- */

  global.JoegettaMobetta = {
    version: VERSION,
    services: SERVICES.slice(),
    defaultBusiness: JSON.parse(JSON.stringify(DEFAULT_BUSINESS)),
    mount: function (container, options) {
      var el = typeof container === 'string' ? document.querySelector(container) : container;
      return createApp(el, options);
    }
  };
})(window);
