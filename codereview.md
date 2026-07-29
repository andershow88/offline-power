# Code Review — Offline Document Power

**Review date:** 2026-07-27  
**Review type:** Fresh review plus comparison with the previous `codereview.md`  
**Scope:** Current source code, with priority on local upload, parsing, chunk indexing, document retrieval, grounded answers, normal chat, persistence, recovery, supporting panels, and packaging.  
**Constraint:** No application code was changed. Only this report was replaced.

## Executive verdict

The project remains suitable for normal personal and local use. The changes made since the previous review improve several real workflows:

- directly naming a document now restricts retrieval to that attachment;
- comparisons between two to four large documents now receive passages from every document;
- common English greetings, jokes, simple arithmetic, and assistant questions route to normal chat;
- small inlined documents now produce Sources entries;
- the README now describes the current retrieval architecture and bundled models;
- a smaller 1.7B model is available as the default for fresh, low-memory installations.

The main focused workflow—upload a normal text-based document and ask a specific question—looks healthy. All automated checks passed, and the local server starts correctly.

The project still has two high-impact answer-quality limitations:

1. broad and exhaustive questions over large documents still see only eight selected passages;
2. semantic search still returns the mathematically closest passages even when none are meaningfully relevant.

For local exploratory use, leaving the project as it is remains reasonable. Important answers should still be checked against Sources and the original document. Broad summaries, complete lists, and claims that something is absent should not be treated as guaranteed.

## Verification performed

| Check | Result |
|---|---|
| `npm test` | **Pass — 51/51 tests** |
| `npm run typecheck` | **Pass** |
| Production Vite build | **Pass**, using a temporary output directory |
| Local server startup | **Pass** |
| `/api/health` smoke test | **Pass** |
| `/api/state` smoke test | **Pass** |
| Current store/library reconciliation | Empty store and library; no inconsistent live document references |
| Real GGUF answer generation | Not run; loading a multi-GB model was unnecessary for this static and workflow review |
| Installer build | Not run; it is platform-specific and would create large generated artifacts |

The health endpoint correctly reported all three chat models, the saved 4B selection for this existing installation, no loaded model, and no pending embeddings. The new 1.7B default correctly applies only to fresh installations.

## Previous review comparison

### Status summary

| Status | Count |
|---|---:|
| Fixed | 2 |
| Partially fixed | 2 |
| Still open | 10 |

### Finding-by-finding comparison

| Previous finding | Current status | Current assessment |
|---|---|---|
| H-01 — Large summaries/exhaustive requests see only eight passages | **Still open** | Retrieval is still fixed at eight passages. The README now admits this limitation, but the built-in suggestions still offer complete-sounding summary/list requests. |
| H-02 — Named files and comparisons are not scoped correctly | **Partially fixed** | Direct filename scoping is fixed. Comparison quotas work for two to four documents, but five to ten documents can still be omitted. Non-English comparison wording is not detected. |
| H-03 — No semantic relevance threshold | **Still open** | Vector ranking and reciprocal-rank fusion still return top results without a meaningful minimum relevance state. |
| M-01 — Normal chat inside document chats retrieves documents | **Partially fixed** | A small English small-talk whitelist is fixed and tested. General non-document tasks and most non-English conversation still retrieve documents. |
| M-02 — Broken/missing indexes leave apparently attached documents | **Still open** | Startup still drops inconsistent library entries without marking the chat attachment unavailable. |
| M-03 — Small-document answers have no Sources panel | **Fixed** | Inline pages now create Sources entries. Full verification remains limited by source truncation and the collapsed UI. |
| M-04 — Failed embedding has no retry or visible failure state | **Still open** | Failures remain console-only and can leave “indexing…” indefinitely until restart. |
| M-05 — Successful API response does not guarantee persistence | **Still open** | Store write failures remain console-only after the API has already reported success. |
| M-06 — README describes the old architecture and wrong models | **Fixed** | The README now documents retrieval and the current 1.7B/4B/8B models. A few smaller documentation inconsistencies remain. |
| L-01 — Deduplicated content can cite the first filename | **Still open** | Retrieval still uses the filename stored in the shared content manifest. |
| L-02 — Prompt construction is outside rollback handling | **Still open** | `buildPrompt()` still runs after saving the user message but before the stream error/rollback `try`. |
| L-03 — Low-context fallback has incomplete prompt budgeting | **Still open** | History and output budgets are unchanged. |
| L-04 — Upload limit does not bound extracted size/parser work | **Still open** | The 30 MB raw limit remains the only resource limit. |
| L-05 — Sources cannot expand to the complete supplied passage | **Still open** | Source cards remain visually limited to three lines and are not expandable. |

## Current finding count

The counts below describe the current project after considering the fixes, not the historical total.

| Severity | Count | Local-project meaning |
|---|---:|---|
| Critical | 0 | Catastrophic core failure or unrecoverable project-wide data loss |
| High | 2 | A normal document-analysis request can produce materially incomplete or misleading results |
| Medium | 5 | A supported workflow or recovery path can visibly behave incorrectly |
| Low | 8 | Edge case, secondary feature error, documentation mismatch, or maintainability concern |

## High-severity current findings

### H-01 — Large-document summaries and exhaustive lists still see only eight passages

**Category:** Core retrieval correctness  
**Previous status:** Open; unchanged  
**Evidence:** `server/index.ts:208-214`, `server/index.ts:281-348`, `src/components/ChatView.tsx:91`

Documents whose combined indexed size exceeds approximately 4,000 tokens use `TOP_K = 8`. This is efficient and appropriate for a focused question, but it cannot provide complete coverage for:

- “Summarize the entire document”
- “List every requirement”
- “Find all dates and amounts”
- “Describe everything the document says about this topic”

The model cannot disclose what it never received. It can therefore produce a fluent answer that looks complete while omitting most of the document.

The README now honestly calls a broad answer an overview, which is an improvement. The installed UI still suggests “Summarize this document,” “What are the key points?” and “List all important dates and numbers” without the same qualification.

**Impact:** Focused Q&A remains good; whole-document and exhaustive workflows remain unreliable on large files.

**Suggested direction:** Detect broad/coverage language and use a separate multi-stage workflow that visits every section or document partition. Label top-eight answers as passage-based overviews.

### H-02 — Semantic retrieval has no meaningful “no relevant result” state

**Category:** Grounding and negative-answer reliability  
**Previous status:** Open; unchanged  
**Evidence:** `server/library.ts:319-378`, `server/index.ts:331-347`, `help/understanding-answers.md:27-29`

Vector search scores every embedded chunk, sorts the scores, and returns the highest-ranked candidates. There is no similarity floor, lexical evidence requirement, or confidence state.

Every question has a mathematically nearest chunk, even when the document contains nothing relevant. Those chunks are framed to the model as passages found for the question. The system prompt tells the model not to guess, but it cannot prove that information is absent from a large document after seeing only eight arbitrary closest passages.

**Impact:** An unrelated or absent-answer question can receive plausible but irrelevant evidence. “Not found” also cannot be interpreted as a complete-document absence check.

**Suggested direction:** Calibrate a conservative relevance threshold, keep lexical evidence in the decision, and distinguish:

- relevant passages found;
- weak/uncertain matches;
- no reliable passage found;
- exhaustive scan confirmed absence.

## Medium-severity current findings

### M-01 — Comparison coverage fails for five to ten documents

**Category:** Multi-document workflow  
**Previous relation:** Residual part of previous H-02  
**Evidence:** `server/index.ts:303-330`, `server/router.ts:90-93`

For comparisons, the code calculates:

```text
perDoc = max(2, floor(8 / documentCount))
```

It then retrieves that quota sequentially from every document and finally truncates the combined list to eight.

This works for two to four documents:

| Documents | Initial hits | Result |
|---:|---:|---|
| 2 | 4 | both represented |
| 3 | 6 | all represented |
| 4 | 8 | all represented |

It fails beyond four:

| Documents | Initial hits | After `slice(0, 8)` |
|---:|---:|---|
| 5 | 10 | the fifth document can be removed |
| 8 | 16 | only the first four may remain |
| 10 | 20 | only the first four may remain |

The code comment says the comparison gets a guaranteed quota from every document, but this guarantee is false for the supported five-to-ten-document range.

Comparison detection is also English-only. German requests such as “Vergleiche die Dokumente” and “Was sind die Unterschiede?” use ordinary global retrieval rather than the quota path.

**Suggested direction:** Allocate at least one slot per document when there are up to eight documents. For nine or ten documents, either raise the comparison passage budget, run comparison in batches, or clearly state that complete coverage requires fewer files. Add supported-language comparison terms.

### M-02 — Normal-chat routing is still a narrow English whitelist

**Category:** Conversation routing  
**Previous status:** Partially fixed M-01  
**Evidence:** `server/router.ts:45-92`

The new rules correctly route examples such as:

- “How are you?”
- “Tell me a joke”
- “What is 2 + 2?”
- “Who are you?”
- “Thanks”

Other normal requests still retrieve document passages when attachments exist:

| Request | Current route |
|---|---|
| “Explain quantum mechanics” | retrieve |
| “Write a poem about summer” | retrieve |
| “Translate hello into German” | retrieve |
| “Wie geht es dir?” | retrieve |
| “Erzähl mir einen Witz” | retrieve |
| “Mach deine letzte Antwort kürzer” | retrieve |

This is especially visible because the system prompt promises to answer in the user’s language, while routing logic is primarily English.

**Suggested direction:** Add a clear per-message “Use documents” mode or a broader multilingual intent strategy. A user control is more predictable than continuously expanding regex lists.

### M-03 — Broken index data can silently turn a document answer into general chat

**Category:** Recovery and consistency  
**Previous status:** Open M-02  
**Evidence:** `server/library.ts:86-105`, `server/library.ts:296-303`, `server/index.ts:263-275`

An unreadable library manifest causes initialization to return with an empty in-memory library. An inconsistent chunk file causes that document to be dropped. Chat metadata remains unchanged, so the UI still shows the document as attached.

`buildPrompt()` silently excludes attachments missing from `docInfo()`. If no valid document remains, the router is told there are no documents and can answer from general model knowledge. A missing `pages.json` also becomes an empty array; a small document can be framed as complete with no text.

**Impact:** The user can believe an attached document was used when it was not.

**Suggested direction:** Reconcile attachments at startup, mark unavailable documents in public app state, block grounded answers for the broken attachment, and offer re-upload.

### M-04 — Semantic indexing failures remain stuck and invisible

**Category:** Background indexing reliability  
**Previous status:** Open M-04  
**Evidence:** `server/library.ts:124-173`, `src/components/LibraryPanel.tsx:176-205`

Embedding errors are logged and absorbed. No retry is scheduled and no failed status is persisted. `pendingEmbeds()` continues to count the document, so the UI can show “indexing…” permanently.

Keyword search still works, which makes this a degradation rather than a total failure.

**Suggested direction:** Track queued/running/failed states, retry a small number of times with backoff, expose the local error, and provide a retry button.

### M-05 — Store write failures are not reported to the user

**Category:** Persistence  
**Previous status:** Open M-05  
**Evidence:** `server/store.ts:95-127`, `server/store.ts:197-210`

Mutations update memory and return success before the debounced disk write. If writing or renaming `store.json` fails, the error is only logged. The current session continues to display the new chats and answers, but they can disappear after restart.

Atomic rename and shutdown flushing already protect normal operation well. This finding concerns disk-full, permission, or filesystem failures.

**Suggested direction:** Retain a dirty/error state until saving succeeds, expose it through health, and show a persistent warning in the UI.

## Low-severity current findings

### L-01 — Deduplicated document content can use another filename in citations

**Category:** Citation metadata  
**Previous status:** Open L-01  
**Evidence:** `server/library.ts:260-265`, `server/library.ts:276-284`, `server/library.ts:367-374`

Content deduplication reuses the first manifest record, including its filename. A later attachment with identical extracted text but a different name displays the new name in the chat, while retrieval Sources can use the old name.

**Suggested direction:** Store content independently of attachment display names and resolve the name from the active chat.

### L-02 — Prompt construction remains outside ask rollback handling

**Category:** Error handling  
**Previous status:** Open L-02  
**Evidence:** `server/index.ts:796-822`, `server/index.ts:860-895`

The user message is persisted before `await buildPrompt(chat)`. The rollback-aware `try/catch` starts afterward. If prompt construction unexpectedly throws, the question can remain stored without an assistant answer.

Most current retrieval failures are caught internally, so this is a rare path.

**Suggested direction:** Put prompt construction inside the same rollback block or build before committing the user message.

### L-03 — Low-context fallback still has fragile history and output budgeting

**Category:** Context management  
**Previous status:** Open L-03  
**Evidence:** `server/engine.ts:32-33`, `server/engine.ts:199-221`, `server/engine.ts:359-366`, `server/index.ts:246-260`

The engine can fall back to an 8,192-token context. History gets only 15% of context, and the current message is subtracted from that allowance. If the most recent answer is too large, history collection stops completely, which can break “make that shorter” follow-ups.

The maximum document/input and 4,096-token output budgets are also not explicitly balanced against the negotiated low context.

**Suggested direction:** Reserve system and output space first, derive document/history budgets from what remains, and preserve the immediate turn required by a back-reference.

### L-04 — Raw upload size does not bound extraction work

**Category:** Resource handling  
**Previous status:** Open L-04  
**Evidence:** `server/index.ts:493-519`, `server/parse.ts:55-105`

A 30 MB compressed DOCX or complex PDF can expand to much more text or expensive parsing work. There is no extracted-character/page limit, parser timeout, or upload cancellation.

For trusted personal documents this is usually acceptable.

**Suggested direction:** Add generous extracted-size/page limits and a clean cancellation/complexity error.

### L-05 — Small-document Sources now exist, but verification is still incomplete

**Category:** Source verification UX  
**Previous relation:** M-03 fixed; L-05 remains  
**Evidence:** `server/index.ts:285-301`, `src/components/ChatView.tsx:49-75`, `help/understanding-answers.md:11-15`

The previous missing Sources panel is fixed. Each inline page now creates a Source, but:

- stored source text is cut to 1,200 characters even though the model receives the full page;
- the UI visually clamps each source to three lines;
- source cards cannot expand;
- empty PDF pages also create empty Source entries;
- a very long sparse PDF can create a large number of Source cards despite having few tokens.

The help still says clicking a passage reveals the exact original text, but the cards are not clickable.

**Suggested direction:** Store or load the complete cited page on demand, omit empty pages, and make cards expandable.

### L-06 — Per-document usage statistics count attachments that were not searched

**Category:** Dashboard statistics  
**New finding**  
**Evidence:** `server/index.ts:353-358`, `server/index.ts:842-847`, `server/stats.ts:58-77`

`buildPrompt()` returns `docNames: docs.map(...)`, meaning all valid attachments. This value is recorded whenever retrieval occurs, even when direct filename matching restricted the actual search to one document.

**Impact:** “Documents by usage” can show every attachment as used for a question that searched only one file.

**Suggested direction:** Return and record the actual target document names or the documents represented in Sources.

### L-07 — Comparison retrieval embeds the same query repeatedly

**Category:** Performance  
**New finding**  
**Evidence:** `server/index.ts:306-329`, `server/library.ts:342-353`

The comparison path calls `searchPassages()` once per document and once more globally. Every call with vectors runs `embedQuery(question)` again.

A four-document comparison can embed the identical query five times; a ten-document comparison can do it eleven times. The measured embed time is small on the development machine, but this is unnecessary work and adds latency on slower hardware.

**Suggested direction:** Embed the query once and reuse the vector across per-document and global rankings.

### L-08 — New documentation and Architecture panel contain smaller factual mismatches

**Category:** Documentation and supporting UI  
**New finding**  
**Evidence:** `README.md:50-62`, `help/performance-and-models.md:7-13`, `src/components/ArchitecturePanel.tsx:204-231`, `src/App.tsx:132-138`

The major README mismatch is fixed. Remaining smaller issues include:

- help says “two AI models” and then lists three;
- README says there is “no practical size limit,” while the app has a 30 MB per-file limit;
- Architecture describes a “40,960-token context ladder” although the ladder can negotiate 32K, 16K, or 8K;
- the Architecture macOS storage path conflicts with the README and omits the `data` subfolder;
- the old `doc.truncated` tooltip still says only the beginning is used, although current uploads always use retrieval and set `truncated: false`;
- Architecture says Sources verify every claim, which the application cannot guarantee automatically.

These do not break the main workflow but can confuse troubleshooting.

## Performance comparison with the previous version

The recent changes are mostly neutral or positive for normal performance:

- **Faster:** Direct filename matching searches fewer documents.
- **Faster:** Common small-talk avoids unnecessary retrieval.
- **Neutral:** Adding Sources for ordinary small documents adds only a small response/store overhead.
- **Slower only for comparisons:** The per-document quota improves correctness but repeats the same query embedding and performs several searches.
- **Faster on low-memory fresh installs:** The new 1.7B default loads faster and uses less memory, with an intentional answer-quality tradeoff.

Nothing in the new code makes focused single-document questions materially slower.

## Test coverage assessment

The five new router tests correctly protect:

- direct filename matching;
- unnamed document targeting;
- English comparison detection;
- common English small-talk;
- document-flavored phrases that must still retrieve.

The suite still does not cover the complete application workflows that produced the remaining findings:

- upload → chunk → persist → restart → search;
- comparison coverage with five to ten documents;
- German or other non-English routing;
- relevance/no-match behavior;
- missing manifest/chunks/pages sidecars;
- embedding retry/failure state;
- persistence write failure;
- small-document source completeness;
- prompt-construction rollback;
- real model citation behavior;
- packaged Electron startup.

## What remains implemented well

- The project is fully local by design and blocks unintended renderer network access.
- The server binds to loopback and rejects foreign Host headers.
- Upload parsing produces useful errors for damaged/password-protected PDFs and damaged DOCX files.
- PDF resources are released reliably.
- Chunking is page-aware, deterministic, overlapping, and heading-aware.
- BM25 handling of technical identifiers is thoughtful and tested.
- Keyword search is immediately usable before embeddings finish.
- Sidecar library storage avoids rewriting entire documents with every chat message.
- Manifest and store writes use temporary files and atomic rename.
- Duplicate content is reference-counted across chats.
- Generation stop/abort behavior preserves meaningful partial answers.
- Missing model files are surfaced before questions are committed.
- Existing installations preserve their selected model when the fresh-install default changes.
- The local server, state endpoint, health endpoint, frontend build, type check, and full test suite all pass.

## Recommended priority

1. Add a complete-coverage workflow for broad summaries and exhaustive requests.
2. Add a relevance/no-match state for semantic retrieval.
3. Correct comparison allocation for five to ten documents and multilingual wording.
4. Make chat/document mode more predictable than a regex whitelist.
5. Surface broken attachments, failed embeddings, and failed persistence.
6. Make Sources complete and expandable.
7. Add integration tests around the actual upload-to-answer workflow.
8. Clean up the low-severity statistics, repeated embedding, and documentation mismatches.

## Practical conclusion

It is still fine to leave the project as it is for local use when the normal pattern is:

1. upload one or a few ordinary text-based documents;
2. ask focused questions;
3. inspect Sources;
4. verify important claims in the original file.

The latest changes make named-document questions and common English chat behavior better than in the previous review. The remaining high findings are not crashes or performance failures; they are limits on how complete and trustworthy an answer can be when only a few retrieved passages represent a large document.
