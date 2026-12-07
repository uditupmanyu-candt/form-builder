/*
 * Form Builder — live preview (runs inside an iframe of the builder, same origin).
 *
 * Renders the REAL form-container block from an unsaved workbook: the builder posts the
 * workbook, we hand it to the block as a blob: URL (the block just fetches its row-1 link),
 * so the preview needs no change to the block and always matches the site.
 * After rendering, each grid child is tagged with the builder's node key (the block places
 * children in `order` sequence, which the builder sends as `map`) so clicks select in the
 * builder and the selection is outlined here.
 *
 * Visitor data: the preview is ALWAYS a test persona ("Signed out" until the author picks one
 * in "Preview as"). It never calls the profile API and never uses the author's own sign-in;
 * the persona only comes from the builder page (same origin, our parent window).
 */
import decorate from '../../blocks/form-container/form-container.js';
import { loadCSS } from '../../scripts/aem.js';
import { usePreviewPersona } from '../../scripts/visitor/visitor.js';
import { sitePreviewOrigin, useContentSite } from './content.js';

usePreviewPersona('signed-out');

const ORIGIN = window.location.origin;
const cssReady = loadCSS('/blocks/form-container/form-container.css');
// the site's own look (fonts, colours, spacing): from the site the form belongs to
let siteCss = null;
let siteKey;
let drawn = false; // a form has been rendered (personas and data are cached from then on)
function useSite(site) {
  const key = JSON.stringify(site || null);
  // drawn already from another site: its personas and data are cached, so start again clean
  // (the builder sends the site again when this preview says it is ready)
  if (drawn && siteKey !== undefined && key !== siteKey) {
    window.location.reload();
    return;
  }
  siteKey = key;
  try { useContentSite(site); } catch { useContentSite(null); }
  const origin = sitePreviewOrigin(site);
  siteCss = Promise.all(['/styles/styles.css', '/styles/fonts.css']
    .map((f) => loadCSS(`${site ? origin : ''}${f}`).catch(() => {})));
}
const post = (msg) => window.parent.postMessage(msg, ORIGIN);

let renderId = 0;
let liveUrl = '';
let selected = '';
let lastRender = null; // re-rendered when the persona changes

/** The wizards in the preview (wizard.js API on each form), and where they are. */
const wizards = () => [...document.querySelectorAll('main .form-container.block form')]
  .flatMap((f) => f.fcWizards || []);
let stepsTimer;
function postSteps() {
  clearTimeout(stepsTimer);
  stepsTimer = setTimeout(() => post({ type: 'fb-steps', wizards: wizards().map((w) => w.info()) }), 50);
}

function markSelected() {
  document.querySelectorAll('.fb-selected').forEach((el) => el.classList.remove('fb-selected'));
  if (!selected) return;
  document.querySelectorAll('[data-fb-key]').forEach((el) => {
    if (el.dataset.fbKey === selected) el.classList.add('fb-selected');
  });
}

function tag(block, map) {
  Object.entries(map || {}).forEach(([containerId, keys]) => {
    const host = [...block.querySelectorAll('[data-container]')].find((el) => el.dataset.container === containerId);
    if (!host) return;
    host.dataset.fbKey = `form-container:${containerId}`;
    const grid = [...host.children].find((el) => el.classList.contains('fc-grid'));
    if (!grid) return;
    // the block marks each item with the order row that placed it; parts left out for the
    // visitor are not on the page, so counting positions would tag the wrong items
    const known = new Set(keys);
    [...grid.children].forEach((el, i) => {
      const own = el.dataset.fcItem;
      if (own && known.has(own)) el.dataset.fbKey = own;
      else if (!own && keys[i]) el.dataset.fbKey = keys[i];
    });
  });
}

/** Selecting a field that sits in another step shows that step. */
function showSelectedStep() {
  const el = document.querySelector('.fb-selected');
  if (!el) return;
  const step = el.closest('.fc-wizard-step') || (el.classList.contains('fc-wizard-step') ? el : null);
  if (!step) return;
  wizards().forEach((w) => w.showStep(el));
  postSteps();
}

async function render(msg) {
  const { workbook, map, selected: sel } = msg;
  lastRender = msg;
  drawn = true;
  renderId += 1;
  const id = renderId;
  selected = sel || '';
  await cssReady;
  if (!siteCss) useSite(null);
  await siteCss;
  const url = URL.createObjectURL(new Blob([JSON.stringify(workbook)], { type: 'application/json' }));
  const fresh = document.createElement('div');
  fresh.className = 'form-container block';
  fresh.dataset.blockName = 'form-container';
  const row = document.createElement('div');
  const cell = document.createElement('div');
  const link = document.createElement('a');
  link.href = url;
  cell.append(link);
  row.append(cell);
  fresh.append(row);
  try {
    await decorate(fresh);
  } catch (error) {
    post({ type: 'fb-error', message: String(error?.message || error) });
  }
  if (id !== renderId) { // a newer render started meanwhile
    URL.revokeObjectURL(url);
    return;
  }
  fresh.dataset.blockStatus = 'loaded';
  tag(fresh, map);
  const old = document.querySelector('main .form-container.block');
  const { scrollY } = window;
  old.replaceWith(fresh);
  window.scrollTo(0, scrollY);
  if (liveUrl) URL.revokeObjectURL(liveUrl);
  liveUrl = url;
  markSelected();
  showSelectedStep();
  addHandles(); // eslint-disable-line no-use-before-define -- Layout mode, below
  post({ type: 'fb-rendered' });
  postSteps();
}

window.addEventListener('message', (e) => {
  if (e.origin !== ORIGIN || e.source !== window.parent) return;
  const msg = e.data || {};
  if (msg.type === 'fb-content') useSite(msg.site || null);
  if (msg.type === 'fb-render') render(msg);
  if (msg.type === 'fb-select') {
    selected = msg.key || '';
    markSelected();
    // jump to the step only when the author picked it in the outline (not a click in the form)
    if (msg.scroll !== false) showSelectedStep();
    if (msg.scroll) document.querySelector('.fb-selected')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  if (msg.type === 'fb-show-hidden') document.body.classList.toggle('fb-show-hidden', !!msg.on);
  if (msg.type === 'fb-goto-step') {
    wizards().find((w) => w.info().id === msg.wizard)?.goTo(msg.index);
    postSteps();
  }
  if (msg.type === 'fb-show-all-steps') document.body.classList.toggle('fb-show-all-steps', !!msg.on);
  if (msg.type === 'fb-persona') {
    usePreviewPersona(typeof msg.name === 'string' ? msg.name : '');
    if (lastRender) render(lastRender);
  }
});

// Back / Next / answers in the preview move the wizard: keep the builder's switcher in step
document.addEventListener('input', postSteps);
document.addEventListener('click', postSteps);

// clicking anything in the form selects it in the builder; links never navigate the preview
document.addEventListener('click', (e) => {
  if (e.target.closest('a[href]')) e.preventDefault();
  const el = e.target.closest('[data-fb-key]');
  if (el) post({ type: 'fb-select', key: el.dataset.fbKey });
}, true);

/* ---- Layout mode (AEM layout mode): drag items to move them, drag edges to resize ----
 * The builder switches it on with { type: 'fb-layout', on, device }. Each item in a grid gets a
 * left handle (space before it = move left / right) and a right handle (width), snapping to the
 * grid's columns; dragging the item itself moves it before / after another item or into a
 * section. Nothing changes here: the builder updates the workbook and re-renders. */
let layoutOn = false;
const LAYOUT_ITEM = '.fc-grid > [data-fb-key]';

function gridGeometry(grid) {
  const cs = getComputedStyle(grid);
  const cols = cs.gridTemplateColumns.split(' ').filter(Boolean).length || 12;
  const gap = Number.parseFloat(cs.columnGap) || 0;
  const box = grid.getBoundingClientRect();
  const col = (box.width - gap * (cols - 1)) / cols;
  return {
    cols, gap, left: box.left, col, step: col + gap,
  };
}

/** Where an item sits now: { start (0-based column), width (columns) }. */
function placement(el, g) {
  const r = el.getBoundingClientRect();
  return {
    start: Math.max(0, Math.round((r.left - g.left) / g.step)),
    width: Math.max(1, Math.round((r.width + g.gap) / g.step)),
  };
}

function addHandles() {
  document.querySelectorAll('.fb-handle').forEach((h) => h.remove());
  if (!layoutOn) return;
  document.querySelectorAll(LAYOUT_ITEM).forEach((el) => {
    ['left', 'right'].forEach((side) => {
      const h = document.createElement('span');
      h.className = `fb-handle fb-handle-${side}`;
      h.dataset.side = side;
      h.title = side === 'left' ? 'Drag to move left or right' : 'Drag to make narrower or wider';
      el.append(h);
    });
  });
}

function setLayoutMode(on, device) {
  layoutOn = !!on;
  document.body.classList.toggle('fb-layout', layoutOn);
  document.body.dataset.device = device || '';
  addHandles();
}

let drag = null;
const indicator = document.createElement('div');
indicator.className = 'fb-drop-indicator';

function dropTarget(x, y, el) {
  const hit = document.elementsFromPoint(x, y)
    .find((n) => n.matches?.('[data-fb-key]') && n !== el && !el.contains(n) && n.closest('.form-container'));
  if (!hit) return null;
  const r = hit.getBoundingClientRect();
  const isSection = hit.classList.contains('fc-section');
  // a section: its top / bottom edge = before / after it, its inside = into it
  if (isSection) {
    const t = (y - r.top) / r.height;
    if (t > 0.15 && t < 0.85) return { el: hit, zone: 'into', r };
    return { el: hit, zone: t <= 0.15 ? 'before' : 'after', r };
  }
  return { el: hit, zone: x < r.left + r.width / 2 ? 'before' : 'after', r };
}

function showIndicator(t) {
  if (!t) { indicator.remove(); return; }
  const s = indicator.style;
  if (t.zone === 'into') {
    Object.assign(s, {
      left: `${t.r.left}px`, top: `${t.r.top}px`, width: `${t.r.width}px`, height: `${t.r.height}px`,
    });
    indicator.className = 'fb-drop-indicator is-into';
  } else {
    const x = t.zone === 'before' ? t.r.left - 4 : t.r.right + 2;
    Object.assign(s, {
      left: `${x}px`, top: `${t.r.top}px`, width: '3px', height: `${t.r.height}px`,
    });
    indicator.className = 'fb-drop-indicator';
  }
  if (!indicator.isConnected) document.body.append(indicator);
}

document.addEventListener('pointerdown', (e) => {
  if (!layoutOn || e.button !== 0) return;
  const el = e.target.closest(LAYOUT_ITEM);
  if (!el) return;
  e.preventDefault();
  const g = gridGeometry(el.parentElement);
  drag = {
    el, side: e.target.dataset?.side || '', x0: e.clientX, y0: e.clientY, g, from: placement(el, g), moved: false,
  };
  el.setPointerCapture?.(e.pointerId);
  post({ type: 'fb-select', key: el.dataset.fbKey });
}, true);

document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const {
    el, side, g, from,
  } = drag;
  if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4) return;
  drag.moved = true;
  if (side === 'right') { // width: the right edge follows the pointer, snapped to columns
    const w = Math.round((e.clientX - (g.left + from.start * g.step) + g.gap) / g.step);
    drag.width = Math.max(1, Math.min(w, g.cols - from.start));
    el.style.gridColumn = `${from.start + 1} / span ${drag.width}`;
    el.dataset.fbSize = `${drag.width} / ${g.cols}`;
  } else if (side === 'left') { // move left / right: the item keeps its width
    const start = Math.round((e.clientX - drag.x0) / g.step) + from.start;
    drag.offset = Math.max(0, Math.min(start, g.cols - from.width));
    el.style.gridColumn = `${drag.offset + 1} / span ${from.width}`;
    el.dataset.fbSize = `starts at ${drag.offset + 1}`;
  } else { // move: show where it would go
    el.classList.add('fb-dragging');
    drag.target = dropTarget(e.clientX, e.clientY, el);
    showIndicator(drag.target);
  }
}, true);

function endDrag(cancel) {
  if (!drag) return;
  const {
    el, side, moved, target,
  } = drag;
  el.classList.remove('fb-dragging');
  delete el.dataset.fbSize;
  showIndicator(null);
  const key = el.dataset.fbKey;
  if (!cancel && moved) {
    if (side === 'right' && drag.width) post({ type: 'fb-layout-set', key, width: drag.width });
    else if (side === 'left' && drag.offset !== undefined) post({ type: 'fb-layout-set', key, offset: drag.offset });
    else if (!side && target) {
      post({
        type: 'fb-layout-move', key, target: target.el.dataset.fbKey, zone: target.zone,
      });
    }
  }
  if (cancel || !moved) el.style.gridColumn = '';
  drag = null;
}
document.addEventListener('pointerup', () => endDrag(false), true);
document.addEventListener('pointercancel', () => endDrag(true), true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') endDrag(true); });

window.addEventListener('message', (e) => {
  if (e.origin !== ORIGIN || e.source !== window.parent) return;
  if (e.data?.type === 'fb-layout') setLayoutMode(e.data.on, e.data.device);
});

post({ type: 'fb-ready' });
