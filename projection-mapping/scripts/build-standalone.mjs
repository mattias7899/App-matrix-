#!/usr/bin/env node
/**
 * build-standalone.mjs — builds ONE self-contained HTML file:
 *
 *     dist/projection-mapping-calibrator.html
 *
 * It contains the stylesheet, the bundled app (with Three.js) and OpenCV.js itself, so it works
 * completely offline and can simply be double-clicked (file://) — no web server, no internet.
 *
 *   npm install          (once, installs esbuild)
 *   npm run build
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outFile = path.join(root, 'dist', 'projection-mapping-calibrator.html');

/** Resolves the bare `three` imports to the vendored copy (same mapping as the import map in index.html). */
const threeVendor = {
  name: 'three-vendor',
  setup(build) {
    build.onResolve({ filter: /^three$/ }, () => ({ path: path.join(root, 'vendor/three/build/three.module.js') }));
    build.onResolve({ filter: /^three\/addons\// }, (args) => ({
      path: path.join(root, 'vendor/three/examples/jsm', args.path.slice('three/addons/'.length)),
    }));
  },
};

/** Text inside <script> may not contain "</script" — escaping the slash keeps the JS identical. */
const scriptSafe = (code) => code.replace(/<\/(script)/gi, '<\\/$1');

function replaceBlock(html, name, replacement) {
  const re = new RegExp(`<!-- BUILD:${name} -->[\\s\\S]*?<!-- /BUILD:${name} -->`);
  if (!re.test(html)) throw new Error(`index.html: block BUILD:${name} not found`);
  return html.replace(re, () => replacement);
}

const t0 = Date.now();
const bundle = await esbuild.build({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true,
  format: 'esm',
  minify: true,
  write: false,
  target: ['chrome105', 'edge105', 'firefox110', 'safari16'],
  legalComments: 'eof',
  plugins: [threeVendor],
  logLevel: 'warning',
});
const appJs = bundle.outputFiles[0].text;
const css = fs.readFileSync(path.join(root, 'css/app.css'), 'utf8');
const opencv = fs.readFileSync(path.join(root, 'vendor/opencv/opencv.js'), 'utf8');
const p5 = fs.readFileSync(path.join(root, 'vendor/p5/p5.min.js'), 'utf8');

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
html = html.replace('<link rel="stylesheet" href="css/app.css">', () => `<style>\n${css}</style>`);
html = replaceBlock(html, 'IMPORTMAP', '');
html = html.replace(
  '<!-- BUILD:OPENCV -->',
  () =>
    `<!-- OpenCV.js 4.12.0 (Apache-2.0, https://opencv.org) — embedded, loaded by the app as a blob script -->\n` +
    `  <script type="text/plain" id="opencv-js-inline">${scriptSafe(opencv)}</script>\n` +
    `  <!-- p5.js 1.11.13 (LGPL-2.1, https://p5js.org) — runs the user's own sketches in a sandboxed frame -->\n` +
    `  <script type="text/plain" id="p5-source">${scriptSafe(p5)}</script>`,
);
html = replaceBlock(
  html,
  'APP',
  `<!-- App bundle incl. Three.js r187 (MIT, https://threejs.org) -->\n  <script type="module">${scriptSafe(appJs)}</script>`,
);

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);
const mb = (n) => (n / 1048576).toFixed(2);
console.log(`✔ ${path.relative(root, outFile)}  ${mb(Buffer.byteLength(html))} MB  (app ${mb(appJs.length)} MB, OpenCV ${mb(opencv.length)} MB, p5 ${mb(p5.length)} MB, ${Date.now() - t0} ms)`);
