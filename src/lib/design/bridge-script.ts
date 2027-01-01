export const DESIGN_EDIT_BRIDGE_SCRIPT = `(() => {
  const channel = document.querySelector('meta[name="zona-edit-channel"]')?.content;
  if (!channel) return;
  let active = null;
  let original = '';
  let composing = false;
  const send = (type, extra = {}) => parent.postMessage({type, channel, ...extra}, '*');
  function finish(commit) {
    if (!active) return;
    const element = active;
    active = null;
    const text = element.innerText;
    element.removeAttribute('contenteditable');
    element.style.outline = '';
    element.textContent = original;
    if (commit && text !== original && text.length <= 12000) {
      send('design-text-edit', {elementId: element.getAttribute('data-zona-edit-element'), text});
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
    send('design-text-select');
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
  send('design-text-ready');
})();`
