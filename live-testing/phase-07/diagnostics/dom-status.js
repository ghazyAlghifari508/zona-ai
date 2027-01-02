// Read-only Phase 07 DOM status collector for chrome-devtools evaluate_script.
// Usage: mcp-chrome_devtools evaluate_script <page> --sourcePath <this> --format function
() => {
  const q = (s, r = document) => r.querySelector(s)
  const qa = (s, r = document) => [...r.querySelectorAll(s)]
  const txt = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : null)

  const composer = q('[data-testid="composer"], [data-testid="chat-composer-container"]')
  const input = q('[data-testid="composer-input"]') || q('textarea')
  const composerButtons = qa('button', composer || undefined).map((b) => ({
    tid: b.getAttribute('data-testid'),
    label: b.getAttribute('aria-label'),
    text: txt(b).slice(0, 24),
    disabled: b.disabled,
    pressed: b.getAttribute('aria-pressed'),
  }))

  const messageList = q('[data-testid="message-list"]')
  const scrollArea = q('[data-testid="chat-messages-scroll-area"]')
  const tables = qa('table')
  const codeBlocks = qa('pre code')
  const codeLangs = qa('[data-testid="codeblock-language"]').map((e) => txt(e))
  const mermaid = qa('[data-testid="mermaid-block"]').length
  const mermaidFallback = qa('[data-testid="mermaid-fallback"]').length
  const searchActivity = q('[data-testid="search-activity"]')
  const citations = qa('[data-testid="source-previews"] a, [data-citation], .citation a').length

  // Assistant message sections: direct children structure is user bubble + assistant block.
  const assistantHeaders = qa('[data-testid="message-list"] .mb-2.flex.items-center')
  const userBubbles = qa('[data-testid="message-list"] .items-end')

  const artifactCards = qa(
    '[data-testid="artifact-file-card"], [data-testid="design-artifact-card"], [data-testid="attachment-item"], [data-testid^="artifact-"]',
  ).map((e) => ({ tid: e.getAttribute('data-testid'), text: txt(e).slice(0, 160) }))

  const workspace = {
    canvas: !!q('[data-testid="design-canvas-surface"], [data-testid="artifact-canvas"]'),
    canvasToolbar: !!q('[data-testid="design-canvas-toolbar"]'),
    frames: qa('[data-testid="design-frame"]').length,
    iframes: qa('[data-testid="design-frame-iframe"], iframe').length,
    monaco: !!q('.monaco-editor'),
    checklist: !!q('[data-testid="checklist-view"]'),
    checklistItems: qa('[data-testid="checklist-view"] input[type=checkbox], [data-testid="checklist-view"] [role=checkbox]').length,
    checklistChecked: qa('[data-testid="checklist-view"] input[type=checkbox]:checked, [data-testid="checklist-view"] [aria-checked="true"]').length,
    pdf: !!q('[data-testid="pdf-preview"]'),
    docx: !!q('[data-testid="docx-preview"]'),
    xlsx: !!q('[data-testid="xlsx-preview"]'),
    versionSelect: !!q('[data-testid="artifact-version-select"]'),
    downloadBtn: !!q('[data-testid="artifact-download"], [data-testid="artifact-download-btn"]'),
  }

  const errors = qa(
    '[data-testid="inline-error"], [data-testid="composer-error"], [data-testid="artifact-preview-error"], [data-testid="design-canvas-error"]',
  ).map((e) => txt(e).slice(0, 300))

  const stopLike = qa('button')
    .filter((b) => /stop|henti|cancel|batal/i.test(`${b.getAttribute('aria-label') || ''} ${txt(b)}`))
    .map((b) => ({ label: b.getAttribute('aria-label'), tid: b.getAttribute('data-testid'), text: txt(b).slice(0, 20) }))

  const doc = document.documentElement
  const overflow = {
    docScrollW: doc.scrollWidth,
    docClientW: doc.clientWidth,
    horizontalOverflow: doc.scrollWidth > doc.clientWidth + 1,
    bodyScrollW: document.body.scrollWidth,
    innerW: window.innerWidth,
    scrollTop: scrollArea ? Math.round(scrollArea.scrollTop) : null,
    scrollHeight: scrollArea ? scrollArea.scrollHeight : null,
    clientHeight: scrollArea ? scrollArea.clientHeight : null,
  }

  return {
    path: location.pathname,
    title: document.title,
    viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
    input: input ? { valueLen: input.value.length, valueHead: input.value.slice(0, 80) } : null,
    composerButtons,
    stopLike,
    counts: {
      assistantHeaders: assistantHeaders.length,
      userBubbleRows: userBubbles.length,
      tables: tables.length,
      codeBlocks: codeBlocks.length,
      codeLangs,
      mermaid,
      mermaidFallback,
      citations,
      artifactCards: artifactCards.length,
    },
    searchActive: !!searchActivity,
    searchText: searchActivity ? txt(searchActivity).slice(0, 300) : null,
    artifactCards: artifactCards.slice(0, 20),
    workspace,
    errors,
    overflow,
    messageListTextLen: messageList ? messageList.innerText.length : 0,
    messageListTail: messageList ? messageList.innerText.slice(-300) : null,
  }
}
