/**
 * One language's queries: an entry for the current revision of its grammar
 * and one for the revision before it, each naming the revision it was written
 * for. A `@lumis-sh/wasm-*` parser package imports its language's file and
 * exports it as the `queries` of that language.
 */
declare const queries: {
  language: string
  entries: {
    revision: string
    format?: number
    highlights: string
    injections?: string
    locals?: string
    brackets?: string
    outline?: string
  }[]
}

export default queries
