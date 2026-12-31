export const FRAME_DISPLAY_CHROME_MARKER = 'data-zonallm-frame-chrome'

export const FRAME_DISPLAY_CSP =
  "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; media-src 'none';"

export function finalizeFrameDocument(html: string): string {
  const trimmed = html.trim()
  if (!trimmed) return trimmed
  const hasHtmlTag = /<html[\s>]/i.test(trimmed)
  const hasViewportMeta = /<meta[^>]+name=["']viewport["']/i.test(trimmed)
  const viewportMeta =
    '<meta name="viewport" content="width=device-width, initial-scale=1">'
  if (!hasHtmlTag) {
    return `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n${viewportMeta}\n</head>\n<body>\n${trimmed}\n</body>\n</html>`
  }
  let normalized = /^<!doctype\s+html/i.test(trimmed)
    ? trimmed
    : `<!DOCTYPE html>\n${trimmed}`
  if (!hasViewportMeta) {
    if (/<head(\s[^>]*)?>/i.test(normalized)) {
      normalized = normalized.replace(
        /<head(\s[^>]*)?>/i,
        (match) => `${match}\n${viewportMeta}`,
      )
    } else {
      normalized = normalized.replace(
        /<html(\s[^>]*)?>/i,
        (match) =>
          `${match}\n<head>\n<meta charset="utf-8">\n${viewportMeta}\n</head>`,
      )
    }
  }
  return normalized
}

export function prepareFrameHtmlForDisplay(html: string): string {
  const normalized = finalizeFrameDocument(html)
  if (!normalized || normalized.includes(FRAME_DISPLAY_CHROME_MARKER)) {
    return normalized
  }
  const cspMeta = `<meta ${FRAME_DISPLAY_CHROME_MARKER} http-equiv="Content-Security-Policy" content="${FRAME_DISPLAY_CSP}">`
  const chromeStyle =
    `<style ${FRAME_DISPLAY_CHROME_MARKER}>` +
    'html,body{min-height:100%;scrollbar-width:none;scrollbar-gutter:auto}' +
    '*,*::before,*::after{scrollbar-width:none}' +
    '::-webkit-scrollbar{display:none;width:0;height:0}' +
    '::-webkit-scrollbar-thumb,::-webkit-scrollbar-track{background:transparent}' +
    '</style>'
  const injection = `${cspMeta}\n${chromeStyle}`
  if (/<head(\s[^>]*)?>/i.test(normalized)) {
    return normalized.replace(
      /<head(\s[^>]*)?>/i,
      (match) => `${match}\n${injection}`,
    )
  }
  if (/<html(\s[^>]*)?>/i.test(normalized)) {
    return normalized.replace(
      /<html(\s[^>]*)?>/i,
      (match) => `${match}\n<head>\n${injection}\n</head>`,
    )
  }
  return `<!DOCTYPE html>\n<html lang="en">\n<head>\n${injection}\n</head>\n<body>\n${normalized}\n</body>\n</html>`
}
