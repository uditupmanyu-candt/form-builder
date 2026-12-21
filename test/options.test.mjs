/*
 * Unit tests for blocks/form-container/options.js (no browser): the spec of a row, params with
 * store: values (cascading), paths, sheet filtering, paging and the cache. Run: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  origin: 'http://localhost',
  location: {
    hostname: 'localhost', href: 'http://localhost/?lang=fr', search: '?lang=fr', origin: 'http://localhost', hash: '',
  },
  hlx: {},
  addEventListener() {},
};
globalThis.document = globalThis.document || {
  querySelector: () => null,
  querySelectorAll: () => [],
  head: { append() {} },
  addEventListener() {},
};
const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const {
  optionSpec, resolveParams, extractOptions, filterRows, fetchSheetAll, cached, loadOptions,
  clearOptionCache,
} = await import('../blocks/form-container/options.js');

test('a row without the new columns reads exactly as before', () => {
  const spec = optionSpec({ Source: 'endpoint', 'Reference Endpoint': '/v1/types', Options: 'A | a' });
  assert.equal(spec.kind, 'api');
  assert.equal(spec.method, 'GET');
  assert.deepEqual(spec.params, []);
  assert.deepEqual(spec.depends, []);
  // no paths: the old guessing (normaliseOptions)
  assert.deepEqual(extractOptions({ data: [{ Label: 'One', Value: '1' }, { id: 2, label: 'Two' }] }, spec), [
    { label: 'One', value: '1' }, { label: 'Two', value: '2' },
  ]);
});

test('Source list takes the registered list, the field\'s own paths win', () => {
  const lists = {
    states: {
      ID: 'states', Source: 'sheet', URL: '/forms/lists/states.json', 'Label Path': 'name', 'Value Path': 'code',
    },
  };
  const spec = optionSpec({ Source: 'list', List: 'States', 'Value Path': 'abbr' }, lists);
  assert.equal(spec.kind, 'sheet');
  assert.equal(spec.url, '/forms/lists/states.json');
  assert.equal(spec.labelPath, 'name');
  assert.equal(spec.valuePath, 'abbr');
  assert.match(optionSpec({ Source: 'list', List: 'nope' }, lists).problem, /no list "nope"/);
});

test('Request Params: store: makes the list depend on that field, and wait while it is empty', () => {
  const spec = optionSpec({ Source: 'datasource', Datasource: '/s.json', 'Request Params': 'Country = store:country\nlang = urlParam:lang\nfixed = yes' });
  assert.deepEqual(spec.depends, ['country']);
  assert.equal(resolveParams(spec, {}), null);
  assert.deepEqual(resolveParams(spec, { country: 'US' }), [['Country', 'US'], ['lang', 'fr'], ['fixed', 'yes']]);
});

test('POST only for APIs; sheets are always read with GET', () => {
  assert.equal(optionSpec({ Source: 'endpoint', 'Reference Endpoint': '/x', 'Request Method': 'POST' }).method, 'POST');
  assert.equal(optionSpec({ Source: 'datasource', Datasource: '/x.json', 'Request Method': 'POST' }).method, 'GET');
});

test('Items / Label / Value Path', () => {
  const spec = optionSpec({
    Source: 'endpoint', 'Reference Endpoint': '/x', 'Items Path': 'results.items', 'Label Path': 'n.full', 'Value Path': 'c',
  });
  const json = { results: { items: [{ n: { full: 'Austin' }, c: 'AUS' }, { n: { full: 'No code' } }, { c: 0 }] } };
  assert.deepEqual(extractOptions(json, spec), [{ label: 'Austin', value: 'AUS' }, { label: '0', value: '0' }]);
});

test('filterRows: the rows whose column equals the value (case and spaces ignored)', () => {
  const rows = [{ Country: 'US', Value: 'TX' }, { Country: ' us ', Value: 'NY' }, { Country: 'CA', Value: 'ON' }];
  assert.deepEqual(filterRows(rows, [['Country', 'US']]).map((r) => r.Value), ['TX', 'NY']);
  assert.equal(filterRows(rows, []).length, 3);
});

test('fetchSheetAll reads every page of a long sheet', async () => {
  const all = Array.from({ length: 2345 }, (_, i) => ({ Label: `L${i}`, Value: String(i) }));
  const calls = [];
  const fetchJson = async (u) => {
    calls.push(u);
    const q = new URL(u, 'http://x').searchParams;
    const offset = Number(q.get('offset')) || 0;
    const limit = Number(q.get('limit')) || 1000;
    return {
      total: all.length, offset, limit, data: all.slice(offset, offset + limit),
    };
  };
  const json = await fetchSheetAll('/long.json', fetchJson);
  assert.equal(json.data.length, 2345);
  assert.equal(calls.length, 3);
  assert.equal(calls[1], '/long.json?offset=1000&limit=1000');
});

test('cached: identical requests once; failures are not kept; Cache Minutes uses session storage', async () => {
  clearOptionCache();
  let n = 0;
  const load = async () => { n += 1; return { ok: n }; };
  const [a, b] = await Promise.all([cached('k1', 0, load), cached('k1', 0, load)]);
  assert.equal(n, 1);
  assert.deepEqual(a, b);
  let m = 0;
  await cached('k2', 0, async () => { m += 1; return null; });
  await cached('k2', 0, async () => { m += 1; return null; });
  assert.equal(m, 2);
  await cached('k3', 5, async () => ({ v: 1 }));
  clearOptionCache(); // a new page: memory gone, the tab's storage remains
  let o = 0;
  const again = await cached('k3', 5, async () => { o += 1; return { v: 2 }; });
  assert.deepEqual(again, { v: 1 });
  assert.equal(o, 0);
});

test('loadOptions: a failed request falls back to the static Options, flagged', async () => {
  clearOptionCache();
  const spec = optionSpec({ Source: 'endpoint', 'Reference Endpoint': '/down', Options: 'Fallback | F' });
  const r = await loadOptions(spec, { request: async () => ({ json: null }) });
  assert.deepEqual(r, { options: [{ label: 'Fallback', value: 'F' }], error: true, waiting: false });
});

test('loadOptions: a sheet is read once and filtered for each request', async () => {
  clearOptionCache();
  let reads = 0;
  const ctx = {
    request: async () => {
      reads += 1;
      return { json: { data: [{ Country: 'US', Label: 'Texas', Value: 'TX' }, { Country: 'CA', Label: 'Ontario', Value: 'ON' }] }, filter: true };
    },
  };
  const spec = optionSpec({ Source: 'datasource', Datasource: '/states.json', 'Request Params': 'Country = store:country' });
  assert.deepEqual((await loadOptions(spec, ctx, {})).waiting, true);
  assert.deepEqual((await loadOptions(spec, ctx, { country: 'US' })).options.map((o) => o.value), ['TX']);
  assert.deepEqual((await loadOptions(spec, ctx, { country: 'CA' })).options.map((o) => o.value), ['ON']);
  assert.equal(reads, 1);
});

test('a list that isn\'t registered shows the static Options, flagged; a sheet without address quietly', async () => {
  const listed = await loadOptions(optionSpec({ Source: 'list', List: 'missing', Options: 'A' }, {}), {});
  assert.equal(listed.error, true);
  const blank = await loadOptions(optionSpec({ Source: 'datasource', Options: 'A' }), {});
  assert.deepEqual(blank, { options: [{ label: 'A', value: 'A' }], error: false, waiting: false });
});
