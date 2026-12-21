/*
 * form-container pop-up — show a form in the page (default) or as a pop-up, set on the form row:
 *   Open As ................. (blank) in the page | popup
 *   Popup Button Label ...... the button that opens it (blank = the form's title; `-` = no button,
 *                             e.g. when only links open it)
 *   Popup Link .............. a name: any link to `#<name>` on the page opens it (`#quiz`), and so
 *                             does opening the page with that hash
 *   Open Automatically ...... true: opens once when the page loads
 * The pop-up is a modal <dialog>: the page behind is inert, Escape / × / a click outside closes it,
 * and focus goes back to what opened it. In the Form Builder preview it is shown in place instead
 * (it never takes focus from the author).
 */
import { isTrue, text } from './form-utils.js';
import { msg } from './messages.js';

export const isPopup = (row) => /^pop-?up$/i.test(text(row?.['Open As']));

const linkName = (row) => text(row?.['Popup Link']).replace(/^#/, '').trim();

/**
 * Move the block's content into a pop-up.
 * @param {HTMLElement} block the decorated form-container block
 * @param {object} row the (first) form row
 * @param {{ inline?: boolean }} [options] inline: the builder preview (shown in place)
 */
export default function setupPopup(block, row, { inline = false } = {}) {
  const content = [...block.children];
  const title = text(row.Title) || text(row['Aria Label']) || msg('popup-title');
  const label = text(row['Popup Button Label']);
  const link = linkName(row);
  block.classList.add('fc-has-popup');

  if (inline) {
    const note = document.createElement('p');
    note.className = 'fc-popup-note';
    const how = [label !== '-' ? msg('popup-from-button', { label: label || title }) : '', link ? msg('popup-from-link', { link }) : '',
      isTrue(row['Open Automatically']) ? msg('popup-from-load') : ''].filter(Boolean).join(', ');
    note.textContent = msg('popup-preview', { from: how ? msg('popup-from', { how }) : '' });
    const card = document.createElement('div');
    card.className = 'fc-popup fc-popup-inline';
    card.append(...content);
    block.append(note, card);
    return;
  }

  const id = `fc-popup-${text(row.ID) || 'form'}`;
  const dialog = document.createElement('dialog');
  dialog.className = 'fc-popup';
  dialog.id = id;
  dialog.setAttribute('aria-label', title);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'fc-popup-close';
  close.setAttribute('aria-label', msg('popup-close', { title }));
  close.textContent = '×';
  close.addEventListener('click', () => dialog.close());
  dialog.append(close, ...content);
  // a click on the backdrop (outside the card) closes it
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  let opener = null;
  const open = (from) => {
    if (dialog.open) return;
    opener = from || document.activeElement;
    dialog.showModal();
  };
  dialog.addEventListener('close', () => {
    if (link && window.location.hash === `#${link}`) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    if (opener && document.contains(opener)) opener.focus();
  });

  if (label !== '-') {
    const launch = document.createElement('button');
    launch.type = 'button';
    launch.className = 'fc-popup-launch';
    launch.textContent = label || title;
    launch.setAttribute('aria-haspopup', 'dialog');
    launch.setAttribute('aria-controls', id);
    launch.addEventListener('click', () => open(launch));
    block.append(launch);
  }
  block.append(dialog);

  if (link) {
    document.addEventListener('click', (e) => {
      const a = e.target.closest?.(`a[href="#${CSS.escape(link)}"]`);
      if (!a) return;
      e.preventDefault();
      open(a);
    });
    window.addEventListener('hashchange', () => { if (window.location.hash === `#${link}`) open(); });
  }
  if ((link && window.location.hash === `#${link}`) || isTrue(row['Open Automatically'])) open();
}
