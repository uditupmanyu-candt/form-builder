/*
 * Form Builder — folder / form browser (a modal <dialog>, stacked over the current one).
 *
 *   const folder = await pickFolder({ start: '/forms', list });       // '/forms/new' | null
 *   const forms = await pickForms({ start: '/forms', list });          // ['/forms/a', …] | null
 *
 * `list(folder)` is the builder's client listing (da.js client().list): items
 * { path, ext, name }, folders have no ext. Works for Document Authoring and the AEM source API.
 * A new folder only needs a name: it is created when the first form is saved in it.
 */
import { fileName, normalisePath } from './da.js';

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => {
    if (v === undefined || v === null || v === false) return;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (['value', 'checked', 'disabled', 'hidden', 'type', 'id', 'name', 'htmlFor', 'placeholder'].includes(k)) node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  });
  kids.flat(Infinity)
    .filter((c) => c !== null && c !== undefined && c !== false)
    .forEach((c) => node.append(c));
  return node;
}

let uid = 0;
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
const parentOf = (folder) => folder.replace(/\/[^/]*$/, '') || '/';
const join = (folder, name) => `${folder === '/' ? '' : folder}/${name}`;

function browse({
  start = '/', list, mode = 'folder', title, isForm = (i) => i.ext === 'json', exclude = [],
}) {
  return new Promise((resolve) => {
    uid += 1;
    const ids = { title: `fp-title-${uid}`, status: `fp-status-${uid}`, name: `fp-new-${uid}` };
    let cwd = normalisePath(start || '/');
    const picked = new Set();
    const dialog = el('dialog', { class: 'fb-dialog fb-picker', 'aria-labelledby': ids.title });
    const crumbs = el('nav', { class: 'fb-crumbs', 'aria-label': 'Folder path' });
    const listing = el('ul', { class: 'fb-picker-list' });
    const status = el('p', { class: 'fb-hint', id: ids.status, role: 'status' });
    const newName = el('input', {
      type: 'text', id: ids.name, placeholder: 'e.g. coach-forms', 'aria-describedby': ids.status,
    });
    const use = el('button', { type: 'submit', class: 'fb-button fb-primary' });
    let finished = false;
    const finish = (value) => {
      if (finished) return;
      finished = true;
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });

    const target = () => (mode === 'folder' && fileName(newName.value) ? join(cwd, fileName(newName.value)) : cwd);
    const updateUse = () => {
      if (mode === 'folder') {
        use.textContent = fileName(newName.value) ? `Use new folder ${target()}` : `Use ${cwd}`;
      } else {
        use.textContent = picked.size ? `Use ${picked.size} ${picked.size === 1 ? 'form' : 'forms'}` : 'Select forms';
        use.disabled = !picked.size;
      }
    };
    newName.addEventListener('input', updateUse);

    let generation = 0;
    async function open(folder) {
      cwd = normalisePath(folder);
      generation += 1;
      const mine = generation;
      crumbs.textContent = '';
      const parts = cwd.split('/').filter(Boolean);
      crumbs.append(el('button', { type: 'button', class: 'fb-link', onclick: () => open('/') }, 'Site root'));
      parts.forEach((p, i) => {
        const path = `/${parts.slice(0, i + 1).join('/')}`;
        crumbs.append(' / ', i === parts.length - 1
          ? el('strong', { 'aria-current': 'location' }, p)
          : el('button', { type: 'button', class: 'fb-link', onclick: () => open(path) }, p));
      });
      listing.textContent = '';
      status.textContent = 'Loading…';
      updateUse();
      let items;
      try {
        items = await list(cwd);
      } catch (e) {
        if (mine !== generation) return;
        status.textContent = e.message;
        return;
      }
      if (mine !== generation) return;
      const folders = items.filter((i) => !i.ext && i.name && !i.name.startsWith('.')).sort(byName);
      const forms = mode === 'file' ? items.filter((i) => isForm(i) && !exclude.includes(i.path)).sort(byName) : [];
      if (cwd !== '/') {
        listing.append(el('li', {}, el('button', { type: 'button', class: 'fb-picker-item fb-picker-up', onclick: () => open(parentOf(cwd)) }, '↑ Up one folder')));
      }
      folders.forEach((f) => listing.append(el('li', {}, el('button', {
        type: 'button', class: 'fb-picker-item fb-picker-folder', onclick: () => open(f.path),
      }, el('span', { 'aria-hidden': 'true' }, '📁 '), f.name))));
      forms.forEach((f) => {
        const box = el('input', {
          type: 'checkbox',
          checked: picked.has(f.path),
          onchange: (e) => {
            if (e.target.checked) picked.add(f.path); else picked.delete(f.path);
            updateUse();
          },
        });
        listing.append(el('li', {}, el('label', { class: 'fb-picker-item fb-picker-file' }, box, `${f.name}.json`)));
      });
      const counts = [`${folders.length} ${folders.length === 1 ? 'folder' : 'folders'}`];
      if (mode === 'file') counts.push(`${forms.length} ${forms.length === 1 ? 'sheet' : 'sheets'}`);
      status.textContent = `${cwd}: ${counts.join(', ')}.`;
    }

    const form = el(
      'form',
      {
        onsubmit: (e) => {
          e.preventDefault();
          if (mode === 'folder') finish(target());
          else if (picked.size) finish([...picked]);
        },
      },
      crumbs,
      listing,
      status,
      mode === 'folder' ? el(
        'div',
        { class: 'fb-field' },
        el('label', { htmlFor: ids.name }, 'New folder here (optional)'),
        newName,
        el('p', { class: 'fb-hint' }, 'It is created when the first form is saved in it.'),
      ) : null,
      el(
        'div',
        { class: 'fb-dialog-actions' },
        el('button', { type: 'button', class: 'fb-button', onclick: () => finish(null) }, 'Cancel'),
        use,
      ),
    );
    dialog.append(el('h2', { id: ids.title }, title || (mode === 'folder' ? 'Choose a folder' : 'Choose forms')), form);
    document.body.append(dialog);
    dialog.showModal();
    open(cwd).then(() => crumbs.querySelector('button')?.focus());
  });
}

/** Browse folders; resolves with the chosen folder path (possibly a new one), or null. */
export const pickFolder = (opts) => browse({ ...opts, mode: 'folder' });

/** Browse and tick one or more forms (sheets); resolves with their paths (no .json), or null. */
export const pickForms = (opts) => browse({ ...opts, mode: 'file' });
