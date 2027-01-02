export const DESIGN_EDIT_BRIDGE_SCRIPT = `(() => {
  const post = (port, message) => { try { port.postMessage(message); } catch {} };
  function start(initialPort) {
    let port = initialPort;
    let active = null;
    let original = '';
    let composing = false;
    function finish(commit) {
      if (!active) return;
      const element = active;
      active = null;
      const text = (element.innerText || '').replace(/\\u00a0/g, ' ');
      element.removeAttribute('contenteditable');
      element.style.outline = '';
      element.textContent = original;
      if (commit && text !== original && text.length <= 12000) {
        post(port, {
          type: 'design-text-edit',
          elementId: element.getAttribute('data-zona-edit-element'),
          text,
        });
      }
      element.blur();
    }
    document.addEventListener('click', event => {
      const element = event.target instanceof HTMLElement ? event.target.closest('[data-zona-edit-element]') : null;
      if (element && element === active) return;
      event.preventDefault();
      event.stopPropagation();
      if (!element) return;
      finish(true);
      active = element;
      original = element.textContent || '';
      element.setAttribute('contenteditable', 'plaintext-only');
      element.style.outline = '2px solid #0075de';
      element.focus();
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      post(port, { type: 'design-text-select' });
    }, true);
    document.addEventListener('keydown', event => {
      if (!active || composing || event.isComposing) return;
      if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) {
        event.preventDefault();
        finish(event.key === 'Enter');
      }
    }, true);
    document.addEventListener('compositionstart', () => { composing = true; });
    document.addEventListener('compositionend', () => { composing = false; });
    document.addEventListener('focusout', () => { if (!composing) finish(true); });
    document.addEventListener('submit', event => event.preventDefault(), true);
    document.addEventListener('drop', event => event.preventDefault(), true);
    post(port, { type: 'design-text-ready' });
    return next => {
      port = next;
      post(port, { type: 'design-text-ready' });
    };
  }
  // The frame is sandboxed without allow-same-origin, so its window is an opaque
  // origin and any access to parent throws. The host therefore hands a MessagePort
  // in through one plain message; everything after that travels on the port.
  let started = false;
  let replacePort = null;
  function boot() {
    if (started) return;
    const channel = document.querySelector('meta[name="zona-edit-channel"]')?.content;
    if (!channel) return;
    window.addEventListener('message', event => {
      const data = event.data;
      if (!data || data.type !== 'design-text-init' || data.channel !== channel) return;
      const port = event.ports && event.ports[0];
      if (!port) return;
      // A host reload hands over a fresh port; adopt it and stop requesting.
      if (started && replacePort) {
        replacePort(port);
        return;
      }
      started = true;
      replacePort = start(port);
    });
    // Ask for a port until one arrives: a transfer sent before this listener
    // exists is lost for good, so the request has to be repeated. Only the
    // neutral window.top.postMessage call is cross-origin safe here.
    let attempts = 0;
    const requestPort = () => {
      if (started || attempts >= 60) return;
      attempts += 1;
      try {
        window.top.postMessage({ type: 'design-text-request', channel }, '*');
      } catch {}
      setTimeout(requestPort, 50);
    };
    requestPort();
  }
  boot();
})();`
