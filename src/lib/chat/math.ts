import type { Options as RehypeKatexOptions } from 'rehype-katex'
import type { Options as RemarkMathOptions } from 'remark-math'

// Single-dollar math is disabled so currency like "$5 dan $10" stays text.
// Models are instructed to delimit inline and block math with `$$`.
export const chatMathRemarkOptions: RemarkMathOptions = {
  singleDollarTextMath: false,
}

// KaTeX renders after sanitize, so it must never emit links or HTML.
export const chatMathOptions: RehypeKatexOptions = {
  trust: false,
  strict: 'ignore',
  maxSize: 20,
  maxExpand: 1000,
  errorColor: 'var(--coral)',
}
