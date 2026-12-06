/*
 * Form demo page: /tools/form-builder/demo.html?form=<starter id>[&as=<persona>]
 *
 * Shows one of the built-in starter forms (tools/form-builder/starters/*.json) in a real site
 * page — header, footer, site styles and the form-container block — without any content in
 * Document Authoring. Only the ids listed below can be shown (never a URL from the address bar).
 * Test personas: `&as=<persona>` (preview hosts and Form Builder pages only; `as=off` clears it).
 */
import { BUILT_IN_STARTERS } from './config.js';
import { loadPersonas } from '../../scripts/visitor/visitor.js';

const DEMOS = BUILT_IN_STARTERS.filter((s) => s.id !== 'blank');
// every test persona: the built-in ones plus the site settings sheet's personas tab
const PERSONAS = Object.entries(await loadPersonas()).map(([id, p]) => [id, p.label || id]);

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  });
  node.append(...kids);
  return node;
}

const params = new URLSearchParams(window.location.search);
const demo = DEMOS.find((d) => d.id === params.get('form')) || DEMOS.find((d) => d.id === 'usta-quiz');
const persona = params.get('as') || '';
const link = (form, as) => {
  const p = new URLSearchParams({ form });
  if (as) p.set('as', as);
  return `?${p}`;
};

document.title = `${demo.label} · form demo`;
const src = `/tools/form-builder/starters/${demo.id}.json`;
const block = el('div', { class: 'form-container' }, el('div', {}, el('div', {}, el('a', { href: src }, src))));
const personas = el('nav', { class: 'demo-personas', 'aria-label': 'Preview as' }, el('p', {}, 'Preview as: ', ...PERSONAS.flatMap(([id, label], i) => [
  i ? ' · ' : '',
  id === (persona || 'signed-out') ? el('strong', { 'aria-current': 'true' }, label) : el('a', { href: link(demo.id, id) }, label),
])));
const others = el('p', {}, 'Other demos: ', ...DEMOS.filter((d) => d.id !== demo.id).flatMap((d, i) => [
  i ? ' · ' : '',
  el('a', { href: link(d.id, persona) }, d.label),
]));
// a pop-up form: show how a page link opens it too
const formRow = await fetch(src).then((r) => r.json()).then((wb) => wb['form-container']?.data?.[0]).catch(() => null);
const popupLink = /^pop-?up$/i.test(String(formRow?.['Open As'] || '').trim())
  ? String(formRow?.['Popup Link'] || '').replace(/^#/, '').trim() : '';
const linkDemo = popupLink ? el('p', {}, 'This form opens as a pop-up. Any link to ', el('code', {}, `#${popupLink}`), ' opens it too, for example: ', el('a', { href: `#${popupLink}` }, 'open it from a link'), '.') : '';
document.querySelector('main').append(el(
  'div',
  {},
  el('h1', {}, demo.label),
  el('p', {}, demo.description),
  personas,
  linkDemo,
  block,
  others,
));

// the site's own page loading (decorates sections and blocks, loads header and footer)
import('../../scripts/scripts.js');
