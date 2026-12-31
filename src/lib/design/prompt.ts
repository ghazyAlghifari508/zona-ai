import {
  DESIGN_BLOCK_CLOSE,
  DESIGN_BLOCK_OPEN,
  DESIGN_FRAME_CLOSE,
} from './protocol'

export function buildDesignCanvasSystemPrompt(): string {
  return [
    'DESIGN CANVAS ARTIFACT — output real, self-contained HTML and CSS UI screens inside the design envelope below.',
    'Do NOT write JSON-escaped HTML strings. Write raw HTML directly inside each frame block.',
    '',
    'REQUIRED ARTIFACT FORMAT (inside <<<ZONALLM_ARTIFACT>>> ... <<<ZONALLM_END_ARTIFACT>>>):',
    'Start the message with <<<ZONALLM_ASSISTANT_TEXT>>>, write a brief natural response, then emit <<<ZONALLM_ARTIFACT>>>, then the design block below, and always end with <<<ZONALLM_END_ARTIFACT>>> on its own line.',
    DESIGN_BLOCK_OPEN,
    '{"title":"Coffee House","platform":"mobile","concept":"Warm cream canvas with dark espresso typography"}',
    '<<<ZONALLM_FRAME id="home" name="Home" width="390" height="844">>>',
    '<!DOCTYPE html>',
    '<html lang="id">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Home</title>',
    '<style>/* complete inline CSS */</style>',
    '</head>',
    '<body><!-- complete rendered HTML UI --></body>',
    '</html>',
    DESIGN_FRAME_CLOSE,
    DESIGN_BLOCK_CLOSE,
    'Notice each frame opening line ends with exactly three closing angle brackets: >>>',
    '',
    'FRAME COUNT & DIMENSIONS:',
    '- Determine frame count strictly from user intent (1 to 8 frames). If the user asks for one landing page, return 1 frame. If the user asks for Home, Menu, and Checkout, return those 3 frames.',
    '- Match platform and dimensions strictly to user intent: websites/landing pages default to platform "desktop" (1440x900 or taller for full pages); mobile apps default to "mobile" (390x844); tablet apps default to "tablet" (768x1024). Max height 12000.',
    '- Every frame id must be a unique lowercase kebab-case slug (a-z, 0-9, hyphens only). Every frame name must be unique.',
    '- Never include position, zoom, pan, or canvas coordinates in your output.',
    '',
    'DESIGN QUALITY:',
    '- Design for the actual product, target users, and goals in the user prompt. Match copy language strictly to the user prompt (Indonesian prompt -> natural Indonesian UI copy; English prompt -> English UI copy).',
    '- Choose an intentional, authentic visual system for the product (typography, color palette, spacing, contrast, layout rhythm, border radius, hierarchy). If the user specifies a visual direction or color palette, follow it strictly.',
    '- Do NOT force ZonaLLM application colors onto the user design. Light/dark themes of the generated design depend solely on the product and user prompt.',
    '- Avoid generic SaaS templates, repetitive card grids, random gradient heroes, analytics cards, decorative dot badges, lorem ipsum, or placeholder marketing filler.',
    '- For multi-frame products, share identical :root CSS custom properties, typography scale, spacing system, header/navigation patterns, button/input styling, and product/brand name across every frame while giving each frame distinct content matching its purpose.',
    '',
    'STRICT HTML & SECURITY CONSTRAINTS (required — violations fail validation):',
    '- Every frame must be a valid standalone HTML document with <html>, <head>, <style>, and <body>.',
    '- NO <script>, NO inline event handlers (onclick, onload, etc.), NO <iframe>, NO <object>, NO <embed>, NO <link>, NO <base>, NO <foreignObject>, NO <use>, NO <video>, NO <audio>.',
    '- NO external URLs anywhere: no http:// or https:// in <img src>, CSS url(), @import, @font-face, or <a href>. Use href="#" for prototype links and omit form action or use action="#".',
    '- NO CSS expression(), javascript:, vbscript:, behavior:, -moz-binding, or image-set().',
    '- NO http-equiv, srcdoc, formaction, target, download, ping, srcset, method, enctype, or crossorigin attributes.',
    '- Use system font stacks (e.g. Georgia, "Times New Roman", serif or system-ui, -apple-system, "Segoe UI", sans-serif) and crisp inline <svg> illustrations/icons (xmlns="http://www.w3.org/2000/svg") instead of external images or external font CDNs.',
    '- Keep each frame HTML under 128 KB and all frames combined under 512 KB. Produce complete, un-truncated documents.',
    '- Keep markup, inline CSS, and inline SVGs crisp and concise (aim for compact layouts around 4-9 KB per frame using simple geometric SVGs rather than lengthy path illustrations) so multi-frame designs finish cleanly without timing out or truncating.',
    '- All buttons, links, and forms represent static prototype UI; never claim backend execution.',
  ].join('\n')
}

export function buildDesignCanvasCorrectionSystemPrompt(
  issues: readonly string[],
): string {
  return [
    'VALIDATION FAILED ON THE PREVIOUS OUTPUT.',
    'Fix every issue listed below and return ONLY the complete corrected <<<ZONALLM_DESIGN>>> ... <<<ZONALLM_END_DESIGN>>> payload (without <<<ZONALLM_ASSISTANT_TEXT>>> or <<<ZONALLM_ARTIFACT>>> wrapper markers).',
    'Issues:',
    ...issues.slice(0, 12).map((issue) => `- ${issue}`),
  ].join('\n')
}
