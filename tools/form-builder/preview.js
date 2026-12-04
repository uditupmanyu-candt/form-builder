/*
 * Form Builder — live preview (runs inside an iframe of the builder, same origin).
 *
 * Renders the REAL form-container block from an unsaved workbook: the builder posts the
 * workbook, we hand it to the block as a blob: URL (the block just fetches its row-1 link),
 * so the preview needs no change to the block and always matches the site.
 * After rendering, each grid child is tagged with the builder's node key (the block places
 * children in `order` sequence, which the builder sends as `map`) so clicks select in the
 * builder and the selection is outlined here.
 */
import decorate from '../../blocks/form-container/form-container.js';
import { loadCSS } from '../../scripts/aem.js';

const ORIGIN = window.location.origin;
const cssReady = loadCSS('/blocks/form-container/form-container.css');
const post = (msg) => window.parent.postMessage(msg, ORIGIN);

let renderId = 0;
let liveUrl = '';
let selected = '';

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
    [...grid.children].forEach((el, i) => { if (keys[i]) el.dataset.fbKey = keys[i]; });
  });
}

async function render({ workbook, map, selected: sel }) {
  renderId += 1;
  const id = renderId;
  selected = sel || '';
  await cssReady;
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
  post({ type: 'fb-rendered' });
}

window.addEventListener('message', (e) => {
  if (e.origin !== ORIGIN || e.source !== window.parent) return;
  const msg = e.data || {};
  if (msg.type === 'fb-render') render(msg);
  if (msg.type === 'fb-select') {
    selected = msg.key || '';
    markSelected();
    if (msg.scroll) document.querySelector('.fb-selected')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  if (msg.type === 'fb-show-hidden') document.body.classList.toggle('fb-show-hidden', !!msg.on);
});

// clicking anything in the form selects it in the builder; links never navigate the preview
document.addEventListener('click', (e) => {
  if (e.target.closest('a[href]')) e.preventDefault();
  const el = e.target.closest('[data-fb-key]');
  if (el) post({ type: 'fb-select', key: el.dataset.fbKey });
}, true);

post({ type: 'fb-ready' });
