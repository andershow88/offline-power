# Code-Review Disposition (CODE_REVIEW.md, 2026-08-18)

Decision record for the external review in `CODE_REVIEW.md`. Every finding was re-verified against the code before acting. Owner decision: implement groups A and B; **group C is deliberately deferred** — the risk of side effects outweighs the everyday benefit for this single-user app.

## Implemented — Group A (safe, no behavioral side effects)

| Finding | Fix |
|---|---|
| **H-01** fresh streamed edit proposals could not be applied | The final stream event now carries the persisted assistant-message id + actual model; the client adopts both. Partial-answer errors carry them too. |
| **M-01** code model lost on restart / dropped from UI state | `store.load()` preserves a valid `codeModel`; the renderer merges model updates instead of replacing the settings object; answer labels use the server-reported model. |
| **M-02** stale 15 s scan cache; Refresh didn't refresh | Every code question invalidates the folder cache first (one fresh scan per question, office extraction stays mtime-cached); the explorer's Refresh button sends `fresh=1`. |
| **M-03** edits dropped the executable bit | File mode is captured and re-applied to the temp file before rename (edit + overwrite-create); backups record the mode and revert restores it. |
| **M-04** code backups outlived their chat | Deleting a chat now removes `code-backups/<chatId>/`; the delete confirmations say so. |
| **M-07** image deletion reported false success | `ENOENT` counts as deleted; any other filesystem error is thrown, the manifest entry stays, the UI shows the error. |
| **M-09** comparison quota dropped whole documents; German comparisons undetected | Round-robin interleave gives every document its best passage before extras; `isComparison` now recognizes German wording (vergleich/unterschied/…). |
| **M-08 (wording half)** | Suggestion chip no longer says "all" ("List the key dates and numbers"). Batch processing itself stays deferred (group C). |
| **L-02** image manifest paths trusted | `safeImagePath()` containment (relative, no `..`, must resolve under `images/`, `.png` only) guards reads and deletes. |
| **L-07** README described Ollama images / "never bundled" code models | README rewritten to the bundled sd.cpp reality, current sections, and an explicit note that `models/coding/*.gguf` DOES get bundled. |
| **L-08** prompt-construction failures escaped the rollback | Prompt building now sits in its own rollback scope: on failure the stored question is removed and the error goes out as a stream event. |

## Implemented — Group B (worthwhile, done with care)

| Finding | Fix |
|---|---|
| **M-05** silent persistence failures | `flush()` records the last save error, retries after 5 s, `/api/health` exposes `save`, the UI shows a persistent warning banner until a write succeeds. Verified by test (read-only data dir → warning → writable → snapshot lands). |
| **M-10** no decompression bounds for xlsx/pptx | `loadZipGuarded()` rejects containers with >5,000 entries or >300 MB declared uncompressed size before extraction (clear 422); slide count capped at 500. |
| **L-09** failed embedding stuck on "indexing…" | Per-document failure counter (3 attempts), failed docs leave the pending count, Library shows a failure line with a **Retry indexing** action (`POST /api/maintenance/retry-embeds`). |
| **L-03** dedup showed the first upload's filename in citations | Prompt sources map `docId → this chat's attachment name` (docs and code chats). |
| **L-04** Windows paths broke breadcrumbs/labels | Separator-agnostic `pathParts/pathBasename/pathCrumbs/pathSep` helpers used by the folder picker, folder chip, explorer header and code hero. |
| **L-05** no cross-site mutation guard | Non-GET requests with a non-loopback `Origin` or `Sec-Fetch-Site: cross-site` are rejected (403). Local tools (no Origin) and the same-origin renderer are unaffected. |
| **P-01** query embedded once per document in comparisons | `queryVector()` computes the embedding once; `searchPassages` accepts it. |
| **P-03** dashboard re-stats the whole tree per call | `dirBytes` results cached 30 s for the library and image trees. |

## Deliberately deferred — Group C (documented, do not implement casually)

| Finding | Why deferred |
|---|---|
| **M-11** semantic no-match threshold | A miscalibrated similarity floor silently kills good answers (false negatives). Needs its own measurement/calibration round with fixtures before touching retrieval. |
| **M-08 (batch half)** exhaustive summaries | Top-8 retrieval is a deliberate, documented architecture decision (README + help). Whole-document batch processing is a new feature with real cost, not a fix. |
| **M-06** sidecar reconciliation / attachment health states | Correct in principle, but a broad change across upload, prompt building and UI status — follow-up-error risk exceeds the everyday benefit. Needs a dedicated wave with its own tests. |
| **L-01** same-chat pre-stream race | The UI already blocks double sends; adding locks to the review-hardened ask path risks more than the rare local race costs. |
| **L-06** keyboard/ARIA semantics for sidebar, tree, dropdowns | Visually neutral but touches many components; deserves its own accessibility pass. |
| **P-02 / P-04** heap-based top-K, async scan walk | Optimizations without a current pain point; revisit if profiling ever shows them. |

Regression coverage added with the fixes: store round-trip + save-failure recovery, executable-bit preservation (edit/overwrite/revert), backup lifecycle, image path containment + honest deletion failure, German comparison routing, ZIP guard limits. Suite: green.
