# Offline Document Power — Limits, Data Control, Dashboard & Help System

**Date:** 2026-07-27 · **Status: ANALYSIS ONLY — no code changed; implementation awaits approval.**
Labels: **[CODE]** verified in source (file:line) · **[MEASURED]** measured on this machine (M5 Pro, 24 GB, Metal) · **[ESTIMATE]** derived, assumption stated · **[TEST NEEDED]** cannot be determined without running it.

---

# 1. Document handling — actual limits

## 1.1 Hard technical limits (in code today)

| Limit | Value | Where | Kind |
|---|---|---|---|
| Documents per chat | **10** | `shared/types.ts` `MAX_DOCS_PER_CHAT`, enforced client+server | Configurable (one constant) |
| Upload size per file | **30 MB** | server `MAX_UPLOAD` + client check | Configurable (two places — must change together) |
| Total upload per chat | **≤ 10 × 30 MB = 300 MB** raw | derived | follows from the two above |
| Retrieved passages per question | **8** (`TOP_K`) | `server/index.ts` | Configurable |
| Whole-doc inline threshold | **4,000 tokens** (`INLINE_MAX_TOKENS`) | `server/index.ts` | Configurable |
| Chunk size / overlap | 350 / 60 tokens | `server/chunker.ts` defaults | Configurable |
| Model context | 40,960 tokens (ladder 40,960→8,192 on memory pressure) | `server/engine.ts` | Hardware-negotiated |
| Reasoning budget | 2,048 tokens | `server/engine.ts` | Configurable |
| History slice | 15 % of context, max 24 messages | `server/index.ts` | Configurable |
| Filename length | 200 chars | `server/index.ts` | Configurable |

## 1.2 Limits that DO NOT exist (unbounded today)

- **Total documents across all chats** — no cap. Practical bound is disk + startup cost (§2.2).
- **Total chats / messages** — no cap; `store.json` is rewritten whole per message, cost measured at 2.1 ms per 0.65 MB, linear [MEASURED].
- **Answer length** — no `maxTokens` is passed; bounded only by context and the model stopping [CODE].
- **Files per drag-drop batch** — bounded only by the per-chat cap check.

## 1.3 Formats

Supported: **PDF, DOCX, TXT, MD, CSV, JSON, LOG** (extension-dispatched). Rejected with clear errors: legacy `.doc`, password-protected PDFs, scanned PDFs without text layer (no OCR — per your decision), unknown extensions. CSV/JSON are read as plain text, not parsed structurally [CODE].

## 1.4 Generated / downloadable files

**None exist.** The app generates no files and offers no download/export of chats or answers — confirmed by code search. This is the biggest gap for §3 (user control) and is in the plan (P1).

## 1.5 Multi-document comparison

Yes — all documents of a chat are searched **together** per question; the 8 retrieved passages are labeled per document, and the model is instructed to name the source of every claim [CODE]. Real behavior with 10 large documents competing for 8 passages: broad questions get shallow coverage (≤ 1 passage per doc). Comparison questions across 2–3 documents work well [MEASURED on 2 docs]; 10-way comparisons need multiple questions. **Recommendation:** for comparisons, keep 2–4 documents per chat.

## 1.6 How size/quantity/context affect answer quality

- Document **size** no longer affects answer quality directly (retrieval is size-independent [MEASURED: 297-page NASA doc answers ≈ 18-page doc answers]) — it affects only *recall risk*: the more content, the more likely a relevant passage misses the top 8. Mitigation: ask more specifically, or raise TOP_K (cost: linear prompt growth).
- Document **quantity** in one chat divides the 8 passages across sources (above).
- **Context** matters only for: history depth (15 %), inline small-doc mode, and answer length. It is not a document-size limit anymore.

---

# 2. Reliability — where it can become slow, wrong, or stuck

| Situation | What happens | Severity | Practical advice |
|---|---|---|---|
| Very large library at startup | All chunks + vectors load into RAM and BM25 rebuilds — RAM ≈ text size + 4 KB/chunk; startup time grows linearly. Current library (13 docs, ~5 MB): instant [MEASURED]. 100K chunks (~27K pages): ~400 MB vectors + text [ESTIMATE], startup seconds-range [TEST NEEDED] | Medium, far away | Dashboard warns at library thresholds (§4); archive old docs |
| Question wording shares no terms AND no meaning with any passage | Retrieval returns weak passages; model may say "not found" or answer thinly | Medium | Sources panel shows exactly what was found — check it when an answer looks off |
| Conflicting content between documents | Model may blend or pick one silently, though citations reveal which source was used | Medium | Ask "compare X between the documents" explicitly; check Sources |
| Extraction damage (tables, multi-column PDFs) | Tables flatten to text; a mangled table can produce wrong readings **with a confident citation** | **Highest real risk for engineering docs** | Open Sources and eyeball the passage when numbers matter [TEST NEEDED: table-fidelity benchmark from the analysis doc §9 remains open] |
| 10 docs × 30 MB text files uploaded at once | Parse is on the main thread — UI/API stalls during big parses [CODE] | Low (rare) | Known; worker-thread parsing is a planned hardening |
| RAM pressure (other apps + 8B + big context) | macOS compresses/swaps; generation slows drastically (measured 4× prefill variance under pressure in earlier sessions [MEASURED]) | Medium | Dashboard RAM status; prefer 4B when multitasking |
| Model quirks (4B) | Occasionally verbose reasoning; now contained in the collapsible Thoughts channel [CODE] | Low | Switch to 8B for higher polish |
| Disk full during indexing | Sidecar write fails → document not committed (manifest-last design keeps library consistent [CODE]); upload errors surface | Low | Dashboard disk status |
| Embedding backlog after bulk import | Questions fall back to keyword-only until vectors finish (background queue) [CODE] | Low | Dashboard should show "indexing… N pending" (planned) |
| Interrupted app during indexing | Startup validation drops/reembeds incomplete docs [CODE] | Low | Automatic |

**No OCR** by decision: scanned pages are rejected, never silently garbled [CODE].

---

# 3. Data storage and user control

## 3.1 Where everything lives

| Data | Dev/browser mode | Installed app |
|---|---|---|
| Chats, messages (incl. Thoughts, Sources), settings | `<project>/data/store.json` | `~/Library/Application Support/offlinedocumentpower/data/store.json` |
| Extracted text (per page) | `data/library/<docId>/pages.json` | same under App Support |
| Chunks | `data/library/<docId>/chunks.jsonl` | 〃 |
| Embeddings (vectors) | `data/library/<docId>/vectors.f32` | 〃 |
| Vector DB | **none — the .f32 files ARE the vector store** (no separate DB) | 〃 |
| Library index | `data/library/manifest.json` | 〃 |
| **Original uploaded files** | **NOT stored** — only extracted text is kept [CODE] | 〃 |
| Models | `<project>/models/` (+ `embeddings/`) | inside the app bundle (`Resources/models/`); user-added: App Support `models/` |
| Logs | console only — **no log files** [CODE] | 〃 (Electron console) |
| Cache/temp | short-lived `*.pid.tmp` during atomic writes; Electron browser caches (`Cache/`, `GPUCache/`, …) | App Support root |
| Generated files | none exist | — |
| Archives | `data/archive-2026-07-27/` (today's manual archive — your old chats live here) | — |

## 3.2 What deletion actually deletes — current truth table

| User action | Removed | Left behind |
|---|---|---|
| Remove a document from a chat | chat reference; library text/chunks/vectors **if no other chat uses it** [CODE] | nothing (correct) |
| **Delete a chat** | the chat + messages | **⚠ CONFIRMED [CODE]: its documents' library data (text/chunks/vectors) is ORPHANED** — `deleteChat` never calls `removeDocIfUnreferenced`. Live proof found by the audit: the dev library currently holds a 4.1 MB orphan (`nasa_test.pdf`, 297 pages) left behind by deleted test chats, with zero chats existing |
| Delete a folder | the folder; chats keep existing (unfiled) | — |
| Uninstall the app | app bundle | the whole App Support tree incl. all data |

The chat-delete orphan is a real gap → plan item P1. Duplicate content is already deduplicated at storage time (SHA-256 of extracted text — uploading the same file five times stores it once [CODE+MEASURED]).

## 3.3 Inspect / export / archive / delete — current vs needed

Today users can delete chats/documents in the UI, and inspect nothing except by opening JSON files by hand. **There is no export, no archive, no orphan cleanup, no storage overview.** All are in the plan (§4 dashboard actions + P1/P2). Regular cleanup is currently **not necessary** at your data scale [MEASURED: whole data dir ≈ a few MB + archives]; it becomes relevant with a large manual library — the dashboard makes that visible before it matters.

---

# 4. Dashboard design (proposal — needs approval)

A "System" panel in the app (sidebar entry), fully local, backed by a new `/api/stats` endpoint.

**Metrics** (all confirmed obtainable offline by the audit): disk free/used + data-dir breakdown (`fs.statSync` over paths the code already knows); process RAM + system RAM free (`process.memoryUsage`, `os.totalmem/freemem` — stdlib, currently unused); **real model memory via node-llama-cpp's `getVramState()` (with `unifiedSize` for Apple Silicon), `getRamState()`, `getLlamaMemoryUsage()` — available on objects the engine already holds, just never called** [CODE]; documents/chunks/vectors counts and bytes (already in the in-memory manifest, no endpoint yet); chats/messages counts; embedding-queue backlog; per-question timings (not captured today — P6 adds them); cache/temp/orphan bytes.

**Statuses:** 🟢 Healthy · 🟡 Attention · 🔴 Critical, with thresholds relative to the machine (e.g. RAM: free < 4 GB = 🟡, < 2 GB = 🔴; disk: < 20 GB = 🟡, < 8 GB = 🔴; library: > 50K chunks = 🟡 [ESTIMATE — re-derive after a startup-time test at scale, TEST NEEDED]).

**Safe actions** (every destructive one shows a preview of exactly what will be removed + consequence + confirm):
export chat(s) to Markdown/JSON · archive documents (move out of library, reversible) · delete selected data · clear Electron caches · **remove orphaned library entries** (list first) · re-index a document · one-click "general cleanup" (= caches + orphans, never chats/docs).

Warnings link to their help topic (§5).

## Recommended safe limits (this machine, 24 GB)

| Quantity | Recommended | Basis |
|---|---|---|
| Documents per chat for comparisons | 2–4 | §1.5 |
| Single document size | ≤ 500 pages routinely | 297 p = 0.6 s index, 22 s embed [MEASURED]; 1,000+ p works, just slower to embed |
| Library size before revisiting design | ~25K chunks (≈ 6–7K pages) | keeps startup + RAM trivially cheap [ESTIMATE] |
| Model while multitasking heavily | 4B | RAM headroom |
| 8 GB Windows machine (future) | 4B only, library ≤ 10K chunks | analysis doc §7.3 [ESTIMATE, untested on real hardware] |

---

# 5. Interactive help system (proposal — needs approval)

**Architecture: help as local content + the app's own retrieval.** Help articles ship as Markdown inside the app (`help/*.md`, bundled). The help center indexes them with the **existing BM25 + embedder machinery** — the same code path users' documents use. Zero new dependencies, fully offline, and the "help assistant" is the existing chat pipeline pointed at the help library instead of user documents, system-prompted to answer only from help content.

**Components:**
1. **Help center** (`?` button): searchable article list; categories = Get started / Documents & search / Understanding answers (citations, Sources, Thoughts) / Storage & cleanup / Performance & models / Troubleshooting.
2. **Context help:** every screen region gets a small `?` that deep-links to its article; dashboard warnings link to "what to do" sections.
3. **Tooltips** in plain language on every control (upload, model picker, Sources, Thoughts, folders, dashboard rows).
4. **First-run onboarding:** 4-step overlay (drop a document → ask in your own words → check Sources → organize in folders), dismissible, revisitable from the help center.
5. **Guided how-tos:** upload & compare documents · read citations & verify with Sources · export/archive/delete · what chunks/embeddings/context/RAM mean (plain-language glossary with your real numbers as examples) · what each warning means and what to click.
6. **Help assistant** (optional tier): chat box inside the help center answering ONLY from the bundled articles, with the same citation mechanics ("Settings → Storage, see *Cleaning up*"). Uses the loaded model — no extra RAM when idle.

All help content authored in English (matching the app language).

---

# 6. Offline & privacy verification — audit-confirmed

**Confirmed intact [CODE, audited 2026-07-27]:** server CSP on every response; Electron network-layer filter cancelling every non-loopback request (URL-parsed, userinfo-trick-proof); parsed-origin navigation guards; Markdown image neutralization ("not loaded, this app stays offline") and link restrictions. Full runtime sweep: **every `fetch()` in the codebase targets same-origin `/api/...`; zero external URLs, no WebSocket/XHR/sendBeacon, no telemetry/analytics/updater packages, no electron-builder publish config.** Server binds 127.0.0.1 only; data dirs 0700/files 0600.

**Two audit findings to fix/note:**

1. **⚠ `getLlama()` network fallback [CODE]:** node-llama-cpp is called with no options; its default behavior, if the prebuilt Metal/CPU binary ever failed to load, is to attempt downloading llama.cpp sources from GitHub. It has never triggered (binary always loads), but it is the single code path that *could* touch the network at runtime. Fix (plan P1d): call `getLlama({ build: 'never' })` in both engines — fail loudly instead of downloading. Trivial, no behavior change on any working install.
2. **Server process has no egress guard** — the Electron filter covers renderer traffic only; the Node server's offline-ness rests on its code containing no external calls (which the sweep confirms). Defense-in-depth, documented as accepted residual risk for a personal app.

Internet is needed only for one-time model downloads and developer builds. **No runtime feature requires internet; nothing in this plan adds any.**

---

# 7. Prioritized implementation plan (awaiting approval)

| # | Item | Problem it solves | Essential? | Perf/storage impact | Risks | Offline |
|---|---|---|---|---|---|---|
| **P1a** | Fix chat-delete orphan (call `removeDocIfUnreferenced` on chat delete) | silent disk growth, user-control gap | **Essential** | none | trivial | ✅ |
| **P1b** | Orphan scanner + preview-and-confirm cleanup | recover existing orphans | **Essential** | frees disk | destructive → preview+confirm mandatory | ✅ |
| **P1c** | Export chat → Markdown/JSON file | users own their data | **Essential** | negligible | none | ✅ |
| **P1d** | `getLlama({ build: 'never' })` in both engines | closes the only possible runtime network path (audit finding) | **Essential** | none | none — fails loudly instead of downloading | ✅ (it enforces offline) |
| **P2** | `/api/stats` + dashboard panel with statuses & safe actions | visibility before limits bite | High value | endpoint is cheap (reads manifest + `os`) | threshold tuning needs a scale test [TEST NEEDED] | ✅ |
| **P3** | Help center + tooltips + onboarding + how-tos | non-technical usability | High value | +≈1 MB bundled articles | content authoring effort | ✅ |
| **P4** | Help assistant (chat over help articles) | "ask the app about itself" | Optional | reuses loaded model; none idle | small scope-creep risk — keep it help-only | ✅ |
| **P5** | Embedding-progress indicator in UI | explains keyword-only window after bulk import | Optional | none | none | ✅ |
| **P6** | Answer `maxTokens` cap + timing capture (feeds dashboard) | runaway-answer guard, real metrics | Optional | none | cap too low truncates answers — default generous | ✅ |

Measurements still required before final thresholds: startup time + RAM at 25K/100K synthetic chunks; table-extraction fidelity benchmark (both already specified in `docs/rag-architecture-analysis.md` §9); Windows machine numbers.

**Nothing above is implemented. Awaiting your review and approval.**
