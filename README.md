# mobetta-tools

Free browser tools for **Joegetta Mobetta LLC** (owner Joseph Goree, Gladstone, MO).
No accounts, no paid services, no build step. Each tool is plain HTML, CSS, and JavaScript.

Open `index.html` at the repo root to see the hub page that links to the tools.

## Folders

| Folder | What it is |
| --- | --- |
| `invoicing/` | Invoice and estimate maker. Customer info, line items, tax, amount paid, balance due, status (draft/sent/paid), estimates with deposit and status (draft/sent/accepted/declined), saved list with search and totals, Print / Save as PDF, works offline as an installable app (PWA). |
| `payroll/` | Solo Paycheck. Paycheck calculator for Joseph's W-2 salary from the S corp: federal and Missouri withholding, employer cost, saved pay runs with year-to-date totals, printable pay stubs and PDFs, year-end W-2 worksheet (boxes 1–6), editable 2026 figures, works offline as an installable app (PWA). |

## Run each one locally

Both tools are static files, so any static file server works.

**Invoice & estimate tool**

```bash
cd invoicing
python3 -m http.server 3000
# then open http://localhost:3000/
```

Or with Node: `npx serve invoicing`.

The service worker (offline support) needs `http://localhost` or HTTPS. Plain `https://` hosting works too.

**Payroll (Solo Paycheck)**

```bash
cd payroll
python3 -m http.server 3000
# then open http://localhost:3000/
```

Or with Node: run `npx serve payroll` from the repo root, or `node server.js` inside `payroll/` (uses port 3000, or the `PORT` value).

Tests for the calculation engine (no dependencies, Node 18+):

```bash
cd payroll
node --test tests/calc.test.mjs
```

## Mount the invoice/estimate tool inside another page (for example the admin area)

The tool is built to be embedded. All its styles are scoped under `.jm-app`, its data is saved in
`localStorage`, and printing uses `#jm-print-root` on `<body>`, so it works inside another site.

### 1. Copy the files into the admin site

Copy these two files from `invoicing/` into the admin site (for example under `/tools/invoicing/`):

- `styles.css`
- `app.js`

The icons are optional unless you want the standalone page to be installable.

### 2. Add the container and load the files

In the admin page (inside the area that is only shown after login):

```html
<link rel="stylesheet" href="/tools/invoicing/styles.css">

<div id="mobetta-tools"></div>

<script src="/tools/invoicing/app.js"></script>
<script>
  var tools = JoegettaMobetta.mount(document.getElementById('mobetta-tools'), {
    tool: 'both',              // 'invoice', 'estimate', or 'both'
    storagePrefix: 'jm_',      // change if the admin site needs its own data storage
    initialTool: 'invoice',    // 'invoice' or 'estimate' (used when tool is 'both')
    initialView: 'edit'        // 'edit' or 'saved'
  });
</script>
```

`mount(container, options)` fills the container and returns a small controller:

| Call | What it does |
| --- | --- |
| `tools.setTool('estimate')` | Switch between `'invoice'` and `'estimate'` (when `tool` is `'both'`). |
| `tools.setView('saved')` | Switch between `'edit'` and `'saved'`. |
| `tools.open(id)` | Open a saved invoice or estimate by id. |
| `tools.newBlank('invoice')` | Start a new blank invoice or estimate. |
| `tools.getDocuments('invoice')` | Get saved documents as plain objects (all types if no argument). |
| `tools.getBusiness()` / `tools.setBusiness({ phone: '...' })` | Read or change the business defaults shown on every document. |
| `tools.printCurrent()` | Print / save as PDF the document that is open. |
| `tools.destroy()` | Remove the tool from the page and flush pending saves. |

### 3. Options

| Option | Values | Default | Meaning |
| --- | --- | --- | --- |
| `tool` | `'invoice'`, `'estimate'`, `'both'` | `'both'` | Which tool(s) to show. Use `'invoice'` or `'estimate'` to show only one, with no switcher. |
| `storagePrefix` | any string | `'jm_tools_'` | Prefix for `localStorage` keys (`business`, `documents`, `counters`). Change it if the admin site shares the domain with the standalone tool and needs separate data. |
| `initialTool` | `'invoice'`, `'estimate'` | `'invoice'` | First tool shown when `tool` is `'both'`. |
| `initialView` | `'edit'`, `'saved'` | `'edit'` | First view shown. |
| `business` | object with `name`, `owner`, `phone`, `email`, `website`, `serviceArea`, `paymentInstructions` | built-in defaults | First-run business info. Saved business info on the device wins after the first edit. |

### 4. Notes

- **Login:** the tool has no login of its own. The admin site's login controls who can reach the page that calls `mount()`.
- **Data:** saved on the device in `localStorage` (not shared between devices). The same browser profile shares data between the standalone tool and the embedded tool unless you use a different `storagePrefix`.
- **Printing:** the print sheet is placed in `#jm-print-root` on `<body>` and a `body.jm-printing` class hides the rest of the page while printing. Do not remove these in the admin site's CSS.
- **Offline:** the service worker is registered only by the standalone page (`invoicing/index.html`), not by `mount()`.
- **Stand-alone page:** `invoicing/index.html` is the full app with the PWA manifest and service worker.

## Mount the payroll tool (Solo Paycheck) inside another page

The payroll app is built to be embedded too. All its styles are scoped under `.sp-app`, its data is
saved in `localStorage`, and printing uses `#printArea` on `<body>` with the class `body.sp-printing`.

### 1. Copy the files into the admin site

Copy these files from `payroll/` into the admin site (for example under `/tools/payroll/`):

- `styles.css`
- `calc.js`
- `pdf.js`
- `app.js`
- `icons/` (if you want the logo in the header)

The icons are optional for the header; the manifest and service worker are only for the standalone page.

### 2. Add the container and load the files

In the admin page (inside the area that is only shown after login):

```html
<link rel="stylesheet" href="/tools/payroll/styles.css">

<div id="payroll"></div>

<script src="/tools/payroll/calc.js"></script>
<script src="/tools/payroll/pdf.js"></script>
<script src="/tools/payroll/app.js"></script>
<script>
  var payroll = SoloPaycheck.mount(document.getElementById('payroll'), {
    storageKey: 'solo-paycheck-v1',       // change if the admin site needs its own data storage
    initialTab: 'pay',                    // 'pay', 'runs', 'yearend', or 'settings'
    iconBase: '/tools/payroll/icons/'     // folder that holds icon-192.png
  });
</script>
```

Load `calc.js` and `pdf.js` before `app.js`. If you also mount the invoicing tool, load
`invoicing/app.js` first, then `calc.js`, `pdf.js`, and payroll `app.js`. After that,
`JoegettaMobetta.mountPayroll(container, options)` is the same function as `SoloPaycheck.mount`:

```html
<div id="invoicing"></div>
<div id="payroll"></div>

<script src="/tools/invoicing/app.js"></script>
<script src="/tools/payroll/calc.js"></script>
<script src="/tools/payroll/pdf.js"></script>
<script src="/tools/payroll/app.js"></script>
<script>
  var invoicing = JoegettaMobetta.mount(document.getElementById('invoicing'), { tool: 'both' });
  var payroll = JoegettaMobetta.mountPayroll(document.getElementById('payroll'), {
    iconBase: '/tools/payroll/icons/'
  });
</script>
```

`mount(container, options)` fills the container and returns a small controller:

| Call | What it does |
| --- | --- |
| `payroll.setTab('runs')` | Switch between `'pay'`, `'runs'`, `'yearend'`, and `'settings'`. |
| `payroll.getRuns()` | Get saved pay runs as plain objects. |
| `payroll.getSettings()` | Get the current editable figures. |
| `payroll.getTotals(year?)` | Get year-to-date totals for a tax year (default: the selected year). |
| `payroll.destroy()` | Remove the tool from the page and its document listeners. |

### 3. Options

| Option | Values | Default | Meaning |
| --- | --- | --- | --- |
| `storageKey` | any string | `'solo-paycheck-v1'` | Key for `localStorage`. Change it if the admin site shares the domain with the standalone tool and needs separate data. |
| `initialTab` | `'pay'`, `'runs'`, `'yearend'`, `'settings'` | `'pay'` | First tab shown. |
| `iconBase` | folder path with a trailing `/` | `'icons/'` | Where `icon-192.png` is loaded from for the header logo. Set it when the admin page is in a different folder than the copied icons. |

### 4. Notes

- **Login:** the tool has no login of its own. The admin site's login controls who can reach the page that calls `mount()`.
- **Data:** saved pay runs and settings live on the device in `localStorage` under `storageKey` (not shared between devices). Nothing is sent anywhere.
- **Printing:** the print sheet is placed in `#printArea` on `<body>` and a `body.sp-printing` class hides the rest of the page while printing. Do not remove these in the admin site's CSS.
- **Offline:** the service worker is registered only by the standalone page (`payroll/index.html`), not by `mount()`.
- **Standalone page:** `payroll/index.html` mounts the app into `#app` and registers the service worker and manifest.
- **Estimates only:** the app does not file payroll taxes or forms. Current figures are 2026 defaults and are editable in Settings.

## Files in `payroll/`

| File | Purpose |
| --- | --- |
| `index.html` | Standalone page that mounts the app and registers the service worker. |
| `app.js` | App logic, storage, stubs, W-2 worksheet, settings, and the `SoloPaycheck.mount()` hook. |
| `calc.js` | Paycheck calculation engine (federal, Missouri, employer taxes, year totals, W-2 boxes). |
| `pdf.js` | Small dependency-free PDF builder for pay stubs and the W-2 worksheet. |
| `styles.css` | App styles (scoped under `.sp-app`) and print sheet styles. |
| `sw.js` | Service worker for offline use. |
| `manifest.webmanifest` | PWA manifest. |
| `icons/` | App icons (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`). |
| `server.js` | Local static file server (no dependencies). |
| `tests/calc.test.mjs` | Calculation tests (Node's built-in test runner). |

## Files in `invoicing/`

| File | Purpose |
| --- | --- |
| `index.html` | Standalone page that mounts both tools and registers the service worker. |
| `app.js` | All app logic and the `JoegettaMobetta.mount()` hook. |
| `styles.css` | App styles (scoped under `.jm-app`) and print sheet styles. |
| `sw.js` | Service worker for offline use. |
| `manifest.webmanifest` | PWA manifest. |
| `icon.svg`, `icon-192.png`, `icon-512.png` | App icons. |
| `scripts/make-icons.js` | Regenerates `icon-192.png` and `icon-512.png` (Node, no dependencies). |

## Default business details (all editable in the app)

Joegetta Mobetta LLC · Owner Joseph Goree · (816) 955-1803 · joseph@joemobetta.com · joemobetta.com
Service area: Gladstone, North Kansas City, Northland, Greater Kansas City
Services: lawn care, leaf removal, overgrowth removal, gutter cleans, gutter cleaning, gutter guard
installation, pressure washing, house washing, roof washing, window cleaning, moving, junking,
hedge and shrub trimming.
