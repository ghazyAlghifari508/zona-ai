import {
  MAX_DOCUMENT_BLOCKS,
  MAX_DOCUMENT_LIST_ITEMS,
  MAX_DOCUMENT_SPEC_BYTES,
  MAX_DOCUMENT_TABLE_COLUMNS,
  MAX_DOCUMENT_TABLE_ROWS,
  MAX_XLSX_COLUMNS_PER_SHEET,
  MAX_XLSX_ROWS_PER_SHEET,
  MAX_XLSX_TOTAL_CELLS,
  MAX_XLSX_WORKSHEETS,
} from './limits'
import { ALLOWED_NUMBER_FORMATS, DOCUMENT_STYLES } from './spec'

const DOCUMENT_SCHEMA_GUIDE = [
  'PDF / DOCX document specification shape:',
  '{"format":"pdf"|"docx","title":"...","subtitle?":"...","fileName?":"laporan.pdf","style":"general|report|proposal|letter|meeting-notes|academic|project-plan","language":"id|en","metadata?":{"author?":"...","subject?":"...","date?":"..."},"headerText?":"...","footerText?":"...","showPageNumbers?":true,"blocks":[...]}',
  'Supported blocks:',
  '- {"type":"heading","level":1|2|3,"text":"..."}',
  '- {"type":"paragraph","text":"plain text" | [{"text":"bold","bold":true},{"text":" normal"}]} (supports bold, italic, underline, code; align?: left|center|right|justify)',
  '- {"type":"list","ordered":true|false,"items":["...", ...]}',
  '- {"type":"table","headers":["Col A","Col B"],"rows":[["v1","v2"]],"columnWidths?":[40,60]} (every row must have same length as headers)',
  '- {"type":"callout","title?":"...","text":"..."}',
  '- {"type":"divider"}',
  '- {"type":"page-break"}',
  '- {"type":"letter-header","sender?":["Org","Address"],"date?":"...","recipient?":["Name"],"subject?":"..."}',
  '- {"type":"signature-block","parties":[{"label":"Pihak Pertama","name?":"...","role?":"..."}]}',
  '',
  'XLSX workbook specification shape:',
  '{"format":"xlsx","title":"...","fileName?":"anggaran.xlsx","style":"general|financial","metadata?":{"author?":"...","subject?":"..."},"worksheets":[{"name":"Sheet1","freezeHeader":true,"columns":[{"header":"Kategori","width":24,"align?":"left|center|right","numFmt?":"..."}],"rows":[["Makanan",800000,750000],["Total",{"formula":"SUM(B2:B2)"},{"formula":"SUM(C2:C2)"}]]}]}',
  'Cell values: string (always literal text, never implicit formula), finite number, boolean, null, {"type":"date","value":"YYYY-MM-DD","numFmt?":"yyyy-mm-dd|dd/mm/yyyy|dd mmm yyyy"}, {"type":"number","value":123,"numFmt?":"...","bold?":true}, {"type":"text","value":"...","bold?":true}, or {"formula":"SUM(B2:B10)","numFmt?":"...","bold?":true}.',
  `Allowed numFmt: ${ALLOWED_NUMBER_FORMATS.join(', ')}.`,
  'Allowed Excel functions ONLY: SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, COUNTIF, SUMIF, IF, AND, OR, NOT, ROUND, ROUNDUP, ROUNDDOWN, ABS, SQRT, POWER, MOD, INT, MEDIAN, SUMPRODUCT, IFERROR, ISBLANK, ISNUMBER. No external workbook references, no macros, no DDE, no WEBSERVICE/HYPERLINK/INDIRECT.',
  'Row 1 is ALWAYS the header row; data starts at row 2. Always verify exact Excel row numbers and column letters in every formula (e.g., if there are 3 data rows, they occupy rows 2..4 and Total is row 5 with SUM(B2:B4)). Never replace dynamic totals/averages/percentages with static numbers when a formula applies.',
  `Limits: max ${MAX_DOCUMENT_SPEC_BYTES} bytes JSON, max ${MAX_DOCUMENT_BLOCKS} blocks, max ${MAX_DOCUMENT_LIST_ITEMS} list items, max ${MAX_DOCUMENT_TABLE_ROWS} table rows x ${MAX_DOCUMENT_TABLE_COLUMNS} cols, max ${MAX_XLSX_WORKSHEETS} worksheets, max ${MAX_XLSX_ROWS_PER_SHEET} rows x ${MAX_XLSX_COLUMNS_PER_SHEET} cols (${MAX_XLSX_TOTAL_CELLS} total cells).`,
  `Styles: ${DOCUMENT_STYLES.join(', ')}.`,
].join('\n')

const DOCUMENT_DECISION_RULES = [
  'Invoke file generation ONLY when the user explicitly asks to create, revise, or convert a downloadable PDF (.pdf), Word (.docx), or Excel (.xlsx) file.',
  'Do NOT generate a file for questions, explanations ("Apa perbedaan PDF dan Word?"), normal data analysis in chat, or requests for code showing how to generate files.',
  'Do NOT fabricate facts, citations, or financial figures as real data. When required facts are missing, either ask concisely or mark illustrative/placeholder values clearly.',
  'Write natural, brief prose in the user language explaining what you produced (never canned boilerplate, never raw JSON specs, never Base64, never fake download URLs).',
  'When revising an existing generated document listed in conversation context, use mode="revise" with its artifactId and versionId and preserve unchanged sections unless asked to remove them. An attached artifact block states `artifactId` and `versionId`; copy those exact values. When converting formats, use mode="convert" with sourceArtifactId, sourceVersionId, and the new format. If multiple documents could match ambiguously, ask the user which one to update instead of guessing.',
  'Generate at most one document per assistant turn.',
].join('\n')

export const DOCUMENT_TOOL_DESCRIPTION = [
  'Generate a real downloadable PDF (.pdf), Word (.docx), or Excel (.xlsx) binary file on the backend and attach it to the assistant response.',
  'For mode="revise" pass sourceArtifactId and sourceVersionId (same format). For mode="convert" pass sourceArtifactId and sourceVersionId (new target format).',
  DOCUMENT_DECISION_RULES,
  DOCUMENT_SCHEMA_GUIDE,
].join('\n')

export function buildNativeDocumentGuide(
  strategy: 'native-tools' | 'structured-text' | 'none',
): string | null {
  if (strategy === 'none') return null
  if (strategy === 'native-tools') {
    return [
      '# Native File Generation (optional)',
      'Use the `generate_document` tool to create, revise, or convert real downloadable PDF, Word (DOCX), and Excel (XLSX) files.',
      'Never emit the document JSON spec inside message text or code blocks; only the tool call carries it.',
      DOCUMENT_DECISION_RULES,
    ].join('\n')
  }
  return [
    '# Native File Generation (optional)',
    'When the user explicitly asks to create, revise, or convert a downloadable PDF, Word (DOCX), or Excel (XLSX) file, write brief natural prose and emit exactly ONE fenced block with info string `zona-document` containing a valid JSON envelope:',
    '{"mode":"create"|"revise"|"convert","sourceArtifactId?":"uuid","sourceVersionId?":"uuid","changeSummary?":"...","document":{...}}',
    'Never use a plain json block for document generation, never include comments or trailing commas, and never show raw document JSON outside the `zona-document` fence.',
    DOCUMENT_DECISION_RULES,
    DOCUMENT_SCHEMA_GUIDE,
  ].join('\n')
}
