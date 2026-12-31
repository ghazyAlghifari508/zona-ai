import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import PDFDocument from 'pdfkit'
import {
  type DocumentBlock,
  type DocumentStyle,
  type InlineSpan,
  type PdfDocumentSpec,
  type RichText,
  richTextToPlainText,
  richTextToSpans,
} from '../spec'

type PdfFontSet = {
  regular: string
  bold: string
  italic: string
  boldItalic: string
  mono: string
}

const FONT_FILES = {
  regular: 'DejaVuSans.ttf',
  bold: 'DejaVuSans-Bold.ttf',
  italic: 'DejaVuSans-Oblique.ttf',
  boldItalic: 'DejaVuSans-BoldOblique.ttf',
  mono: 'DejaVuSansMono.ttf',
} as const

let cachedFonts: PdfFontSet | null = null

function resolveFontDir(): string {
  const candidates = [
    resolve(process.cwd(), 'node_modules/dejavu-fonts-ttf/ttf'),
    resolve(process.cwd(), '.output/server/fonts'),
    '/opt/zona/.output/server/fonts',
  ]
  for (const dir of candidates) {
    if (existsSync(resolve(dir, FONT_FILES.regular))) return dir
  }
  throw new Error(
    'PDF Unicode fonts (DejaVuSans) are missing from runtime environment.',
  )
}

function getFontPaths(): PdfFontSet {
  if (cachedFonts) return cachedFonts
  const dir = resolveFontDir()
  cachedFonts = {
    regular: resolve(dir, FONT_FILES.regular),
    bold: resolve(dir, FONT_FILES.bold),
    italic: resolve(dir, FONT_FILES.italic),
    boldItalic: resolve(dir, FONT_FILES.boldItalic),
    mono: resolve(dir, FONT_FILES.mono),
  }
  return cachedFonts
}

type StyleConfig = {
  marginX: number
  marginTop: number
  marginBottom: number
  titleSize: number
  subtitleSize: number
  h1Size: number
  h2Size: number
  h3Size: number
  bodySize: number
  bodyLineGap: number
  showHeaderRule: boolean
  defaultPageNumbers: boolean
}

const STYLE_CONFIGS: Record<DocumentStyle, StyleConfig> = {
  general: {
    marginX: 54,
    marginTop: 56,
    marginBottom: 56,
    titleSize: 20,
    subtitleSize: 11,
    h1Size: 14,
    h2Size: 12,
    h3Size: 10.5,
    bodySize: 10,
    bodyLineGap: 3.5,
    showHeaderRule: true,
    defaultPageNumbers: true,
  },
  report: {
    marginX: 52,
    marginTop: 58,
    marginBottom: 56,
    titleSize: 22,
    subtitleSize: 11,
    h1Size: 14,
    h2Size: 12,
    h3Size: 10.5,
    bodySize: 9.8,
    bodyLineGap: 3.8,
    showHeaderRule: true,
    defaultPageNumbers: true,
  },
  proposal: {
    marginX: 54,
    marginTop: 58,
    marginBottom: 56,
    titleSize: 22,
    subtitleSize: 11.5,
    h1Size: 14,
    h2Size: 12,
    h3Size: 10.5,
    bodySize: 10,
    bodyLineGap: 3.8,
    showHeaderRule: true,
    defaultPageNumbers: true,
  },
  letter: {
    marginX: 60,
    marginTop: 58,
    marginBottom: 54,
    titleSize: 15,
    subtitleSize: 10,
    h1Size: 12,
    h2Size: 11,
    h3Size: 10,
    bodySize: 10,
    bodyLineGap: 4,
    showHeaderRule: false,
    defaultPageNumbers: false,
  },
  'meeting-notes': {
    marginX: 50,
    marginTop: 50,
    marginBottom: 50,
    titleSize: 18,
    subtitleSize: 10,
    h1Size: 13,
    h2Size: 11.5,
    h3Size: 10,
    bodySize: 9.5,
    bodyLineGap: 3,
    showHeaderRule: true,
    defaultPageNumbers: true,
  },
  academic: {
    marginX: 62,
    marginTop: 62,
    marginBottom: 60,
    titleSize: 18,
    subtitleSize: 11,
    h1Size: 13.5,
    h2Size: 11.5,
    h3Size: 10.5,
    bodySize: 10,
    bodyLineGap: 4.5,
    showHeaderRule: true,
    defaultPageNumbers: true,
  },
  'project-plan': {
    marginX: 50,
    marginTop: 54,
    marginBottom: 54,
    titleSize: 20,
    subtitleSize: 10.5,
    h1Size: 13.5,
    h2Size: 11.5,
    h3Size: 10,
    bodySize: 9.6,
    bodyLineGap: 3.5,
    showHeaderRule: true,
    defaultPageNumbers: true,
  },
}

const COLORS = {
  ink: '#111111',
  body: '#222222',
  muted: '#615d59',
  subtle: '#757575',
  accent: '#0075de',
  hairline: '#e2e0dd',
  headerFill: '#f6f5f4',
  calloutFill: '#f6f5f4',
  white: '#ffffff',
} as const

function pickFontName(span: InlineSpan): string {
  if (span.code) return 'Mono'
  if (span.bold && span.italic) return 'BoldItalic'
  if (span.bold) return 'Bold'
  if (span.italic) return 'Italic'
  return 'Regular'
}

function renderRichText(
  doc: PDFKit.PDFDocument,
  value: RichText,
  options: {
    x?: number
    y?: number
    width: number
    fontSize: number
    lineGap: number
    align?: 'left' | 'center' | 'right' | 'justify'
    color?: string
  },
): void {
  const spans = richTextToSpans(value)
  const align = options.align ?? 'left'
  const color = options.color ?? COLORS.body
  const hasStart = options.x !== undefined && options.y !== undefined

  for (let i = 0; i < spans.length; i += 1) {
    const span = spans[i]
    const isLast = i === spans.length - 1
    doc
      .font(pickFontName(span))
      .fontSize(
        span.code ? Math.max(options.fontSize - 0.6, 7.5) : options.fontSize,
      )
      .fillColor(color)
    const drawOptions: PDFKit.Mixins.TextOptions = {
      width: options.width,
      lineGap: options.lineGap,
      align,
      underline: Boolean(span.underline),
      continued: !isLast,
    }
    if (i === 0 && hasStart) {
      doc.text(span.text, options.x, options.y, drawOptions)
    } else if (i === 0 && options.x !== undefined) {
      doc.text(span.text, options.x, doc.y, drawOptions)
    } else {
      doc.text(span.text, drawOptions)
    }
  }
}

function computeColumnWidths(
  headers: string[],
  rows: string[][],
  totalWidth: number,
  explicit?: number[],
): number[] {
  if (explicit && explicit.length === headers.length) {
    const sum = explicit.reduce((acc, v) => acc + v, 0)
    return explicit.map((v) => (v / sum) * totalWidth)
  }
  const weights = headers.map((header, colIdx) => {
    let maxLen = Math.max(header.length, 6)
    const sampleLimit = Math.min(rows.length, 40)
    for (let r = 0; r < sampleLimit; r += 1) {
      maxLen = Math.max(maxLen, (rows[r]?.[colIdx] ?? '').length)
    }
    return Math.min(maxLen, 36)
  })
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1
  return weights.map((w) => Math.max(40, (w / totalWeight) * totalWidth))
}

export async function generatePdfBuffer(
  spec: PdfDocumentSpec,
  signal?: AbortSignal,
): Promise<Buffer> {
  signal?.throwIfAborted()
  const fonts = getFontPaths()
  const style = STYLE_CONFIGS[spec.style]
  const showPageNumbers = spec.showPageNumbers ?? style.defaultPageNumbers

  return new Promise<Buffer>((resolvePromise, rejectPromise) => {
    const chunks: Buffer[] = []
    const doc = new PDFDocument({
      size: 'A4',
      margins: {
        top: style.marginTop,
        bottom: style.marginBottom,
        left: style.marginX,
        right: style.marginX,
      },
      bufferPages: true,
      autoFirstPage: true,
      info: {
        Title: spec.title,
        Author: spec.metadata?.author ?? 'ZonaLLM',
        Subject: spec.metadata?.subject ?? spec.subtitle ?? spec.title,
        Keywords: spec.metadata?.keywords?.join(', ') ?? '',
        Creator: 'ZonaLLM',
        Producer: 'ZonaLLM PDF Generator',
      },
    })

    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolvePromise(Buffer.concat(chunks)))
    doc.on('error', (err) => rejectPromise(err))

    doc.registerFont('Regular', fonts.regular)
    doc.registerFont('Bold', fonts.bold)
    doc.registerFont('Italic', fonts.italic)
    doc.registerFont('BoldItalic', fonts.boldItalic)
    doc.registerFont('Mono', fonts.mono)

    const pageWidth = doc.page.width
    const pageHeight = doc.page.height
    const contentWidth = pageWidth - style.marginX * 2
    const maxContentY = pageHeight - style.marginBottom

    const ensureSpace = (neededHeight: number) => {
      if (doc.y + neededHeight > maxContentY && doc.y > style.marginTop + 4) {
        doc.addPage()
        doc.y = style.marginTop
      }
    }

    const drawRule = (
      y: number,
      color: string = COLORS.hairline,
      width = 0.75,
    ) => {
      doc
        .save()
        .lineWidth(width)
        .strokeColor(color)
        .moveTo(style.marginX, y)
        .lineTo(style.marginX + contentWidth, y)
        .stroke()
        .restore()
    }

    if (spec.headerText) {
      doc
        .font('Regular')
        .fontSize(8)
        .fillColor(COLORS.subtle)
        .text(spec.headerText, style.marginX, style.marginTop - 24, {
          width: contentWidth,
          align: 'right',
        })
      doc.y = style.marginTop
    }

    if (spec.style !== 'letter') {
      doc
        .font('Bold')
        .fontSize(style.titleSize)
        .fillColor(COLORS.ink)
        .text(spec.title, style.marginX, doc.y, {
          width: contentWidth,
          lineGap: 2,
        })
      if (spec.subtitle) {
        doc.moveDown(0.25)
        doc
          .font('Regular')
          .fontSize(style.subtitleSize)
          .fillColor(COLORS.muted)
          .text(spec.subtitle, style.marginX, doc.y, {
            width: contentWidth,
            lineGap: 2,
          })
      }
      if (spec.metadata?.date || spec.metadata?.author) {
        const metaParts = [spec.metadata.author, spec.metadata.date].filter(
          Boolean,
        )
        doc.moveDown(0.3)
        doc
          .font('Regular')
          .fontSize(8.5)
          .fillColor(COLORS.subtle)
          .text(metaParts.join('  ·  '), style.marginX, doc.y, {
            width: contentWidth,
          })
      }
      if (style.showHeaderRule) {
        const ruleY = doc.y + 8
        drawRule(ruleY, COLORS.accent, 1.2)
        doc.y = ruleY + 16
      } else {
        doc.moveDown(0.8)
      }
    }

    const renderTable = (block: Extract<DocumentBlock, { type: 'table' }>) => {
      const colWidths = computeColumnWidths(
        block.headers,
        block.rows,
        contentWidth,
        block.columnWidths,
      )
      const normalizedTotal = colWidths.reduce((a, b) => a + b, 0)
      const scaledWidths =
        Math.abs(normalizedTotal - contentWidth) > 0.5
          ? colWidths.map((w) => (w / normalizedTotal) * contentWidth)
          : colWidths
      const padX = 6
      const padY = 5.5
      const tableFontSize = 8.6

      const drawRow = (
        cells: string[],
        isHeader: boolean,
        rowY: number,
        rowHeight: number,
      ) => {
        if (isHeader) {
          doc
            .save()
            .fillColor(COLORS.headerFill)
            .rect(style.marginX, rowY, contentWidth, rowHeight)
            .fill()
            .restore()
        }
        doc
          .save()
          .lineWidth(isHeader ? 0.9 : 0.45)
          .strokeColor(isHeader ? COLORS.muted : COLORS.hairline)
          .moveTo(style.marginX, rowY + rowHeight)
          .lineTo(style.marginX + contentWidth, rowY + rowHeight)
          .stroke()
          .restore()

        let cellX = style.marginX
        for (let c = 0; c < block.headers.length; c += 1) {
          const cellW = scaledWidths[c]
          const text = cells[c] ?? ''
          doc
            .font(isHeader ? 'Bold' : 'Regular')
            .fontSize(tableFontSize)
            .fillColor(isHeader ? COLORS.ink : COLORS.body)
            .text(text, cellX + padX, rowY + padY, {
              width: Math.max(12, cellW - padX * 2),
              lineGap: 1.8,
            })
          cellX += cellW
        }
      }

      const measureRow = (cells: string[], isHeader: boolean): number => {
        doc.font(isHeader ? 'Bold' : 'Regular').fontSize(tableFontSize)
        let maxHeight = 0
        for (let c = 0; c < block.headers.length; c += 1) {
          const cellW = Math.max(12, scaledWidths[c] - padX * 2)
          const text = cells[c] ?? ''
          const h = doc.heightOfString(text || ' ', {
            width: cellW,
            lineGap: 1.8,
          })
          if (h > maxHeight) maxHeight = h
        }
        return Math.ceil(maxHeight + padY * 2)
      }

      const headerHeight = measureRow(block.headers, true)
      const firstRowHeight =
        block.rows.length > 0 ? measureRow(block.rows[0], false) : 0
      ensureSpace(headerHeight + Math.min(firstRowHeight, 48))

      drawRow(block.headers, true, doc.y, headerHeight)
      doc.y += headerHeight

      for (const row of block.rows) {
        signal?.throwIfAborted()
        const rowHeight = measureRow(row, false)
        const usableHeight = maxContentY - style.marginTop
        if (doc.y + rowHeight > maxContentY && rowHeight <= usableHeight) {
          doc.addPage()
          doc.y = style.marginTop
          drawRow(block.headers, true, doc.y, headerHeight)
          doc.y += headerHeight
        }
        const drawY = doc.y
        drawRow(row, false, drawY, rowHeight)
        doc.y = drawY + rowHeight
      }
      doc.moveDown(0.7)
    }

    for (const block of spec.blocks) {
      signal?.throwIfAborted()
      switch (block.type) {
        case 'heading': {
          const size =
            block.level === 1
              ? style.h1Size
              : block.level === 2
                ? style.h2Size
                : style.h3Size
          const topPad = block.level === 1 ? 10 : block.level === 2 ? 7 : 5
          ensureSpace(size + 36)
          doc.y =
            Math.max(doc.y, style.marginTop) +
            (doc.y > style.marginTop + 8 ? topPad : 0)
          doc
            .font('Bold')
            .fontSize(size)
            .fillColor(COLORS.ink)
            .text(block.text, style.marginX, doc.y, {
              width: contentWidth,
              lineGap: 2,
            })
          if (block.level === 1) {
            const ruleY = doc.y + 3
            drawRule(ruleY, COLORS.hairline, 0.75)
            doc.y = ruleY + 8
          } else {
            doc.y += 4
          }
          break
        }
        case 'paragraph': {
          ensureSpace(style.bodySize + 14)
          renderRichText(doc, block.text, {
            x: style.marginX,
            y: doc.y,
            width: contentWidth,
            fontSize: style.bodySize,
            lineGap: style.bodyLineGap,
            align: block.align,
            color: COLORS.body,
          })
          doc.y += 6
          break
        }
        case 'list': {
          const markerWidth = 18
          for (let i = 0; i < block.items.length; i += 1) {
            signal?.throwIfAborted()
            const item = block.items[i]
            const marker = block.ordered ? `${i + 1}.` : '•'
            const plain = richTextToPlainText(item)
            doc.font('Regular').fontSize(style.bodySize)
            const estimated = doc.heightOfString(plain, {
              width: contentWidth - markerWidth,
              lineGap: style.bodyLineGap,
            })
            ensureSpace(Math.min(estimated + 4, 40))
            const startY = doc.y
            doc
              .font(block.ordered ? 'Bold' : 'Regular')
              .fontSize(style.bodySize)
              .fillColor(COLORS.muted)
              .text(marker, style.marginX, startY, {
                width: markerWidth - 4,
              })
            doc.y = startY
            renderRichText(doc, item, {
              x: style.marginX + markerWidth,
              y: startY,
              width: contentWidth - markerWidth,
              fontSize: style.bodySize,
              lineGap: style.bodyLineGap,
              color: COLORS.body,
            })
            doc.y += 3
          }
          doc.y += 4
          break
        }
        case 'table': {
          renderTable(block)
          break
        }
        case 'callout': {
          const pad = 10
          const innerWidth = contentWidth - pad * 2 - 4
          const titleHeight = block.title
            ? doc
                .font('Bold')
                .fontSize(style.bodySize)
                .heightOfString(block.title, { width: innerWidth }) + 4
            : 0
          const bodyHeight = doc
            .font('Regular')
            .fontSize(style.bodySize - 0.3)
            .heightOfString(richTextToPlainText(block.text), {
              width: innerWidth,
              lineGap: 3,
            })
          const boxHeight = Math.ceil(titleHeight + bodyHeight + pad * 2)
          ensureSpace(Math.min(boxHeight + 8, maxContentY - style.marginTop))
          const boxY = doc.y
          doc
            .save()
            .fillColor(COLORS.calloutFill)
            .rect(style.marginX, boxY, contentWidth, boxHeight)
            .fill()
            .fillColor(COLORS.accent)
            .rect(style.marginX, boxY, 3, boxHeight)
            .fill()
            .restore()
          let innerY = boxY + pad
          if (block.title) {
            doc
              .font('Bold')
              .fontSize(style.bodySize)
              .fillColor(COLORS.ink)
              .text(block.title, style.marginX + pad + 4, innerY, {
                width: innerWidth,
              })
            innerY = doc.y + 3
          }
          renderRichText(doc, block.text, {
            x: style.marginX + pad + 4,
            y: innerY,
            width: innerWidth,
            fontSize: style.bodySize - 0.3,
            lineGap: 3,
            color: COLORS.body,
          })
          doc.y = boxY + boxHeight + 10
          break
        }
        case 'divider': {
          ensureSpace(16)
          const ruleY = doc.y + 6
          drawRule(ruleY, COLORS.hairline, 0.75)
          doc.y = ruleY + 12
          break
        }
        case 'page-break': {
          doc.addPage()
          doc.y = style.marginTop
          break
        }
        case 'letter-header': {
          const half = contentWidth / 2
          const topY = doc.y
          let leftY = topY
          if (block.sender && block.sender.length > 0) {
            doc
              .font('Bold')
              .fontSize(style.bodySize + 0.5)
              .fillColor(COLORS.ink)
              .text(block.sender[0], style.marginX, leftY, { width: half - 8 })
            leftY = doc.y + 1
            for (let i = 1; i < block.sender.length; i += 1) {
              doc
                .font('Regular')
                .fontSize(style.bodySize - 0.6)
                .fillColor(COLORS.muted)
                .text(block.sender[i], style.marginX, leftY, {
                  width: half - 8,
                })
              leftY = doc.y + 1
            }
          }
          let rightY = topY
          if (block.date) {
            doc
              .font('Regular')
              .fontSize(style.bodySize - 0.4)
              .fillColor(COLORS.muted)
              .text(block.date, style.marginX + half, rightY, {
                width: half,
                align: 'right',
              })
            rightY = doc.y + 4
          }
          doc.y = Math.max(leftY, rightY) + 8
          drawRule(doc.y, COLORS.hairline, 0.8)
          doc.y += 12
          if (block.recipient && block.recipient.length > 0) {
            for (const line of block.recipient) {
              doc
                .font('Regular')
                .fontSize(style.bodySize)
                .fillColor(COLORS.body)
                .text(line, style.marginX, doc.y, { width: contentWidth })
              doc.y += 1
            }
            doc.y += 6
          }
          if (block.subject) {
            doc
              .font('Bold')
              .fontSize(style.bodySize)
              .fillColor(COLORS.ink)
              .text(block.subject, style.marginX, doc.y, {
                width: contentWidth,
              })
            doc.y += 10
          }
          break
        }
        case 'signature-block': {
          const count = block.parties.length
          const colW = contentWidth / count
          ensureSpace(92)
          doc.y += 12
          const startY = doc.y
          let maxEndY = startY
          for (let i = 0; i < count; i += 1) {
            const party = block.parties[i]
            const px = style.marginX + i * colW
            const pw = colW - 12
            doc
              .font('Regular')
              .fontSize(style.bodySize - 0.5)
              .fillColor(COLORS.muted)
              .text(party.label, px, startY, { width: pw })
            const lineY = startY + 54
            doc
              .save()
              .lineWidth(0.6)
              .strokeColor(COLORS.muted)
              .moveTo(px, lineY)
              .lineTo(px + Math.min(pw, 150), lineY)
              .stroke()
              .restore()
            let belowY = lineY + 4
            if (party.name) {
              doc
                .font('Bold')
                .fontSize(style.bodySize - 0.4)
                .fillColor(COLORS.ink)
                .text(party.name, px, belowY, { width: pw })
              belowY = doc.y + 1
            }
            if (party.role) {
              doc
                .font('Regular')
                .fontSize(style.bodySize - 0.8)
                .fillColor(COLORS.muted)
                .text(party.role, px, belowY, { width: pw })
              belowY = doc.y + 1
            }
            if (belowY > maxEndY) maxEndY = belowY
          }
          doc.y = maxEndY + 8
          break
        }
      }
    }

    const pageRange = doc.bufferedPageRange()
    for (let i = 0; i < pageRange.count; i += 1) {
      doc.switchToPage(pageRange.start + i)
      const savedBottom = doc.page.margins.bottom
      doc.page.margins.bottom = 0
      const footerY = pageHeight - savedBottom + 18
      if (spec.footerText || showPageNumbers) {
        drawRule(footerY - 6, COLORS.hairline, 0.5)
      }
      if (spec.footerText) {
        doc
          .font('Regular')
          .fontSize(7.8)
          .fillColor(COLORS.subtle)
          .text(spec.footerText, style.marginX, footerY, {
            width: contentWidth * 0.7,
            align: 'left',
            lineBreak: false,
          })
      }
      if (showPageNumbers) {
        const label =
          spec.language === 'en'
            ? `Page ${i + 1} of ${pageRange.count}`
            : `Halaman ${i + 1} dari ${pageRange.count}`
        doc
          .font('Regular')
          .fontSize(7.8)
          .fillColor(COLORS.subtle)
          .text(label, style.marginX, footerY, {
            width: contentWidth,
            align: 'right',
            lineBreak: false,
          })
      }
      doc.page.margins.bottom = savedBottom
    }

    doc.end()
  })
}
