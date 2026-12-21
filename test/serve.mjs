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

/**
 * A sheet as Edge Delivery serves it: `limit` rows (default 1000) from `offset`, with the real
 * `total`. Other JSON is served as it is.
 */
export function pageSheet(json, search) {
  if (!json || !Array.isArray(json.data)) return json;
  const params = new URLSearchParams(search);
  const offset = Math.max(0, Number(params.get('offset')) || 0);
  const limit = Math.max(1, Number(params.get('limit')) || 1000);
  const total = json.data.length;
  return {
    ...json, total, offset, limit, data: json.data.slice(offset, offset + limit),
  };
}

/**
 * A stand-in for a real API (not the sample API): /api/options answers GET (query) and POST
 * (JSON body) with { results: { items: [{ name, code }] } }, one item per parameter received,
 * plus `received` (what came in, for the tests). Never in production code.
 */
async function api(req, res, search) {
  let params = Object.fromEntries(new URLSearchParams(search));
  if (req.method === 'POST') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    params = JSON.parse(Buffer.concat(chunks).toString() || '{}');
  }
  const items = Object.entries(params).map(([k, v]) => ({ name: `${k}: ${v}`, code: `${k}-${v}` }));
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ received: { method: req.method, params }, results: { items } }));
}

/**
 * /api/echo records what a form sent (method, query, the headers that matter, the body:
 * JSON, form-urlencoded or multipart with its files); /api/last returns that record.
 */
let last = null;
async function echo(req, res, search) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  const type = req.headers['content-type'] || '';
  // a key sent more than once (a checkbox group in a GET) is kept as a list
  const query = {};
  new URLSearchParams(search).forEach((v, k) => {
    if (!(k in query)) query[k] = v;
    else query[k] = [].concat(query[k], v);
  });
  const record = {
    method: req.method,
    query,
    headers: Object.fromEntries(Object.entries(req.headers)
      .filter(([k]) => k === 'authorization' || k.startsWith('x-'))),
    contentType: type.split(';')[0],
    body: null,
    files: [],
  };
  if (raw.length && type.startsWith('application/json')) record.body = JSON.parse(raw.toString());
  else if (raw.length && type.startsWith('application/x-www-form-urlencoded')) {
    record.body = Object.fromEntries(new URLSearchParams(raw.toString()));
  } else if (raw.length && type.startsWith('multipart/form-data')) {
    const form = await new Request('http://x', { method: 'POST', headers: { 'content-type': type }, body: raw }).formData();
    record.body = {};
    form.forEach((v, k) => {
      if (typeof v === 'string') record.body[k] = v;
      else {
        record.files.push({
          field: k, name: v.name, size: v.size, type: v.type,
        });
      }
    });
  }
  last = record;
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ ok: true }));
}

/**
 * @param {number} port  0 = any free port
 * @param {object} [o]
 * @param {{ [pathname]: (req, res, search) => Promise<void> }} [o.routes]  extra handlers (a
 *        test's stand-in services, e.g. the submit service)
 */
export function start(port = 0, { routes = {} } = {}) {
  const server = createServer(async (req, res) => {
    const { pathname, search } = new URL(req.url, 'http://localhost');
    if (routes[pathname]) {
      await routes[pathname](req, res, search);
      return;
    }
    if (pathname === '/api/options') {
      await api(req, res, search);
      return;
    }
    if (pathname === '/api/echo') {
      await echo(req, res, search);
      return;
    }
    if (pathname === '/api/last') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(last));
      return;
    }
    const file = fileFor(pathname);
    try {
      if (!file) throw new Error('outside');
      let body = await readFile(file);
      if (extname(file) === '.json' && /^\/(configs|forms)\//.test(pathname)) {
        // a test form can point at this server's own address: {{origin}}
        const origin = `http://${req.headers.host}`;
        body = JSON.stringify(pageSheet(JSON.parse(String(body).replaceAll('{{origin}}', origin)), search));
      }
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
