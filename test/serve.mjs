/*
 * A tiny local server for testing forms (Node built-ins only).
 *   - code (blocks/, scripts/, tools/, samples/ …) from the repo, as Edge Delivery serves it
 *   - /configs/* and /forms/* from test/fixtures/: a site settings sheet (Preview as list,
 *     messages, default-country), the org brand sheet and the sample users
 *   - /test/form?form=<sheet> : a page with one form-container block (test/pages/form.html)
 * Run: node test/serve.mjs [port]   (or import { start } for tests)
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import {
  extname, join, normalize, resolve,
} from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const FIXTURES = join(ROOT, 'test', 'fixtures');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

/** The file a request path is served from, or null when it would leave the repo. */
export function fileFor(pathname) {
  const path = decodeURIComponent(pathname);
  if (path === '/test/form') return join(ROOT, 'test', 'pages', 'form.html');
  const base = /^\/(configs|forms)\//.test(path) ? FIXTURES : ROOT;
  const file = normalize(join(base, path));
  return file.startsWith(base) ? file : null;
}

export function start(port = 0) {
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const file = fileFor(pathname);
    try {
      if (!file) throw new Error('outside');
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
    }
  });
  return new Promise((ok) => {
    server.listen(port, '127.0.0.1', () => ok({ server, url: `http://localhost:${server.address().port}` }));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await start(Number(process.argv[2]) || 3456);
  console.log(`Serving the repo on ${url} (forms: ${url}/test/form?form=/samples/default-fields.json)`);
}
