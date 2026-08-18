/**
 * Decides, per message, whether a question needs document retrieval or is a
 * normal conversation turn (follow-up writing task, free chat). Pure and
 * deterministic — no model call, so routing costs nothing.
 *
 * Rules, in priority order:
 *   1. no documents in the chat            → chat
 *   2. explicit "ignore the documents"     → chat
 *   3. explicit document reference/search  → retrieve
 *   4. transform task on the conversation  → chat (write/summarize/rewrite …)
 *   5. default in a document chat          → retrieve (safest: grounded)
 *
 * Sources shown under an answer = documents were used; no Sources = they
 * weren't. The system prompt only applies document rules when passages are
 * present, so chat-routed turns behave like normal conversation.
 */

export interface RouteInput {
  question: string
  hasDocs: boolean
  hasHistory: boolean
  /** names of the attached documents, for direct-mention detection */
  docNames: string[]
  /** Chat mode: the user chose free conversation — never retrieve. */
  forceChat?: boolean
}

export interface RouteDecision {
  route: 'retrieve' | 'chat'
  reason:
    | 'no-documents'
    | 'mode-chat'
    | 'explicit-ignore'
    | 'doc-reference'
    | 'smalltalk'
    | 'follow-up-task'
    | 'default-docs'
  /** attached documents the question names directly — retrieval is restricted to them */
  matchedDocs: string[]
}

// The ignore words must target the documents themselves — a bare "without",
// "skip" or "forget" inside a spec question ("run without coolant", "skip step
// 3") must NOT suppress retrieval. Review finding, verified by execution.
const IGNORE_DOCS =
  /\b(?:without|ignor(?:e|ing)|forget(?:ting)?(?:\s+about)?|skip(?:ping)?|don'?t\s+(?:use|search|look\s+at))\s+(?:using\s+)?(?:the\s+|my\s+|any\s+)?(?:document|doc|file|pdf|source|attachment)s?\b|\bjust\s+(?:chat|talk)\b|\bno\s+(?:document\s+)?search\b/i

const DOC_NOUNS =
  /\b(?:documents?|docs?|files?|pdfs?|manuals?|handbooks?|attachments?|sources?|pages?|sections?|chapters?|paragraphs?|specs?|specifications?|reports? you (?:have|were given))\b/i

const SEARCH_VERBS =
  /\b(?:search|look\s?up|find|locate|quote|cite|where (?:is|does|are)|according to|what does .{0,40}\bsay\b)/i

const CITATION_REF = /(?:\bp\.?\s?\d+|§\s?\d|\bpage\s+\d+|\bsection\s+\d)/i

const TRANSFORM_VERBS =
  /\b(?:write|draft|compose|rewrite|rephrase|reword|shorten|condense|expand|translate|format|convert|turn (?:this|that|it)|make (?:this|that|it|a list|an? email|a report)|summari[sz]e|create an?|list the)\b/i

const BACK_REFS =
  /\b(?:that|this|it|your (?:last |previous )?(?:answer|response|summary|reply)|the (?:answer|summary|list|email|report|text) (?:above|you)|above|previously|earlier)\b/i

// conservative standalone-conversation patterns: greetings, thanks, jokes,
// simple arithmetic, questions about the assistant itself (review M-01)
const SMALLTALK =
  /^(?:hi|hello|hey|good (?:morning|afternoon|evening)|how are you|how'?s it going|thanks?|thank you|danke)\b|\btell me a joke\b|^(?:what is|what'?s)\s+\d+\s*[+\-*/x]\s*\d+|^(?:who are you|what can you do|what are you)\b/i

export function decideRoute(input: RouteInput): RouteDecision {
  const q = input.question

  // the Chat section of the app talks to the model directly, always
  if (input.forceChat) return { route: 'chat', reason: 'mode-chat', matchedDocs: [] }

  if (!input.hasDocs) return { route: 'chat', reason: 'no-documents', matchedDocs: [] }

  if (IGNORE_DOCS.test(q)) return { route: 'chat', reason: 'explicit-ignore', matchedDocs: [] }

  // direct mentions of attached documents by (partial) name — a named file
  // restricts the search to exactly those documents (review H-02)
  const matchedDocs = input.docNames.filter((name) => {
    const base = name.replace(/\.[^.]+$/, '')
    return base.length >= 5 && q.toLowerCase().includes(base.toLowerCase().slice(0, Math.min(base.length, 24)))
  })
  if (matchedDocs.length || DOC_NOUNS.test(q) || SEARCH_VERBS.test(q) || CITATION_REF.test(q)) {
    return { route: 'retrieve', reason: 'doc-reference', matchedDocs }
  }

  // pure conversation that happens to occur inside a document chat
  if (SMALLTALK.test(q.trim())) return { route: 'chat', reason: 'smalltalk', matchedDocs: [] }

  // "write an email about that", "summarize your last answer", "make it shorter" —
  // tasks over the conversation itself. An explicit back-reference is required:
  // a bare imperative like "List the operating temperature limits" is a document
  // request and must retrieve (review finding — the old no-question-mark branch
  // misrouted exactly those).
  if (input.hasHistory && TRANSFORM_VERBS.test(q) && BACK_REFS.test(q)) {
    return { route: 'chat', reason: 'follow-up-task', matchedDocs: [] }
  }

  return { route: 'retrieve', reason: 'default-docs', matchedDocs: [] }
}

/** Comparison-style questions need passages from EVERY document, not a global top-8. */
export function isComparison(question: string): boolean {
  // English and German — the built-in German suggestion chip says "Vergleiche
  // die Dokumente", which must trigger the per-document quota too (review M-09)
  return /\b(?:compare|comparison|difference|differences|differ|versus|vs\.?|vergleich\w*|unterschied\w*|unterscheid\w*|gegenüberstellung)\b/i.test(
    question,
  )
}
