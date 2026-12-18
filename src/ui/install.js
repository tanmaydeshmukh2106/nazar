function standalone(windowRef, navigatorRef) {
  return Boolean(navigatorRef.standalone) || Boolean(windowRef.matchMedia?.('(display-mode: standalone)').matches);
}

function localHost(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function mayRegister(locationRef) {
  return locationRef.protocol === 'https:' || (localHost(locationRef.hostname) && new URLSearchParams(locationRef.search).get('sw') === '1');
}

export function setupInstall(windowRef = window, documentRef = document, navigatorRef = navigator) {
  const button = documentRef.querySelector('#installApp');
  if (!button) return;

  let promptEvent = null;
  const hide = () => { button.hidden = true; };
  if (standalone(windowRef, navigatorRef)) hide();

  windowRef.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    promptEvent = event;
    if (!standalone(windowRef, navigatorRef)) button.hidden = false;
  });
  windowRef.addEventListener('appinstalled', () => { promptEvent = null; hide(); });
  button.addEventListener('click', async () => {
    if (!promptEvent) return;
    const event = promptEvent;
    promptEvent = null;
    button.disabled = true;
    let choice = null;
    try { await event.prompt(); choice = await event.userChoice; } catch {}
    button.disabled = false;
    if (choice?.outcome === 'accepted' || standalone(windowRef, navigatorRef)) hide();
    else button.hidden = false;
  });

  if (mayRegister(windowRef.location) && 'serviceWorker' in navigatorRef) {
    navigatorRef.serviceWorker.register('./sw.js', { type: 'module', scope: './', updateViaCache: 'none' }).catch(() => {});
  }
}
