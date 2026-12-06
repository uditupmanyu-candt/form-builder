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

usePreviewPersona('signed-out');

const ORIGIN = window.location.origin;
const cssReady = loadCSS('/blocks/form-container/form-container.css');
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
    [...grid.children].forEach((el, i) => { if (keys[i]) el.dataset.fbKey = keys[i]; });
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
  showSelectedStep();
  post({ type: 'fb-rendered' });
  postSteps();
}

window.addEventListener('message', (e) => {
  if (e.origin !== ORIGIN || e.source !== window.parent) return;
  const msg = e.data || {};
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

post({ type: 'fb-ready' });
