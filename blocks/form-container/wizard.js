/*
 * form-container wizard — a section (or a whole form) with `Display` = `wizard` shows its child
 * sections one at a time as steps, in `order` sequence.
 *
 * Wizard row columns: Progress (counter | dots | bar | counter-dots | none; counter-dots = the
 * ustacoaching.com layout: "QUESTION 1 / 3" on top, dots between Back and Next),
 * Step Label (counter word,
 * default "Step"), Back Label, Next Label, Step Error Message (shown on Next when a field in the
 * step needs attention), Hide Next Until Answered (true: Next appears once the step has an
 * answer), Remember Progress (true: the step and answers survive a reload, browser session only).
 * Step row column: Step Type = step | result. A result step is a closing screen: not counted,
 * shown after a successful save; a `#wizard-start` link on it starts again. With several, the
 * first one whose "Show when" rule holds is shown (e.g. one result per answer or visitor).
 *
 * - Next checks only the current step; Back keeps answers.
 * - Steps hidden by a "Show when" rule are skipped (not counted, checked or sent); steps left
 *   out for the visitor are not on the page at all.
 * - Fields placed in the wizard itself (not in a step) are always shown; buttons placed there
 *   appear on the last step, in place of Next.
 * - Inactive steps get `fc-step-inactive` + `inert`; the `hidden` attribute stays reserved for
 *   "Show when" rules, so the two never fight.
 * - Focus moves to the step heading on Back / Next, and the change is announced.
 */
import { isTrue, text } from './form-utils.js';
import { msg } from './messages.js';

const visible = (el) => !el.hidden;

/**
 * @param {object} o
 * @param {object} o.container   the wizard container ({ id, row, el, grid })
 * @param {object[]} o.components the form's components
 *   ({ el, controls, name, kind, validate, getValue, setValue })
 * @param {Function} o.syncAria  keeps aria-invalid in step with the field state
 * @param {Function} o.onStep    called with { index, count, el } after a step is shown
 * @returns {{ refresh: Function, done: Function, showStep: Function, info: Function }|null}
 */
export default function createWizard({
  container, components, syncAria, onStep = () => {},
}) {
  const { row, el, grid } = container;
  const all = [...grid.children].filter((c) => c.classList.contains('fc-section'));
  if (!all.length) return null;
  const isResult = (s) => /^result$/i.test(text(s.dataset.stepType));
  const steps = all.filter((s) => !isResult(s));
  const results = all.filter(isResult);
  const labels = {
    step: text(row['Step Label']) || msg('wizard-step'),
    back: text(row['Back Label']) || msg('wizard-back'),
    next: text(row['Next Label']) || msg('wizard-next'),
  };
  const progressMode = (text(row.Progress) || 'counter').toLowerCase();
  const hideNext = isTrue(row['Hide Next Until Answered']);
  const remember = isTrue(row['Remember Progress']);
  const storageKey = `fc-wizard:${window.location.pathname}:${container.id}`;

  el.classList.add('fc-wizard');
  all.forEach((s, i) => {
    s.classList.add('fc-wizard-step');
    s.dataset.step = String(i);
    const heading = s.querySelector(':scope > .fc-title');
    (heading || s).tabIndex = -1;
  });

  /* progress, live region, navigation */
  const progress = document.createElement('div');
  progress.className = `fc-wizard-progress fc-progress-${progressMode}`;
  if (progressMode === 'none') progress.hidden = true;
  const live = document.createElement('p');
  live.className = 'fc-visually-hidden';
  live.setAttribute('aria-live', 'polite');
  const stepError = document.createElement('p');
  stepError.className = 'fc-step-error';
  stepError.setAttribute('role', 'alert');
  const nav = document.createElement('div');
  nav.className = 'fc-wizard-nav';
  const button = (label, cls) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `fc-wizard-button ${cls}`;
    b.textContent = label;
    return b;
  };
  const back = button(labels.back, 'fc-wizard-back');
  const next = button(labels.next, 'fc-wizard-next');
  // counter-dots: the dots sit in the navigation, between Back and Next (as on ustacoaching.com)
  const navDots = document.createElement('ol');
  navDots.className = 'fc-wizard-dots fc-wizard-nav-dots';
  navDots.setAttribute('aria-hidden', 'true');
  navDots.hidden = progressMode !== 'counter-dots';
  // buttons placed in the wizard itself (not in a step) are its last-step actions
  const finals = [...grid.children].filter((c) => !c.classList.contains('fc-section')
    && components.some((comp) => comp.el === c && comp.kind === 'form-button'));
  nav.append(back, navDots, next, ...finals);
  grid.before(progress);
  grid.after(stepError, nav, live);

  let current = steps[0];
  let finished = false;

  const available = () => steps.filter(visible);
  const componentsIn = (step) => components.filter((c) => step.contains(c.el) && !c.el.hidden);
  const answered = (step) => componentsIn(step).some((c) => {
    const v = c.getValue?.();
    return Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && v !== '';
  });

  function save() {
    if (!remember) return;
    try {
      const values = {};
      components.filter((c) => c.name && el.contains(c.el))
        .forEach((c) => { values[c.name] = c.getValue(); });
      const entry = { step: Number(current?.dataset.step), values };
      sessionStorage.setItem(storageKey, JSON.stringify(entry));
    } catch { /* storage blocked: progress is simply not kept */ }
  }

  const dotsFor = (into, list, index) => {
    into.textContent = '';
    list.forEach((s, i) => {
      const dot = document.createElement('li');
      if (i < index) dot.className = 'is-done';
      if (i === index) dot.className = 'is-current';
      into.append(dot);
    });
  };

  function drawProgress(list, index) {
    progress.textContent = '';
    if (progressMode === 'none' || finished) return;
    const counter = document.createElement('p');
    counter.className = 'fc-wizard-counter';
    counter.textContent = msg('wizard-counter', { step: labels.step, n: index + 1, total: list.length });
    if (progressMode === 'counter-dots') {
      counter.textContent = msg('wizard-counter-short', { step: labels.step, n: index + 1, total: list.length });
      counter.setAttribute('aria-label', msg('wizard-counter', { step: labels.step, n: index + 1, total: list.length }));
      progress.append(counter);
      dotsFor(navDots, list, index);
    } else if (progressMode === 'dots') {
      const dots = document.createElement('ol');
      dots.className = 'fc-wizard-dots';
      dots.setAttribute('aria-hidden', 'true');
      list.forEach((s, i) => {
        const dot = document.createElement('li');
        if (i < index) dot.className = 'is-done';
        if (i === index) dot.className = 'is-current';
        dots.append(dot);
      });
      counter.classList.add('fc-visually-hidden');
      progress.append(dots, counter);
    } else if (progressMode === 'bar') {
      const bar = document.createElement('div');
      bar.className = 'fc-wizard-bar';
      bar.setAttribute('aria-hidden', 'true');
      bar.style.setProperty('--fc-progress', `${((index + 1) / list.length) * 100}%`);
      progress.append(counter, bar);
    } else progress.append(counter);
  }

  /** Show a step; `focus` = move focus to its heading (user navigation). */
  function show(step, { focus = false } = {}) {
    const list = available();
    const target = list.includes(step) ? step : list[0];
    if (!target) return;
    current = target;
    finished = false;
    all.forEach((s) => {
      const on = s === current;
      s.classList.toggle('fc-step-inactive', !on);
      s.inert = !on;
    });
    const index = list.indexOf(current);
    const last = index === list.length - 1;
    back.hidden = index === 0;
    next.hidden = last || (hideNext && !answered(current));
    finals.forEach((f) => f.classList.toggle('fc-wizard-wait', !last));
    nav.hidden = false;
    stepError.textContent = '';
    drawProgress(list, index);
    if (focus) {
      (current.querySelector(':scope > .fc-title') || current).focus();
      const title = text(current.querySelector(':scope > .fc-title')?.textContent);
      live.textContent = `${msg('wizard-counter', { step: labels.step, n: index + 1, total: list.length })}${title ? `: ${title}` : ''}`;
    }
    save();
    onStep({ index, count: list.length, el: current });
  }

  async function go(delta) {
    const list = available();
    const index = list.indexOf(current);
    if (delta > 0) {
      const fields = componentsIn(current);
      // asynchronous brand checks of this step finish first (validators.js)
      if (fields.some((c) => c.validateAsync)) {
        await Promise.all(fields.map((c) => c.validateAsync?.()));
      }
      const invalid = fields.filter((c) => !c.validate());
      current.querySelectorAll('input, select, textarea').forEach(syncAria);
      if (invalid.length) {
        stepError.textContent = text(row['Step Error Message']);
        invalid[0].controls[0]?.focus();
        return;
      }
    }
    const to = list[Math.min(Math.max(index + delta, 0), list.length - 1)];
    if (to && to !== current) show(to, { focus: true });
  }

  back.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  el.addEventListener('input', () => {
    if (hideNext && !finished) {
      const list = available();
      next.hidden = list.indexOf(current) === list.length - 1 || !answered(current);
    }
    save();
  });
  // the browser's own check on submit found a problem in another step: go there
  el.closest('form')?.addEventListener('invalid', (e) => {
    const step = all.find((s) => s.contains(e.target));
    if (step && step !== current && !finished) {
      show(step);
      e.target.focus();
    }
  }, true);
  el.addEventListener('click', (e) => {
    const link = e.target.closest('a[href="#wizard-start"]');
    if (!link) return;
    e.preventDefault();
    show(available()[0], { focus: true });
  });

  // a reload keeps the step and answers (Remember Progress, browser session only)
  if (remember) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
      if (saved) {
        components.filter((c) => c.name && el.contains(c.el) && c.name in (saved.values || {}))
          .forEach((c) => c.setValue(saved.values[c.name]));
        current = steps[saved.step] || steps[0];
      }
    } catch { /* ignore a broken entry */ }
  }
  results.forEach((r) => { r.classList.add('fc-step-inactive'); r.inert = true; });
  show(current);

  return {
    /** Rules changed which steps are available: stay on the current step if it still is. */
    refresh() {
      if (finished) return;
      show(visible(current) ? current : available()[0]);
    },
    /** Saved: show the closing screen (if any) and forget the remembered progress. */
    done() {
      try { sessionStorage.removeItem(storageKey); } catch { /* ignore */ }
      const result = results.find(visible); // the first closing screen whose rule holds
      if (!result) return;
      finished = true;
      all.forEach((s) => {
        const on = s === result;
        s.classList.toggle('fc-step-inactive', !on);
        s.inert = !on;
      });
      nav.hidden = true;
      progress.textContent = '';
      (result.querySelector(':scope > .fc-title') || result).focus();
    },
    /** Builder preview: jump to the step that contains `node` (or a step element). */
    showStep(node) {
      const step = all.find((s) => s === node || s.contains(node));
      if (step && !isResult(step)) show(step);
      else if (step) this.done();
    },
    /** Builder preview: where the wizard is. */
    info() {
      const list = available();
      return {
        id: container.id,
        index: finished ? -1 : list.indexOf(current),
        count: list.length,
        titles: list.map((s) => text(s.querySelector(':scope > .fc-title')?.textContent)),
        hasResult: results.some(visible),
      };
    },
    /** Builder preview: go to the n-th available step. */
    goTo(index) {
      const list = available();
      if (index === -1) this.done();
      else if (list[index]) show(list[index]);
    },
  };
}
