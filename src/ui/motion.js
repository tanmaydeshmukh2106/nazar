const instances = new WeakMap();

const MOTION_CSS = `
.seg { position: relative; }
.seg-pill {
  position: absolute;
  left: 0;
  top: 3px;
  bottom: 3px;
  z-index: 0;
  display: block;
  width: 0;
  border-radius: 6px;
  background: var(--text);
  pointer-events: none;
  transform: translateX(0);
  transition: transform 220ms cubic-bezier(.2, .8, .2, 1), width 220ms cubic-bezier(.2, .8, .2, 1);
}
.seg-pill[hidden] { display: none; }
.seg button { position: relative; z-index: 1; }
.seg button.on { background: transparent; }
@media (prefers-reduced-motion: reduce) {
  .seg-pill { transition: none; }
}
button[data-hold] { position: relative; isolation: isolate; overflow: hidden; }
button[data-hold]::before {
  position: absolute;
  inset: 0;
  z-index: -1;
  content: "";
  background: var(--text-3);
  opacity: .35;
  transform: scaleX(0);
  transform-origin: left;
}
button[data-hold].hold-active::before {
  transform: scaleX(1);
  transition: transform var(--hold-duration) linear;
}
button[data-hold].hold-return::before {
  transform: scaleX(0);
  transition: transform 200ms linear;
}
button[data-hold].danger::before { background: var(--escalate); }
@media (prefers-reduced-motion: reduce) {
  button[data-hold].hold-active::before { transition: transform var(--hold-duration) linear !important; }
  button[data-hold].hold-return::before { transition: transform 200ms linear !important; }
}
@keyframes nz-squash {
  40% { scale: 1.35 .8; }
  100% { scale: 1 1; }
}
.toggle input.squash::after { animation: nz-squash 280ms cubic-bezier(.3, 1.4, .5, 1); }
@media (prefers-reduced-motion: reduce) {
  .toggle input.squash::after { animation: none; }
}
`;

export class HoldTimer {
  constructor(duration) {
    if (!Number.isFinite(duration) || duration <= 0) throw new RangeError('Hold duration must be a positive number');
    this.duration = duration;
    this.startedAt = null;
    this.releasedAt = null;
    this.completed = false;
  }

  start(now) {
    if (!Number.isFinite(now)) throw new TypeError('Hold start time must be a finite number');
    this.startedAt = now;
    this.releasedAt = null;
    this.completed = false;
    return this;
  }

  release(now) {
    if (!Number.isFinite(now)) throw new TypeError('Hold release time must be a finite number');
    if (this.startedAt === null) return false;
    if (this.releasedAt !== null) return this.completed;
    this.completed = this.done(now);
    this.releasedAt = now;
    return this.completed;
  }

  progress(now) {
    if (!Number.isFinite(now)) throw new TypeError('Hold progress time must be a finite number');
    if (this.startedAt === null) return 0;
    const end = this.releasedAt ?? now;
    return Math.max(0, Math.min(1, (end - this.startedAt) / this.duration));
  }

  done(now) {
    if (!Number.isFinite(now)) throw new TypeError('Hold completion time must be a finite number');
    if (this.completed) return true;
    return this.startedAt !== null && this.releasedAt === null && this.progress(now) >= 1;
  }
}

function elements(root, selector) {
  const found = [...root.querySelectorAll(selector)];
  if (root.nodeType === 1 && root.matches(selector)) found.unshift(root);
  return found;
}

export function enhance(root = document) {
  const existing = instances.get(root);
  if (existing) return existing;

  const doc = root.ownerDocument || root;
  const body = root.body || root;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(MOTION_CSS);
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];

  const segments = new Map();
  const holdButtons = new Map();
  const holdStates = new WeakMap();
  const activeHolds = new Set();
  const passedClicks = new WeakSet();
  const returnTransitions = new Set();
  const toggleTimers = new Map();
  const view = doc.defaultView;
  const resizeObserver = new ResizeObserver(entries => {
    for (const { target } of entries) {
      const seg = target.matches('.seg') ? target : target.closest('.seg');
      if (seg) updateSegment(seg);
    }
  });

  function updateSegment(seg) {
    const state = segments.get(seg);
    if (!state) return;
    const chosen = [...seg.children].find(child => child.matches('button.on'));
    if (!chosen) {
      state.pill.hidden = true;
      return;
    }
    state.pill.hidden = false;
    state.pill.style.width = `${chosen.offsetWidth}px`;
    state.pill.style.transform = `translateX(${chosen.offsetLeft}px)`;
  }

  function ensureSegment(seg) {
    let state = segments.get(seg);
    if (!state) {
      const pill = doc.createElement('span');
      pill.className = 'seg-pill';
      pill.setAttribute('aria-hidden', 'true');
      seg.insertBefore(pill, seg.firstChild);
      state = { pill, observed: new Set() };
      segments.set(seg, state);
      resizeObserver.observe(seg);
    }
    for (const button of seg.querySelectorAll(':scope > button')) {
      if (!state.observed.has(button)) {
        state.observed.add(button);
        resizeObserver.observe(button);
      }
    }
    updateSegment(seg);
  }

  function prepareHold(button) {
    if (holdButtons.has(button)) return;
    const duration = Number(button.dataset.hold);
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new RangeError(`Invalid hold duration: ${button.dataset.hold}`);
    }
    const description = button.getAttribute('aria-description');
    holdButtons.set(button, {
      duration,
      description,
      holdDuration: button.style.getPropertyValue('--hold-duration'),
      holdDurationPriority: button.style.getPropertyPriority('--hold-duration'),
    });
    const instruction = 'Press and hold';
    if (!description?.includes(instruction)) {
      button.setAttribute('aria-description', description ? `${description} ${instruction}` : instruction);
    }
  }

  function buttonFrom(target) {
    const button = target?.closest?.('button[data-hold]');
    if (!button || (root !== doc && !root.contains(button))) return null;
    return button;
  }

  function startHold(button, input) {
    if (button.disabled || holdStates.get(button)?.active) return;
    prepareHold(button);
    const metadata = holdButtons.get(button);
    const timer = new HoldTimer(metadata.duration).start(view.performance.now());
    const state = {
      button,
      timer,
      input,
      active: true,
      completed: false,
      label: button.textContent,
      timeout: null,
    };
    holdStates.set(button, state);
    activeHolds.add(state);
    button.textContent = button.dataset.holdLabel || 'Keep holding';
    button.style.setProperty('--hold-duration', `${metadata.duration}ms`);
    button.classList.remove('hold-return');
    button.classList.add('hold-active');
    state.timeout = setTimeout(() => completeHold(state), metadata.duration);
  }

  function completeHold(state) {
    if (!state.active || state.completed) return;
    const now = view.performance.now();
    if (!state.timer.done(now)) {
      state.timeout = setTimeout(() => completeHold(state), Math.max(1, state.timer.duration * (1 - state.timer.progress(now))));
      return;
    }
    state.timer.release(now);
    state.completed = true;
    view.navigator.vibrate?.(30);
    passedClicks.add(state.button);
    state.button.dispatchEvent(new view.MouseEvent('click', { bubbles: true }));
  }

  function releaseHold(state, now = view.performance.now()) {
    if (!state.active) return;
    const completed = state.timer.release(now);
    if (completed) completeHold(state);
    state.active = false;
    activeHolds.delete(state);
    clearTimeout(state.timeout);
    state.button.classList.remove('hold-active');
    state.button.classList.add('hold-return');
    state.button.textContent = state.label;
    const metadata = holdButtons.get(state.button);
    if (metadata.holdDuration) {
      state.button.style.setProperty('--hold-duration', metadata.holdDuration, metadata.holdDurationPriority);
    } else {
      state.button.style.removeProperty('--hold-duration');
    }
    const transition = { button: state.button, timeout: setTimeout(() => {
      state.button.classList.remove('hold-return');
      returnTransitions.delete(transition);
    }, 200) };
    returnTransitions.add(transition);
  }

  function onPointerDown(event) {
    if (event.button !== 0 || !event.isPrimary) return;
    const button = buttonFrom(event.target);
    if (button) startHold(button, { type: 'pointer', id: event.pointerId });
  }

  function onPointerEnd(event) {
    for (const state of activeHolds) {
      if (state.input.type === 'pointer' && state.input.id === event.pointerId) releaseHold(state);
    }
  }

  function onKeyDown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const button = buttonFrom(event.target);
    if (!button) return;
    event.preventDefault();
    if (event.repeat) return;
    startHold(button, { type: 'keyboard', key: event.key });
  }

  function onKeyUp(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    for (const state of activeHolds) {
      if (state.input.type === 'keyboard' && state.input.key === event.key) releaseHold(state);
    }
  }

  function onWindowBlur() {
    for (const state of activeHolds) releaseHold(state);
  }

  function onToggleChange(event) {
    const input = event.target;
    if (!input?.matches?.('.toggle input[type="checkbox"]') || (root !== doc && !root.contains(input))) return;
    if (view.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    clearTimeout(toggleTimers.get(input));
    input.classList.add('squash');
    toggleTimers.set(input, setTimeout(() => {
      input.classList.remove('squash');
      toggleTimers.delete(input);
    }, 280));
  }

  function guardClick(event) {
    const button = buttonFrom(event.target);
    if (!button) return;
    if (passedClicks.has(button)) {
      passedClicks.delete(button);
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function scan(node) {
    if (node.nodeType !== 1) return;
    for (const seg of elements(node, '.seg')) ensureSegment(seg);
    for (const button of elements(node, 'button[data-hold]')) prepareHold(button);
  }

  function discardDetachedSegments() {
    for (const [seg, state] of segments) {
      if (seg.isConnected && (root === doc || root.contains(seg))) continue;
      resizeObserver.unobserve(seg);
      for (const button of state.observed) resizeObserver.unobserve(button);
      segments.delete(seg);
    }
  }

  scan(body);

  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.target.matches('button[data-hold]')) prepareHold(record.target);
        const seg = record.target.closest('.seg');
        if (seg) updateSegment(seg);
      } else {
        for (const node of record.addedNodes) scan(node);
        const seg = record.target.closest?.('.seg');
        if (seg) ensureSegment(seg);
      }
    }
    discardDetachedSegments();
  });
  observer.observe(body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'data-hold'] });

  doc.addEventListener('pointerdown', onPointerDown);
  doc.addEventListener('pointerup', onPointerEnd);
  doc.addEventListener('pointercancel', onPointerEnd);
  doc.addEventListener('keydown', onKeyDown);
  doc.addEventListener('keyup', onKeyUp);
  doc.addEventListener('click', guardClick, true);
  view.addEventListener('blur', onWindowBlur);
  doc.addEventListener('change', onToggleChange);

  const stop = () => {
    observer.disconnect();
    resizeObserver.disconnect();
    for (const seg of segments.keys()) {
      const pill = segments.get(seg).pill;
      if (pill.parentNode === seg) pill.remove();
    }
    segments.clear();
    for (const state of activeHolds) releaseHold(state);
    for (const transition of returnTransitions) {
      clearTimeout(transition.timeout);
      transition.button.classList.remove('hold-return');
    }
    returnTransitions.clear();
    for (const [input, timeout] of toggleTimers) {
      clearTimeout(timeout);
      input.classList.remove('squash');
    }
    toggleTimers.clear();
    for (const [button, metadata] of holdButtons) {
      if (metadata.description === null) button.removeAttribute('aria-description');
      else button.setAttribute('aria-description', metadata.description);
      if (metadata.holdDuration) {
        button.style.setProperty('--hold-duration', metadata.holdDuration, metadata.holdDurationPriority);
      } else {
        button.style.removeProperty('--hold-duration');
      }
    }
    holdButtons.clear();
    doc.removeEventListener('pointerdown', onPointerDown);
    doc.removeEventListener('pointerup', onPointerEnd);
    doc.removeEventListener('pointercancel', onPointerEnd);
    doc.removeEventListener('keydown', onKeyDown);
    doc.removeEventListener('keyup', onKeyUp);
    doc.removeEventListener('click', guardClick, true);
    view.removeEventListener('blur', onWindowBlur);
    doc.removeEventListener('change', onToggleChange);
    doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(item => item !== sheet);
    instances.delete(root);
  };
  instances.set(root, stop);
  return stop;
}
