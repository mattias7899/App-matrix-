#!/usr/bin/env node
/**
 * serve.mjs — minimal static file server for local use (no dependencies).
 *
 *   npm start                 →  http://localhost:8080/
 *   node scripts/serve.mjs 9000
 *
 * Browsers block ES modules on file://, so the modular version of the app needs a local web
 * server. The standalone build (dist/projection-mapping-calibrator.html) does not: it can simply
 * be double-clicked.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.obj': 'text/plain; charset=utf-8',
  '.py': 'text/x-python; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

/**
 * Starts the server. Port 0 picks a free port.
 * @returns {Promise<{server: http.Server, url: string}>}
 */
export function startServer({ port = 8080, host = '127.0.0.1', root = DEFAULT_ROOT } = {}) {
  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end('Bad request');
      return;
    }
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = path.normalize(path.join(root, pathname));
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Niet gevonden');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': 'no-cache',
      });
      if (req.method === 'HEAD') res.end();
      else fs.createReadStream(file).pipe(res);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const { port: actual } = server.address();
      resolve({ server, url: `http://${host === '0.0.0.0' ? 'localhost' : host}:${actual}/` });
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  // only a whole number counts as a port (on Windows "npm start # note" passes the note along)
  const asPort = (v) => (/^\d+$/.test(String(v || '').trim()) && Number(v) < 65536 ? Number(v) : null);
  const port = asPort(process.argv[2]) ?? asPort(process.env.PORT) ?? 8080;
  startServer({ port, host: process.env.HOST || '127.0.0.1' })
    .then(({ url }) => {
      console.log(`Projection Mapping Kalibratie draait op ${url}`);
      console.log('Open deze link in Chrome of Edge. Stoppen: Ctrl+C');
    })
    .catch((err) => {
      console.error(err.code === 'EADDRINUSE' ? `Poort ${port} is bezet — kies een andere: node scripts/serve.mjs 8081` : err);
      process.exit(1);
    });
}
