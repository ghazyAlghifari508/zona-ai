import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx'
import {
  type DocxDocumentSpec,
  type RichText,
  richTextToSpans,
  type TextAlignment,
} from '../spec'

const A4_WIDTH_TWIPS = 11906
const A4_HEIGHT_TWIPS = 16838
const DEFAULT_MARGIN_TWIPS = 1440
const CONTENT_WIDTH_TWIPS = A4_WIDTH_TWIPS - DEFAULT_MARGIN_TWIPS * 2

const FONT_FAMILY = 'Calibri'
const MONO_FONT_FAMILY = 'Consolas'

const COLORS = {
  ink: '111111',
  body: '222222',
  muted: '615D59',
  subtle: '757575',
  accent: '0075DE',
  hairline: 'DFDDD9',
  headerFill: 'F6F5F4',
  calloutFill: 'F6F5F4',
} as const

function mapAlignment(
  align?: TextAlignment,
): (typeof AlignmentType)[keyof typeof AlignmentType] {
  switch (align) {
    case 'center':
      return AlignmentType.CENTER
    case 'right':
      return AlignmentType.RIGHT
    case 'justify':
      return AlignmentType.JUSTIFIED
    default:
      return AlignmentType.LEFT
  }
}

function buildTextRuns(
  value: RichText,
  baseSizeHalfPoints = 21,
  baseColor = COLORS.body,
): TextRun[] {
  return richTextToSpans(value).map(
    (span) =>
      new TextRun({
        text: span.text,
        bold: Boolean(span.bold),
        italics: Boolean(span.italic),
        underline: span.underline ? {} : undefined,
        font: span.code ? MONO_FONT_FAMILY : FONT_FAMILY,
        size: span.code ? baseSizeHalfPoints - 2 : baseSizeHalfPoints,
        color: baseColor,
      }),
  )
}

function computeDocxColWidths(colCount: number, explicit?: number[]): number[] {
  if (explicit && explicit.length === colCount) {
    const sum = explicit.reduce((a, b) => a + b, 0) || 1
    const widths = explicit.map((w) =>
      Math.round((w / sum) * CONTENT_WIDTH_TWIPS),
    )
    const drift = CONTENT_WIDTH_TWIPS - widths.reduce((a, b) => a + b, 0)
    widths[widths.length - 1] += drift
    return widths
  }
  const base = Math.floor(CONTENT_WIDTH_TWIPS / colCount)
  const widths = Array.from({ length: colCount }, () => base)
  widths[colCount - 1] += CONTENT_WIDTH_TWIPS - base * colCount
  return widths
}

export async function generateDocxBuffer(
  spec: DocxDocumentSpec,
  signal?: AbortSignal,
): Promise<Buffer> {
  signal?.throwIfAborted()
  const showPageNumbers = spec.showPageNumbers ?? spec.style !== 'letter'

  const children: Array<Paragraph | Table> = []

  if (spec.style !== 'letter') {
    children.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        spacing: { after: spec.subtitle ? 80 : 120 },
        children: [
          new TextRun({
            text: spec.title,
            bold: true,
            font: FONT_FAMILY,
            size: 40,
            color: COLORS.ink,
          }),
        ],
      }),
    )
    if (spec.subtitle) {
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: spec.subtitle,
              font: FONT_FAMILY,
              size: 22,
              color: COLORS.muted,
            }),
          ],
        }),
      )
    }
    if (spec.metadata?.author || spec.metadata?.date) {
      const meta = [spec.metadata.author, spec.metadata.date]
        .filter(Boolean)
        .join('  ·  ')
      children.push(
        new Paragraph({
          spacing: { after: 160 },
          border: {
            bottom: {
              style: BorderStyle.SINGLE,
              size: 8,
              color: COLORS.accent,
              space: 6,
            },
          },
          children: [
            new TextRun({
              text: meta,
              font: FONT_FAMILY,
              size: 18,
              color: COLORS.subtle,
            }),
          ],
        }),
      )
    } else {
      children.push(
        new Paragraph({
          spacing: { after: 160 },
          border: {
            bottom: {
              style: BorderStyle.SINGLE,
              size: 8,
              color: COLORS.accent,
              space: 4,
            },
          },
          children: [],
        }),
      )
    }
  }

  let orderedListInstance = 0
  const numberingConfigs: Array<{
    reference: string
    levels: Array<{
      level: number
      format: (typeof LevelFormat)[keyof typeof LevelFormat]
      text: string
      alignment: (typeof AlignmentType)[keyof typeof AlignmentType]
      style: {
        paragraph: {
          indent: { left: number; hanging: number }
        }
      }
    }>
  }> = [
    {
      reference: 'zona-bullet',
      levels: [
        {
          level: 0,
          format: LevelFormat.BULLET,
          text: '•',
          alignment: AlignmentType.LEFT,
          style: {
            paragraph: {
              indent: { left: 480, hanging: 240 },
            },
          },
        },
      ],
    },
  ]

  for (const block of spec.blocks) {
    signal?.throwIfAborted()
    switch (block.type) {
      case 'heading': {
        const headingLevel =
          block.level === 1
            ? HeadingLevel.HEADING_1
            : block.level === 2
              ? HeadingLevel.HEADING_2
              : HeadingLevel.HEADING_3
        const size = block.level === 1 ? 28 : block.level === 2 ? 24 : 22
        children.push(
          new Paragraph({
            heading: headingLevel,
            keepNext: true,
            spacing: {
              before: block.level === 1 ? 240 : 180,
              after: 90,
            },
            border:
              block.level === 1
                ? {
                    bottom: {
                      style: BorderStyle.SINGLE,
                      size: 4,
                      color: COLORS.hairline,
                      space: 4,
                    },
                  }
                : undefined,
            children: [
              new TextRun({
                text: block.text,
                bold: true,
                font: FONT_FAMILY,
                size,
                color: COLORS.ink,
              }),
            ],
          }),
        )
        break
      }
      case 'paragraph': {
        children.push(
          new Paragraph({
            alignment: mapAlignment(block.align),
            spacing: { after: 120, line: 276 },
            children: buildTextRuns(block.text),
          }),
        )
        break
      }
      case 'list': {
        let reference = 'zona-bullet'
        if (block.ordered) {
          orderedListInstance += 1
          reference = `zona-ordered-${orderedListInstance}`
        }
        if (block.ordered) {
          numberingConfigs.push({
            reference,
            levels: [
              {
                level: 0,
                format: LevelFormat.DECIMAL,
                text: '%1.',
                alignment: AlignmentType.LEFT,
                style: {
                  paragraph: {
                    indent: { left: 480, hanging: 260 },
                  },
                },
              },
            ],
          })
        }
        for (const item of block.items) {
          children.push(
            new Paragraph({
              numbering: { reference, level: 0 },
              spacing: { after: 60, line: 264 },
              children: buildTextRuns(item),
            }),
          )
        }
        children.push(new Paragraph({ spacing: { after: 60 }, children: [] }))
        break
      }
      case 'table': {
        const colWidths = computeDocxColWidths(
          block.headers.length,
          block.columnWidths,
        )
        const thinBorder = {
          style: BorderStyle.SINGLE,
          size: 4,
          color: COLORS.hairline,
        }
        const headerBottom = {
          style: BorderStyle.SINGLE,
          size: 6,
          color: COLORS.muted,
        }
        const noBorder = {
          style: BorderStyle.NONE,
          size: 0,
          color: 'FFFFFF',
        }
        const tableRows: TableRow[] = [
          new TableRow({
            tableHeader: true,
            cantSplit: true,
            children: block.headers.map(
              (header, colIdx) =>
                new TableCell({
                  width: { size: colWidths[colIdx], type: WidthType.DXA },
                  shading: {
                    fill: COLORS.headerFill,
                    type: ShadingType.CLEAR,
                  },
                  margins: { top: 90, bottom: 90, left: 120, right: 120 },
                  borders: {
                    top: thinBorder,
                    bottom: headerBottom,
                    left: noBorder,
                    right: noBorder,
                  },
                  children: [
                    new Paragraph({
                      spacing: { after: 0 },
                      children: [
                        new TextRun({
                          text: header,
                          bold: true,
                          font: FONT_FAMILY,
                          size: 19,
                          color: COLORS.ink,
                        }),
                      ],
                    }),
                  ],
                }),
            ),
          }),
          ...block.rows.map(
            (row) =>
              new TableRow({
                cantSplit: true,
                children: block.headers.map(
                  (_, colIdx) =>
                    new TableCell({
                      width: { size: colWidths[colIdx], type: WidthType.DXA },
                      margins: { top: 80, bottom: 80, left: 120, right: 120 },
                      borders: {
                        top: noBorder,
                        bottom: thinBorder,
                        left: noBorder,
                        right: noBorder,
                      },
                      children: [
                        new Paragraph({
                          spacing: { after: 0 },
                          children: [
                            new TextRun({
                              text: row[colIdx] ?? '',
                              font: FONT_FAMILY,
                              size: 19,
                              color: COLORS.body,
                            }),
                          ],
                        }),
                      ],
                    }),
                ),
              }),
          ),
        ]
        children.push(
          new Table({
            width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
            columnWidths: colWidths,
            rows: tableRows,
          }),
        )
        children.push(new Paragraph({ spacing: { after: 120 }, children: [] }))
        break
      }
      case 'callout': {
        const calloutParagraphs: Paragraph[] = []
        if (block.title) {
          calloutParagraphs.push(
            new Paragraph({
              spacing: { after: 60 },
              children: [
                new TextRun({
                  text: block.title,
                  bold: true,
                  font: FONT_FAMILY,
                  size: 20,
                  color: COLORS.ink,
                }),
              ],
            }),
          )
        }
        calloutParagraphs.push(
          new Paragraph({
            spacing: { after: 0, line: 260 },
            children: buildTextRuns(block.text, 20),
          }),
        )
        children.push(
          new Table({
            width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
            columnWidths: [CONTENT_WIDTH_TWIPS],
            rows: [
              new TableRow({
                cantSplit: true,
                children: [
                  new TableCell({
                    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
                    shading: {
                      fill: COLORS.calloutFill,
                      type: ShadingType.CLEAR,
                    },
                    margins: { top: 120, bottom: 120, left: 180, right: 160 },
                    borders: {
                      top: {
                        style: BorderStyle.NONE,
                        size: 0,
                        color: 'FFFFFF',
                      },
                      bottom: {
                        style: BorderStyle.NONE,
                        size: 0,
                        color: 'FFFFFF',
                      },
                      right: {
                        style: BorderStyle.NONE,
                        size: 0,
                        color: 'FFFFFF',
                      },
                      left: {
                        style: BorderStyle.SINGLE,
                        size: 18,
                        color: COLORS.accent,
                      },
                    },
                    children: calloutParagraphs,
                  }),
                ],
              }),
            ],
          }),
        )
        children.push(new Paragraph({ spacing: { after: 120 }, children: [] }))
        break
      }
      case 'divider': {
        children.push(
          new Paragraph({
            spacing: { before: 80, after: 120 },
            border: {
              bottom: {
                style: BorderStyle.SINGLE,
                size: 4,
                color: COLORS.hairline,
                space: 4,
              },
            },
            children: [],
          }),
        )
        break
      }
      case 'page-break': {
        children.push(new Paragraph({ children: [new PageBreak()] }))
        break
      }
      case 'letter-header': {
        const senderLines = block.sender ?? []
        const half = Math.floor(CONTENT_WIDTH_TWIPS / 2)
        const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
        children.push(
          new Table({
            width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
            columnWidths: [half, CONTENT_WIDTH_TWIPS - half],
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    width: { size: half, type: WidthType.DXA },
                    borders: {
                      top: noBorder,
                      left: noBorder,
                      right: noBorder,
                      bottom: {
                        style: BorderStyle.SINGLE,
                        size: 6,
                        color: COLORS.hairline,
                      },
                    },
                    margins: { bottom: 120, top: 0, left: 0, right: 120 },
                    children:
                      senderLines.length > 0
                        ? senderLines.map(
                            (line, idx) =>
                              new Paragraph({
                                spacing: { after: 20 },
                                children: [
                                  new TextRun({
                                    text: line,
                                    bold: idx === 0,
                                    font: FONT_FAMILY,
                                    size: idx === 0 ? 22 : 18,
                                    color:
                                      idx === 0 ? COLORS.ink : COLORS.muted,
                                  }),
                                ],
                              }),
                          )
                        : [new Paragraph({ children: [] })],
                  }),
                  new TableCell({
                    width: {
                      size: CONTENT_WIDTH_TWIPS - half,
                      type: WidthType.DXA,
                    },
                    borders: {
                      top: noBorder,
                      left: noBorder,
                      right: noBorder,
                      bottom: {
                        style: BorderStyle.SINGLE,
                        size: 6,
                        color: COLORS.hairline,
                      },
                    },
                    margins: { bottom: 120, top: 0, left: 120, right: 0 },
                    children: block.date
                      ? [
                          new Paragraph({
                            alignment: AlignmentType.RIGHT,
                            children: [
                              new TextRun({
                                text: block.date,
                                font: FONT_FAMILY,
                                size: 19,
                                color: COLORS.muted,
                              }),
                            ],
                          }),
                        ]
                      : [new Paragraph({ children: [] })],
                  }),
                ],
              }),
            ],
          }),
        )
        children.push(new Paragraph({ spacing: { after: 140 }, children: [] }))
        if (block.recipient && block.recipient.length > 0) {
          for (const line of block.recipient) {
            children.push(
              new Paragraph({
                spacing: { after: 20 },
                children: [
                  new TextRun({
                    text: line,
                    font: FONT_FAMILY,
                    size: 21,
                    color: COLORS.body,
                  }),
                ],
              }),
            )
          }
          children.push(
            new Paragraph({ spacing: { after: 100 }, children: [] }),
          )
        }
        if (block.subject) {
          children.push(
            new Paragraph({
              spacing: { after: 160 },
              children: [
                new TextRun({
                  text: block.subject,
                  bold: true,
                  font: FONT_FAMILY,
                  size: 21,
                  color: COLORS.ink,
                }),
              ],
            }),
          )
        }
        break
      }
      case 'signature-block': {
        const count = block.parties.length
        const colWidths = computeDocxColWidths(count)
        const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
        children.push(
          new Paragraph({ spacing: { before: 160, after: 40 }, children: [] }),
        )
        children.push(
          new Table({
            width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
            columnWidths: colWidths,
            rows: [
              new TableRow({
                cantSplit: true,
                children: block.parties.map(
                  (party, idx) =>
                    new TableCell({
                      width: { size: colWidths[idx], type: WidthType.DXA },
                      borders: {
                        top: noBorder,
                        bottom: noBorder,
                        left: noBorder,
                        right: noBorder,
                      },
                      margins: { top: 60, bottom: 60, left: 0, right: 160 },
                      children: [
                        new Paragraph({
                          spacing: { after: 640 },
                          children: [
                            new TextRun({
                              text: party.label,
                              font: FONT_FAMILY,
                              size: 19,
                              color: COLORS.muted,
                            }),
                          ],
                        }),
                        new Paragraph({
                          spacing: { after: 40 },
                          border: {
                            bottom: {
                              style: BorderStyle.SINGLE,
                              size: 4,
                              color: COLORS.muted,
                              space: 2,
                            },
                          },
                          children: [
                            new TextRun({
                              text: party.name ?? ' ',
                              bold: Boolean(party.name),
                              font: FONT_FAMILY,
                              size: 20,
                              color: COLORS.ink,
                            }),
                          ],
                        }),
                        ...(party.role
                          ? [
                              new Paragraph({
                                spacing: { after: 0 },
                                children: [
                                  new TextRun({
                                    text: party.role,
                                    font: FONT_FAMILY,
                                    size: 18,
                                    color: COLORS.muted,
                                  }),
                                ],
                              }),
                            ]
                          : []),
                      ],
                    }),
                ),
              }),
            ],
          }),
        )
        break
      }
    }
  }

  const headers = spec.headerText
    ? {
        default: new Header({
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              children: [
                new TextRun({
                  text: spec.headerText,
                  font: FONT_FAMILY,
                  size: 16,
                  color: COLORS.subtle,
                }),
              ],
            }),
          ],
        }),
      }
    : undefined

  const footerChildren: TextRun[] = []
  if (spec.footerText) {
    footerChildren.push(
      new TextRun({
        text: showPageNumbers ? `${spec.footerText}  ·  ` : spec.footerText,
        font: FONT_FAMILY,
        size: 16,
        color: COLORS.subtle,
      }),
    )
  }
  if (showPageNumbers) {
    footerChildren.push(
      new TextRun({
        text: spec.language === 'en' ? 'Page ' : 'Halaman ',
        font: FONT_FAMILY,
        size: 16,
        color: COLORS.subtle,
      }),
      new TextRun({
        children: [PageNumber.CURRENT],
        font: FONT_FAMILY,
        size: 16,
        color: COLORS.subtle,
      }),
      new TextRun({
        text: spec.language === 'en' ? ' of ' : ' dari ',
        font: FONT_FAMILY,
        size: 16,
        color: COLORS.subtle,
      }),
      new TextRun({
        children: [PageNumber.TOTAL_PAGES],
        font: FONT_FAMILY,
        size: 16,
        color: COLORS.subtle,
      }),
    )
  }

  const footers =
    footerChildren.length > 0
      ? {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: spec.footerText
                  ? AlignmentType.LEFT
                  : AlignmentType.RIGHT,
                border: {
                  top: {
                    style: BorderStyle.SINGLE,
                    size: 4,
                    color: COLORS.hairline,
                    space: 4,
                  },
                },
                children: footerChildren,
              }),
            ],
          }),
        }
      : undefined

  const doc = new Document({
    title: spec.title,
    subject: spec.metadata?.subject ?? spec.subtitle ?? spec.title,
    creator: spec.metadata?.author ?? 'ZonaLLM',
    keywords: spec.metadata?.keywords?.join(', '),
    numbering: {
      config: numberingConfigs,
    },
    styles: {
      default: {
        document: {
          run: {
            font: FONT_FAMILY,
            size: 21,
            color: COLORS.body,
          },
        },
        heading1: {
          run: {
            font: FONT_FAMILY,
            size: 28,
            bold: true,
            color: COLORS.ink,
          },
        },
        heading2: {
          run: {
            font: FONT_FAMILY,
            size: 24,
            bold: true,
            color: COLORS.ink,
          },
        },
        heading3: {
          run: {
            font: FONT_FAMILY,
            size: 22,
            bold: true,
            color: COLORS.ink,
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: A4_WIDTH_TWIPS,
              height: A4_HEIGHT_TWIPS,
            },
            margin: {
              top: DEFAULT_MARGIN_TWIPS,
              bottom: DEFAULT_MARGIN_TWIPS,
              left: DEFAULT_MARGIN_TWIPS,
              right: DEFAULT_MARGIN_TWIPS,
            },
          },
        },
        headers,
        footers,
        children,
      },
    ],
  })

  const bytes = await Packer.toBuffer(doc)
  return Buffer.from(bytes)
}
