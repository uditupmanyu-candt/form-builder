/*
 * form-container — assembles a form from a Document Authoring workbook, the way the AEM
 * "Core Form Container" assembles its child components. No code change is needed for a new
 * form: author a new workbook.
 *
 * Block content: row 1 = link to the workbook (e.g. /forms/account-settings-v2.json);
 * optional row 2 = the ID of one top-level container to render (default: all of them).
 *
 * Workbook tabs
 *   form-container  one row per form (top level, no Parent) or section (Parent = another ID):
 *     ID, Parent, Title, Title Level (h2 | h3 | h4), Description, Conditions, Logical Operator
 *     Properties ......... Get data from (api | none), Populate HTTP method (GET | POST),
 *                          Data Pre-population Endpoint, Submit HTTP method (POST | PUT | PATCH),
 *                          Data Submission Endpoint
 *     Post Submission .... Redirect URL, Refresh Page After Submit, Clear Form After Submit
 *     Submission Payload . Post Body Map, Submit Data Path, Submit Data Name,
 *                          Additional Payload Mapping, Init Array Elements, Submit Pristine Form
 *     Error Messages ..... Error Map, Default Error Message
 *     Advanced ........... Prepopulated Map, API Base, Auth Token Key, Sign-in Message,
 *                          Sign-in URL, Preview Data (sample data while signed out)
 *     Accessibility ...... Aria Label
 *     (sections inherit API Base / Auth Token Key / Sign-in / Preview Data from their parent)
 *   form-text, form-dropdown, form-options, form-date, form-button
 *                   one row per component, columns as in components/<tab>.js
 *   order           Container, Component (form text | form dropdown | form options | form date
 *                   | form button | form container), ID, Desktop Cols, Tablet Cols, Mobile Cols
 *                   (1-12). Rows are placed in this order; a section not listed is appended to
 *                   its parent.
 *
 * Saving works like the source: the whole data object loaded for the form (prefill response,
 * remapped by Prepopulated Map) is sent with the edited field values merged in.
 */
import {
  fetchJson, getPath, isEmptyValue, isTrue, lines, makeCondition, parseArrowMap, parseEqualsMap,
  resolveSource, richText, setPath, sheetRows, syncAria, text,
} from './form-utils.js';

const COMPONENTS = ['form-text', 'form-dropdown', 'form-options', 'form-date', 'form-button'];
const kindOf = (value) => text(value).replace(/[\s_]+/g, '-').toLowerCase();
const clone = (obj) => JSON.parse(JSON.stringify(obj ?? {}));

/** A span cell: 1-12, or `full` / empty (the whole row of the container's grid). */
function span(value, fallback) {
  const v = text(value).toLowerCase();
  if (v === 'full') return '1 / -1';
  const n = Number.parseInt(v, 10);
  return n >= 1 && n <= 12 ? `span ${n}` : fallback;
}

function setSpan(el, row) {
  const mobile = span(row?.['Mobile Cols'], '1 / -1');
  const tablet = span(row?.['Tablet Cols'], mobile);
  el.style.setProperty('--fc-span-m', mobile);
  el.style.setProperty('--fc-span-t', tablet);
  el.style.setProperty('--fc-span-d', span(row?.['Desktop Cols'], tablet));
}

function sectionEl(container) {
  const { row } = container;
  const el = document.createElement(container.parent ? 'section' : 'div');
  el.className = container.parent ? 'fc-item fc-section' : 'fc-form-body';
  el.dataset.container = container.id;
  if (text(row.Title)) {
    const level = /^h[2-6]$/i.test(text(row['Title Level'])) ? text(row['Title Level']).toLowerCase() : 'h2';
    const h = document.createElement(level);
    h.className = 'fc-title';
    h.textContent = text(row.Title);
    el.append(h);
  }
  if (text(row.Description)) {
    const d = document.createElement('div');
    d.className = 'fc-section-description';
    d.append(richText(row.Description));
    el.append(d);
  }
  const grid = document.createElement('div');
  grid.className = 'fc-grid';
  el.append(grid);
  container.el = el;
  container.grid = grid;
  return el;
}

export default async function decorate(block) {
  const rows = [...block.children];
  const link = block.querySelector('a[href]');
  const only = text(rows[1]?.textContent);
  const source = link ? new URL(link.getAttribute('href'), window.location.href).href : '';
  block.textContent = '';
  if (!source) return;
  const workbook = await fetchJson(source);
  if (!workbook) return;

  /* ---- containers ---- */
  const containers = new Map();
  sheetRows(workbook, 'form-container').forEach((row) => {
    const id = text(row.ID);
    if (id) {
      containers.set(id, {
        id, row, parent: text(row.Parent), children: [], placed: false, components: [],
      });
    }
  });
  containers.forEach((c) => containers.get(c.parent)?.children.push(c));
  const topOf = (c) => {
    let node = c;
    while (node.parent && containers.has(node.parent)) node = containers.get(node.parent);
    return node;
  };
  const inherited = (c, key) => {
    let node = c;
    while (node) {
      if (text(node.row[key])) return text(node.row[key]);
      node = containers.get(node.parent);
    }
    return '';
  };
  containers.forEach((c) => {
    sectionEl(c);
    // AEM grid size per breakpoint (Grid Columns), inherited from the parent when blank
    [['Mobile Grid Columns', '--fc-grid-m'], ['Tablet Grid Columns', '--fc-grid-t'], ['Desktop Grid Columns', '--fc-grid-d']]
      .forEach(([key, prop]) => {
        const n = Number.parseInt(inherited(c, key), 10);
        if (n >= 1 && n <= 12) c.grid.style.setProperty(prop, n);
      });
  });

  /* ---- components, in order-tab sequence ---- */
  const tabs = Object.fromEntries(COMPONENTS.map((k) => [k, sheetRows(workbook, k)]));
  const authToken = (c) => {
    const key = inherited(c, 'Auth Token Key');
    try { return key ? localStorage.getItem(key) : null; } catch { return null; }
  };
  const ctxFor = (c) => ({
    fetchSheet: (url) => fetchJson(url),
    fetchApi: (path) => {
      const token = authToken(c);
      return fetchJson(`${inherited(c, 'API Base')}${path}`, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
    },
  });

  const orderRows = sheetRows(workbook, 'order');
  const built = await Promise.all(orderRows.map(async (row) => {
    const kind = kindOf(row.Component);
    const container = containers.get(text(row.Container));
    if (!container) return null;
    if (kind === 'form-container') {
      const section = containers.get(text(row.ID));
      return section ? { row, container, section } : null;
    }
    if (!COMPONENTS.includes(kind)) return null;
    const def = tabs[kind].find((r) => text(r.ID) === text(row.ID));
    if (!def) return null;
    const { default: create } = await import(`./components/${kind}.js`);
    return { row, container, component: await create(def, ctxFor(container)) };
  }));
  built.filter(Boolean).forEach(({
    row, container, section, component,
  }) => {
    if (section) {
      setSpan(section.el, row);
      container.grid.append(section.el);
      section.placed = true;
    } else {
      setSpan(component.el, row);
      container.grid.append(component.el);
      topOf(container).components.push(component);
      component.section = container;
    }
  });
  containers.forEach((c) => {
    if (c.parent && !c.placed && containers.has(c.parent)) {
      setSpan(c.el, null);
      containers.get(c.parent).grid.append(c.el);
    }
  });

  /* ---- one <form> per top-level container ---- */
  const tops = [...containers.values()].filter((c) => !c.parent || !containers.has(c.parent))
    .filter((c) => !only || c.id === only);
  const notice = document.createElement('div');
  notice.className = 'fc-notice';
  notice.hidden = true;
  block.append(notice);

  await Promise.all(tops.map(async (top) => {
    const { row } = top;
    const form = document.createElement('form');
    form.className = 'fc-form';
    form.noValidate = false;
    if (text(row['Aria Label'])) form.setAttribute('aria-label', text(row['Aria Label']));
    form.append(top.el);
    block.append(form);

    const components = top.components.filter((c) => c.controls.length);
    const buttons = top.components.filter((c) => c.kind === 'form-button');
    const byControl = new WeakMap();
    components.forEach((c) => c.controls.forEach((ctrl) => byControl.set(ctrl, c)));

    /* prefill */
    const token = authToken(top);
    let data = {};
    let signedIn = false;
    const endpoint = text(row['Data Pre-population Endpoint']);
    if (/^api$/i.test(text(row['Get data from'])) && endpoint && token) {
      signedIn = true;
      const method = text(row['Populate HTTP method']).toUpperCase() || 'GET';
      const body = {};
      parseEqualsMap(row['Post Body Map']).forEach(({ key, value }) => setPath(body, key, resolveSource(value, {})));
      data = await fetchJson(`${inherited(top, 'API Base')}${endpoint}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
        ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
      }) || {};
    } else if (token) {
      signedIn = true;
    } else if (inherited(top, 'Preview Data')) {
      const sample = await fetchJson(inherited(top, 'Preview Data'));
      sheetRows(sample, 'data').forEach((r) => { if (text(r.key)) setPath(data, text(r.key), r.value); });
      notice.dataset.mode = 'preview';
    } else {
      notice.dataset.mode = notice.dataset.mode || 'signed-out';
    }
    const remap = parseArrowMap(row['Prepopulated Map']);
    if (remap.length) {
      const mapped = {};
      remap.forEach(({ from, to }) => setPath(mapped, to, getPath(data, from)));
      data = mapped;
    }
    text(row['Init Array Elements']).split(',').map((s) => s.trim()).filter(Boolean)
      .forEach((path) => { if (getPath(data, path) == null) setPath(data, path, {}); });

    components.forEach((c) => {
      if (!c.name) return;
      const value = getPath(data, c.name);
      c.setValue(value, { fromApi: true });
      if (c.lockIfFilled && !isEmptyValue(value)) {
        c.setReadonly(true);
        c.el.classList.add('is-locked');
      }
    });

    /* conditions (components and sections) */
    const valueOf = (name) => {
      const c = components.find((x) => x.name === name);
      return c ? c.getValue() : getPath(data, name);
    };
    const sectionConds = [...containers.values()]
      .filter((c) => c !== top && topOf(c) === top)
      .map((c) => ({ c, test: makeCondition(c.row.Conditions, c.row['Logical Operator']) }))
      .filter((s) => s.test);
    const isHidden = (comp) => {
      let node = comp.section;
      while (node && node !== top) {
        if (node.el.hidden) return true;
        node = containers.get(node.parent);
      }
      return false;
    };
    const updateVisibility = () => {
      sectionConds.forEach(({ c, test }) => { c.el.hidden = !test(valueOf); });
      top.components.forEach((comp) => {
        const hidden = (comp.visibleWhen && !comp.visibleWhen(valueOf)) || isHidden(comp);
        comp.el.hidden = !!hidden;
        comp.controls.forEach((ctrl) => {
          const lockedChoice = comp.readonly && (ctrl.tagName === 'SELECT' || ['radio', 'checkbox'].includes(ctrl.type));
          ctrl.disabled = !!hidden || lockedChoice;
        });
      });
    };
    updateVisibility();
    components.forEach((c) => c.validate());

    /* submit availability: disabled until something changes, unless Submit Pristine Form */
    const pristineOk = isTrue(row['Submit Pristine Form']);
    let dirty = false;
    const setButtons = () => buttons.forEach((b) => { b.button.disabled = !pristineOk && !dirty; });
    setButtons();

    const onEdit = (e) => {
      const comp = byControl.get(e.target);
      if (!comp) return;
      dirty = true;
      setButtons();
      comp.validate();
      if (e.type === 'change') {
        updateVisibility();
        components.forEach((c) => c.validate());
        syncAria(e.target);
      } else if (e.target.hasAttribute('aria-invalid')) {
        syncAria(e.target);
      }
    };
    form.addEventListener('input', onEdit);
    form.addEventListener('change', onEdit);
    form.addEventListener('focusout', (e) => {
      const comp = byControl.get(e.target);
      if (!comp) return;
      comp.applyTransform?.();
      comp.validate();
      syncAria(e.target);
    });
    // inline messages replace the browser bubbles; focus the first invalid field
    let focusPending = false;
    form.addEventListener('invalid', (e) => {
      e.preventDefault();
      syncAria(e.target);
      if (!focusPending) {
        focusPending = true;
        e.target.focus();
        setTimeout(() => { focusPending = false; });
      }
    }, true);
    form.addEventListener('reset', () => {
      setTimeout(() => {
        components.forEach((c) => c.setValue(getPath(data, c.name), { fromApi: true }));
        dirty = false;
        setButtons();
        updateVisibility();
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const button = buttons.find((b) => b.button === e.submitter) || buttons[0];
      components.forEach((c) => c.applyTransform?.());
      const invalid = components.filter((c) => !c.validate());
      form.querySelectorAll('input, select, textarea').forEach(syncAria);
      if (invalid.length) {
        invalid[0].controls[0].focus();
        button?.setStatus('');
        return;
      }
      const submitEndpoint = text(row['Data Submission Endpoint']);
      if (!signedIn) {
        button?.setStatus(inherited(top, 'Sign-in Message') || 'Sign in to save your changes.');
        return;
      }
      if (!submitEndpoint) return;

      let payload = clone(data);
      components.filter((c) => c.name && !c.readonly && !c.el.hidden)
        .forEach((c) => setPath(payload, c.name, c.getValue()));
      data = clone(payload);
      if (text(row['Submit Data Path'])) payload = getPath(payload, text(row['Submit Data Path']));
      if (text(row['Submit Data Name'])) payload = { [text(row['Submit Data Name'])]: payload };
      parseEqualsMap(row['Additional Payload Mapping']).forEach(({ key, value }) => {
        const v = resolveSource(value, data);
        if (v !== undefined) setPath(payload, key, v);
      });

      buttons.forEach((b) => { b.button.disabled = true; });
      try {
        const resp = await fetch(`${inherited(top, 'API Base')}${submitEndpoint}`, {
          method: text(row['Submit HTTP method']).toUpperCase() || 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken(top)}` },
          body: JSON.stringify(payload),
        });
        if (!resp.ok) {
          const err = await resp.json().catch(() => ({}));
          const mapped = parseEqualsMap(row['Error Map']).find(({ key }) => key === String(err?.errorCode));
          throw new Error(mapped?.value || '');
        }
        dirty = false;
        button?.setStatus(button.successTitle || 'Saved');
        if (text(row['Redirect URL'])) window.location.href = text(row['Redirect URL']);
        else if (isTrue(row['Refresh Page After Submit'])) window.location.reload();
        else if (isTrue(row['Clear Form After Submit'])) {
          data = {};
          components.forEach((c) => c.setValue(null));
        }
      } catch (err) {
        button?.setStatus(err.message || text(row['Default Error Message']) || 'Something went wrong. Please try again.', true);
      } finally {
        setButtons();
      }
    });
  }));

  /* signed-out / preview notice (once per block) */
  if (notice.dataset.mode) {
    const top = tops[0];
    notice.hidden = false;
    const p = document.createElement('p');
    p.textContent = inherited(top, 'Sign-in Message') || 'Sign in to view and update your details.';
    if (notice.dataset.mode === 'preview') {
      const strong = document.createElement('strong');
      strong.textContent = 'Preview — sample data. ';
      p.prepend(strong);
    }
    notice.append(p);
    lines(inherited(top, 'Sign-in URL')).slice(0, 1).forEach((url) => {
      const a = document.createElement('a');
      a.href = url;
      a.className = 'fc-signin';
      a.textContent = 'Sign in';
      notice.append(a);
    });
  }
}
