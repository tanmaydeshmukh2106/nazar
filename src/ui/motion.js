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
`;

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

  function scan(node) {
    if (node.nodeType !== 1) return;
    for (const seg of elements(node, '.seg')) ensureSegment(seg);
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
  observer.observe(body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });

  const stop = () => {
    observer.disconnect();
    resizeObserver.disconnect();
    for (const seg of segments.keys()) {
      const pill = segments.get(seg).pill;
      if (pill.parentNode === seg) pill.remove();
    }
    segments.clear();
    doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(item => item !== sheet);
    instances.delete(root);
  };
  instances.set(root, stop);
  return stop;
}
