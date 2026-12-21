# mobetta-tools

Free browser tools for **Joegetta Mobetta LLC** (owner Joseph Goree, Gladstone, MO).
No accounts, no paid services, no build step. Each tool is plain HTML, CSS, and JavaScript.

Open `index.html` at the repo root to see the hub page that links to the tools.

## Folders

| Folder | What it is |
| --- | --- |
| `invoicing/` | Invoice and estimate maker. Customer info, line items, tax, amount paid, balance due, status (draft/sent/paid), estimates with deposit and status (draft/sent/accepted/declined), saved list with search and totals, Print / Save as PDF, works offline as an installable app (PWA). |
| `payroll/` | **Not in this repository yet.** The Solo Paycheck app from the earlier chat was not visible when this repo was first published, so it was not added. Nothing here is invented. Add its files to `payroll/` and link to `payroll/index.html` from the root `index.html`. |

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

Not added yet. The same steps apply once its files are in `payroll/`.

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
