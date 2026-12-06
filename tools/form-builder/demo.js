/*
 * Form demo page: /tools/form-builder/demo.html?form=<starter id>[&as=<persona>]
 *
 * Shows one of the built-in starter forms (tools/form-builder/starters/*.json) in a real site
 * page — header, footer, site styles and the form-container block — without any content in
 * Document Authoring. Only the ids listed below can be shown (never a URL from the address bar).
 * Test personas: `&as=<persona>` (preview hosts and Form Builder pages only; `as=off` clears it).
 */
import { BUILT_IN_STARTERS } from './config.js';

const DEMOS = BUILT_IN_STARTERS.filter((s) => s.id !== 'blank');
const PERSONAS = [
  ['signed-out', 'Signed out'], ['no-membership', 'Signed in, no membership'], ['baseline', 'Baseline member'],
  ['pro', 'Pro member'], ['pro-plus', 'Pro Plus member'], ['school-partner', 'School partner'],
  ['under-18', 'Under 18'],
];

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
const personas = el('p', {}, 'Preview as: ', ...PERSONAS.flatMap(([id, label], i) => [
  i ? ' · ' : '',
  id === (persona || 'signed-out') ? el('strong', {}, label) : el('a', { href: link(demo.id, id) }, label),
]));
const others = el('p', {}, 'Other demos: ', ...DEMOS.filter((d) => d.id !== demo.id).flatMap((d, i) => [
  i ? ' · ' : '',
  el('a', { href: link(d.id, persona) }, d.label),
]));
document.querySelector('main').append(el(
  'div',
  {},
  el('h1', {}, demo.label),
  el('p', {}, demo.description),
  personas,
  block,
  others,
));

// the site's own page loading (decorates sections and blocks, loads header and footer)
import('../../scripts/scripts.js');
