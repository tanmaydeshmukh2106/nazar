import { firstAidFor } from '../firstaid.js';

function textElement(documentRef, tag, text, className = '') {
  const element = documentRef.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

function happenedAt(at) {
  const date = at instanceof Date ? at : new Date(at || Date.now());
  return Number.isNaN(date.getTime()) ? 'Time unavailable' : date.toLocaleString();
}

function reportText({ at, hazard, sentence, childName }) {
  return [
    'Nazar SOS',
    `Time: ${happenedAt(at)}`,
    `Child: ${childName || 'Not named'}`,
    `Hazard: ${hazard || 'Not identified'}`,
    `What happened: ${sentence || 'Nazar raised an SOS.'}`,
  ].join('\n');
}

async function copyText(value, navigatorRef, documentRef) {
  if (navigatorRef.clipboard?.writeText) {
    await navigatorRef.clipboard.writeText(value);
    return true;
  }
  const input = documentRef.createElement('textarea');
  input.value = value;
  input.setAttribute('readonly', '');
  input.style.position = 'fixed';
  input.style.opacity = '0';
  documentRef.body.appendChild(input);
  input.select();
  let copied = false;
  try { copied = documentRef.execCommand('copy'); } finally { input.remove(); }
  return copied;
}

export function showSosHelp({
  kind = 'unsure', hazard = '', at = Date.now(), sentence = '', childName = '', onClose = () => {},
  windowRef = window, documentRef = document, navigatorRef = navigator,
} = {}) {
  const advice = firstAidFor(kind);
  const backdrop = documentRef.createElement('div');
  backdrop.className = 'modal sos-help';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'sosHelpTitle');

  const card = documentRef.createElement('section');
  card.className = 'modal-card';
  card.style.maxHeight = '100%';
  card.style.overflow = 'auto';
  card.style.maxWidth = '640px';
  card.setAttribute('tabindex', '-1');
  backdrop.appendChild(card);

  const header = documentRef.createElement('div');
  header.className = 'modal-h';
  header.append(
    textElement(documentRef, 'h2', 'Emergency help', 'sos-help-title'),
    textElement(documentRef, 'span', advice.title, 'pill l-sos'),
  );
  header.firstChild.id = 'sosHelpTitle';
  card.appendChild(header);

  const call = documentRef.createElement('a');
  call.className = 'btn big danger';
  call.href = 'tel:112';
  call.textContent = 'Call 112';
  call.setAttribute('aria-label', 'Call emergency services on 112');
  card.appendChild(call);

  const steps = documentRef.createElement('ol');
  steps.className = 'sos-steps';
  for (const step of advice.steps) steps.appendChild(textElement(documentRef, 'li', step));
  card.appendChild(steps);

  const source = documentRef.createElement('p');
  source.className = 'sm muted';
  source.append('Source: ');
  const sourceLink = documentRef.createElement('a');
  sourceLink.href = advice.source.url;
  sourceLink.target = '_blank';
  sourceLink.rel = 'noopener noreferrer';
  sourceLink.textContent = advice.source.name;
  source.appendChild(sourceLink);
  card.appendChild(source);

  const what = documentRef.createElement('div');
  what.className = 'card sos-what';
  what.appendChild(textElement(documentRef, 'h3', 'What happened'));
  const details = documentRef.createElement('dl');
  details.append(
    textElement(documentRef, 'dt', 'Time'), textElement(documentRef, 'dd', happenedAt(at)),
    textElement(documentRef, 'dt', 'Hazard'), textElement(documentRef, 'dd', hazard || 'Not identified'),
    textElement(documentRef, 'dt', 'Reason'), textElement(documentRef, 'dd', sentence || 'Nazar raised an SOS.'),
  );
  if (childName) details.append(textElement(documentRef, 'dt', 'Child'), textElement(documentRef, 'dd', childName));
  what.appendChild(details);
  card.appendChild(what);

  const status = textElement(documentRef, 'p', '', 'sm muted');
  status.setAttribute('aria-live', 'polite');
  card.appendChild(status);

  const actions = documentRef.createElement('div');
  actions.className = 'row';
  actions.style.display = 'flex';
  actions.style.flexWrap = 'wrap';
  actions.style.gap = '8px';
  const share = textElement(documentRef, 'button', 'Share', 'btn');
  share.type = 'button';
  const close = textElement(documentRef, 'button', 'Close', 'btn ghost');
  close.type = 'button';
  actions.append(share, close);
  card.appendChild(actions);

  let closed = false;
  const onKeyDown = event => { if (event.key === 'Escape') finish(); };
  const finish = () => {
    if (closed) return;
    closed = true;
    windowRef.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    onClose();
  };
  close.addEventListener('click', finish);
  share.addEventListener('click', async () => {
    const report = reportText({ at, hazard, sentence, childName });
    if (typeof navigatorRef.share === 'function') {
      try { await navigatorRef.share({ title: 'Nazar SOS', text: report }); } catch {}
      return;
    }
    try {
      if (await copyText(report, navigatorRef, documentRef)) status.textContent = 'Copied';
    } catch {}
  });
  windowRef.addEventListener('keydown', onKeyDown);
  documentRef.body.appendChild(backdrop);
  close.focus();
  return { close: finish, element: backdrop };
}
