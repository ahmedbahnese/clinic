# Vendored PDF libraries — DO NOT DELETE

The roster print document (`lib/printRoster.ts`, `buildRosterPrintHtml`)
opens in a fresh browser window as a static HTML document. That window
cannot use the dashboard's bundled imports, so its «طباعة» toolbar button
builds the roster PDF from these same-origin libraries, loaded lazily
only when the button is pressed:

- `jspdf.umd.min.js` — jsPDF 4.2.1 (same version as the `jspdf`
  dependency in package.json; exposes `window.jspdf`).
- `html-to-image.js` — html-to-image (same version as the
  `html-to-image` dependency; exposes `window.htmlToImage`).

Both are verbatim copies of the `dist` builds in `node_modules`
(including their license headers). If either dependency is upgraded,
re-copy the matching `dist` file here and update the version above.
