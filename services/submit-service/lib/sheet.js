/*
 * Add a row to a sheet in the site's own content (Sheet on the form row), through the AEM
 * source API with the site's technical token (SITES[site].sheetToken; header scheme
 * sheetAuth: "token" (default) or "Bearer"). Authors then see submissions in Document
 * Authoring. The sheet is created on the first submission.
 *
 * Columns: Submitted At, Reference, Page, then one per answer (its data name; files as their
 * names). A sheet is read, extended and written back: when two submissions arrive at once, the
 * write is checked and retried (a few times) so neither row is lost.
 */
const text = (v) => String(v ?? '').trim();
export const safeSheetPath = (p) => /^\/[a-z0-9][a-z0-9/_-]*$/i.test(p) && !p.includes('..');

/** The answers as one sheet row (nested answers flattened with dots, lists joined). */
export function sheetRow({
  data, files, page, submittedAt, id,
}) {
  const row = { 'Submitted At': submittedAt, Reference: id, Page: page };
  const fixed = new Set(Object.keys(row));
  const put = (value, path) => {
    // an answer named like a fixed column (a field called "Reference") gets its own column
    const prefix = fixed.has(path) ? `${path} (answer)` : path;
    // a file field: its answer is the { file, size, type } description; the names come below
    if (value === null || value === undefined || files?.[path]) return;
    if (Array.isArray(value)) row[prefix] = value.map(String).join(', ');
    else if (typeof value === 'object') Object.entries(value).forEach(([k, v]) => put(v, `${prefix}.${k}`));
    else row[prefix] = String(value);
  };
  Object.entries(data || {}).forEach(([k, v]) => put(v, k));
  Object.entries(files || {}).forEach(([k, list]) => {
    row[fixed.has(k) ? `${k} (answer)` : k] = list.map((f) => f.name).join(', ');
  });
  return row;
}

const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

export async function appendRow(site, sheetPath, row, fetchImpl = fetch, { attempts = 4 } = {}) {
  if (!safeSheetPath(sheetPath)) throw new Error(`Sheet "${sheetPath}" is not a path in the site`);
  if (!site.sourceApi || !site.sheetToken) throw new Error('This site has no sourceApi / sheetToken for sheets');
  const url = `${site.sourceApi}${sheetPath}.json`;
  const auth = { Authorization: `${text(site.sheetAuth) || 'token'} ${site.sheetToken}` };
  for (let i = 0; i < attempts; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const got = await fetchImpl(url, { headers: auth });
    let sheet;
    if (got.status === 404) {
      sheet = {
        total: 0, offset: 0, limit: 0, data: [], ':type': 'sheet',
      };
    } else if (got.ok) sheet = await got.json(); // eslint-disable-line no-await-in-loop
    else throw new Error(`Reading the sheet failed (${got.status})`);
    const data = Array.isArray(sheet.data) ? sheet.data : [];
    // every row has the same columns (new answers add columns, old rows get them blank)
    const columns = [...new Set([...data.flatMap((r) => Object.keys(r)), ...Object.keys(row)])];
    const fill = (r) => Object.fromEntries(columns.map((c) => [c, r[c] ?? '']));
    const next = {
      ...sheet,
      total: data.length + 1,
      offset: 0,
      limit: data.length + 1,
      data: [...data.map(fill), fill(row)],
    };
    // eslint-disable-next-line no-await-in-loop
    const put = await fetchImpl(url, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
    if (!put.ok) throw new Error(`Writing the sheet failed (${put.status})`);
    // read back: is our row there? (another submission may have written at the same time)
    // eslint-disable-next-line no-await-in-loop
    const check = await fetchImpl(url, { headers: auth });
    const after = check.ok ? await check.json() : null; // eslint-disable-line no-await-in-loop
    const saved = (after?.data || []).some((r) => r.Reference === row.Reference);
    if (saved) return { rows: after.data.length };
    // eslint-disable-next-line no-await-in-loop
    await wait(150 * (i + 1) + Math.floor(Math.random() * 100));
  }
  throw new Error('The row could not be added (the sheet kept changing)');
}
