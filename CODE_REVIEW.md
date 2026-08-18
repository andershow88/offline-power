# Code Review

## 1. Executive Summary

This review covers the current working-tree implementation of the Electron desktop shell, React/Vite renderer, loopback Express API, JSON and sidecar persistence, document parsers and hybrid retrieval, local llama.cpp inference, code-project scanning/editing, bundled stable-diffusion.cpp image generation, packaging configuration, local help content, and automated tests.

The application has a strong offline-first and privacy-preserving base. Runtime inference and document processing are local, the server binds to loopback, Electron blocks non-loopback renderer traffic, output rendering does not enable raw HTML, external links require an explicit user action, and sensitive application data is normally created with restrictive permissions. The configured TypeScript check passes, and all 134 configured tests pass.

No Critical or High issue was confirmed. The main remaining risks are Medium-severity recovery and state-consistency problems: aborted code-edit answers still lose their persisted message ID, embedding failures never reach the new failed state, startup store read failures are reported as healthy, corrupt/unreadable manifests can be silently replaced, and comparisons across the allowed maximum of ten documents can omit two documents. Several cleanup paths can also retain local source/image data after an operation is reported as complete.

The review was static plus unit/typecheck execution. Real model inference, image generation, packaged Electron behavior, external-drive failure modes, and platform-specific macOS/Windows builds were not exercised. Internet access was not used, so current vulnerability advisories could not be checked.

## 2. Application Overview

The application is an Electron-hosted React single-page UI backed by an Express server on `127.0.0.1`. Electron chooses normal or portable local data/model directories, starts the server, restricts renderer networking/navigation, and loads the UI from the loopback origin (`electron/main.ts:60-178`; `electron/portable.ts:24-52`). Browser-development mode uses the same server architecture (`server/main.ts:5-23`; `vite.config.ts:14-17`).

Chats, folders, settings, and message metadata are held in memory and debounced to `store.json` using a temporary file and rename (`server/store.ts:23-34`, `server/store.ts:125-180`). Extracted documents are content-addressed in a local library containing pages, chunks, optional vectors, and a manifest (`server/library.ts:1-17`, `server/library.ts:275-319`). Uploads are parsed locally as PDF, DOCX, text, XLSX, or PPTX and then chunked/indexed; large document questions use BM25 plus local embeddings and reciprocal-rank fusion (`server/parse.ts:211-259`; `server/library.ts:335-426`; `server/index.ts:323-444`).

The model engine discovers local GGUF files, loads `node-llama-cpp` without runtime backend downloads, serializes load/unload setup, and streams answer/thought events as NDJSON (`server/engine.ts:132-145`, `server/engine.ts:260-288`, `server/engine.ts:366-456`; `server/index.ts:1441-1594`). Document, free-chat, and code behavior is selected from the persisted chat section; document retrieval routing is deterministic (`server/router.ts:67-100`).

Code chats scan a selected local project, skip symlinks/generated/binary areas, cap work, build a local BM25 index, and optionally parse office documents (`server/code.ts:162-228`, `server/code.ts:256-329`). Model-proposed edit blocks are parsed and only written after user confirmation. Writes are restricted to the real project root and backed up in application data for revert (`shared/edits.ts:1-84`; `server/edits.ts:47-223`; `server/index.ts:827-899`).

Image generation uses a bundled `sd-cli` child process with local models and a single-generation reservation. Generated PNGs and a local manifest live below the application data directory (`server/imagegen.ts:25-220`, `server/imagegen.ts:370-528`). The renderer provides chat, document library, code explorer, image gallery, dashboard, local help, bilingual strings, and offline syntax highlighting (`src/App.tsx:286-390`; `src/components/Markdown.tsx:1-70`; `src/lib/highlight.ts:1-196`).

## 3. Findings

### Critical

No evidence of a Critical issue was found in the reviewed code.

### High

No evidence of a High issue was found in the reviewed code.

### Medium

#### M-01 — Stopped code answers still use an ID the edit API cannot resolve

- **Title:** Stopped code answers still use an ID the edit API cannot resolve
- **Severity:** Medium
- **Confidence:** High
- **Category:** Bug
- **Location:** `src/App.tsx:451-480`; `src/App.tsx:527-533`; `server/index.ts:836-839`; `server/index.ts:1557-1568`
- **Evidence:** Normal and error NDJSON completion events now return the persisted assistant-message ID. The abort path is different: the server persists a partial assistant answer and closes the already-aborted response without communicating that ID. The renderer calls `finishStream()` with no `serverId`, which creates an `a-<timestamp>` ID. The edit endpoint only accepts an ID found in the persisted chat.
- **Impact:** If the user presses Stop after a complete edit block has streamed, the card is visible and appears applicable, but Apply receives a synthetic ID and returns “Message not found” until the chat is reloaded. No source write occurs, but a core code-edit workflow fails in a normal user-controlled state.
- **Recommendation:** Reconcile the stopped turn with the persisted chat before enabling Apply (for example, refresh the chat/state after server cancellation completes), or use a cancellation protocol that lets the client obtain the persisted partial-message ID. Keep the current persisted-message validation in the edit API.
- **Verification:** Start a code answer that emits a complete edit block, stop it before normal completion, and assert that the immediately displayed card uses the server ID and can be applied without reloading.

#### M-02 — One embedding failure remains “indexing” indefinitely

- **Title:** One embedding failure remains “indexing” indefinitely
- **Severity:** Medium
- **Confidence:** High
- **Category:** Reliability
- **Location:** `server/library.ts:124-170`; `server/library.ts:173-202`; `src/components/LibraryPanel.tsx:196-238`
- **Evidence:** `enqueueEmbed()` increments the attempt count in its terminal `.catch()`, but it never queues the document again. `startEmbedding()` is called at startup and by the manual retry action; manual retry first clears all counters. Consequently, an individual failure leaves the count at one, `pendingEmbeds()` continues to count the document while attempts are below three, and `failedEmbeds()` never sees the configured threshold of three.
- **Impact:** A failed document can still show “indexing” forever, and the new failure text/Retry action never appears. Pressing Retry (if it were reachable) would reset the document to the same single-attempt cycle. BM25 remains usable, so document search is degraded rather than completely unavailable.
- **Recommendation:** After a failed attempt, re-enqueue that same document with a bounded delay until `MAX_EMBED_ATTEMPTS` is reached; keep the chain serialized and stop immediately if the document was removed. Manual Retry should reset only failed entries and start a fresh bounded cycle.
- **Verification:** Stub `embedTexts()` to fail three times and assert the state transitions from pending to failed after exactly three attempts; then restore it, invoke Retry, and assert vectors are stored and both counts return to zero.

#### M-03 — A startup store read failure is exposed as healthy while all new work is non-persistent

- **Title:** A startup store read failure is exposed as healthy while all new work is non-persistent
- **Severity:** Medium
- **Confidence:** High
- **Category:** Reliability
- **Location:** `server/store.ts:36-48`; `server/store.ts:125-152`; `server/index.ts:615-633`; `src/App.tsx:351-362`; `src/App.tsx:974-979`
- **Evidence:** If `store.json` cannot be read, `load()` sets `readFailed` and starts with empty in-memory state. `flush()` then refuses every save. However, `saveHealth()` only reflects `lastSaveError`, which remains `null`, so `/api/health` reports `save.ok: true` and the renderer shows no persistence warning.
- **Impact:** A transient permission, lock, or disconnected portable-drive problem makes existing chats appear absent and lets the user create apparently normal new work that is never saved. The original store is protected from overwrite, but the current session’s changes can be lost on exit with no user-facing warning.
- **Recommendation:** Include the startup read-only state and its error in `saveHealth()` from the moment `readFileSync` fails. Keep saves blocked, and use the existing persistent save-error banner to tell the user not to continue until the data location is readable and the app is restarted or safely reloaded.
- **Verification:** Start against an existing but unreadable `store.json`; assert state is not reported as save-healthy, the banner is visible before any mutation, the original file is unchanged, and no new chat is presented as safely persisted.

#### M-04 — A damaged store can be overwritten when quarantine fails

- **Title:** A damaged store can be overwritten when quarantine fails
- **Severity:** Medium
- **Confidence:** Medium
- **Category:** Reliability
- **Location:** `server/store.ts:51-72`; `server/store.ts:125-163`
- **Evidence:** On JSON parse failure, `load()` attempts to rename the damaged store. If that rename fails, the catch only clears the `quarantined` label and returns; it does not set `readFailed`. The process therefore remains writable with empty in-memory data, and a later successful `flush()` writes and renames a new snapshot over `store.json`.
- **Impact:** If quarantine fails for a transient reason that clears before the next save (for example, a temporary filesystem lock), the damaged but potentially recoverable file can be replaced by an empty/new store. This is a conditional data-loss risk; it was not reproduced on the review machine.
- **Recommendation:** Enter the same read-only/degraded state used for an unreadable store unless quarantine definitely succeeds. Surface that state through health and require an explicit recovery/restart before writes resume.
- **Verification:** Inject a parse failure plus a failing quarantine rename, then allow later writes; assert the original bytes are never replaced and health remains degraded. Separately assert a successful quarantine permits a new store without touching the quarantined copy.

#### M-05 — Library startup failures silently disconnect attachments and can replace the manifest

- **Title:** Library startup failures silently disconnect attachments and can replace the manifest
- **Severity:** Medium
- **Confidence:** High
- **Category:** Reliability
- **Location:** `server/library.ts:86-105`; `server/library.ts:283-319`; `server/index.ts:341-343`; `server/index.ts:360-363`
- **Evidence:** `initLibrary()` treats a missing manifest, unreadable manifest, and invalid JSON identically by returning with an empty in-memory manifest. Individual entries with missing/corrupt chunk sidecars are logged and dropped. Prompt construction filters chat attachments through `docInfo()`, so the public chat can still list an attachment that is silently excluded from answers. A later upload calls `saveManifest()` from the reduced in-memory map, replacing the previous on-disk manifest.
- **Impact:** After corruption, permissions trouble, or an interrupted external-drive mount, existing attachments can look present but contribute no content. A subsequent upload can remove the old manifest references even though sidecar directories still exist, making recovery harder and leaving sensitive orphaned files.
- **Recommendation:** Distinguish a genuinely absent first-run manifest from read/parse failure. On failure, expose a degraded library status and do not rewrite the manifest. For per-document sidecar failures, retain a visible unavailable status for the attachment and direct the user to re-upload; keep the current architecture and content-addressed sidecars.
- **Verification:** Cover missing, unreadable, malformed, and partially inconsistent library states. Assert malformed/unreadable manifests are not overwritten by a new upload, affected attachments are visibly unavailable, healthy entries still retrieve, and re-upload repairs a single damaged entry.

#### M-06 — Comparisons can omit two valid attachments at the supported maximum

- **Title:** Comparisons can omit two valid attachments at the supported maximum
- **Severity:** Medium
- **Confidence:** High
- **Category:** Bug
- **Location:** `shared/types.ts:174`; `server/index.ts:286-288`; `server/index.ts:382-414`
- **Evidence:** A chat accepts up to ten documents, but comparison retrieval is capped at `TOP_K = 8`. The round-robin loop correctly gives each list its first hit before any second hit only until eight results are reached. With nine or ten documents, one or two attached documents cannot enter the prompt despite comments stating that every document receives coverage.
- **Impact:** “Compare all documents” can produce a confident comparison that entirely omits up to two accepted documents. The Sources panel reveals the omission only if the user manually counts coverage.
- **Recommendation:** For comparison routing, make the first-pass cap at least the number of targeted documents (maximum ten), subject to the existing context budget; add second passages only after one usable passage per document. Do not change focused non-comparison retrieval.
- **Verification:** Attach ten indexed fixtures with one uniquely matching passage each, ask English and German comparison questions, and assert all ten document IDs/names occur in retrieved sources before any document receives a second passage.

#### M-07 — Chat deletion reports success even when sensitive code backups remain

- **Title:** Chat deletion reports success even when sensitive code backups remain
- **Severity:** Medium
- **Confidence:** High
- **Category:** Privacy
- **Location:** `server/edits.ts:32-45`; `server/index.ts:901-913`; `src/lib/strings.en.ts:65-69`
- **Evidence:** `removeChatBackups()` catches every `rmSync` error and returns no status. The delete route removes the chat, calls this best-effort cleanup, and always returns 204; the confirmation copy explicitly says code-edit backups are deleted with the chat.
- **Impact:** On a read-only/unplugged drive, permission error, or other non-`ENOENT` failure, copied project source can remain under `data/code-backups/<chatId>/` while the only UI path to it has been removed and the user has been told it was deleted.
- **Recommendation:** Treat only an already-absent directory as success. Attempt backup removal before finalizing chat deletion, or return a clear cleanup failure that preserves enough chat state for retry. Do not broaden deletion beyond the exact validated chat backup directory.
- **Verification:** Make a chat backup directory non-removable, delete the chat, and assert the operation reports failure and does not claim backup removal; restore permissions, retry, and assert both chat and exact backup subtree are gone.

#### M-08 — Failed file writes can leave sensitive temporary artifacts behind

- **Title:** Failed file writes can leave sensitive temporary artifacts behind
- **Severity:** Medium
- **Confidence:** High
- **Category:** Privacy
- **Location:** `server/edits.ts:170-186`; `server/edits.ts:190-215`; `server/imagegen.ts:492-525`; `server/library.ts:257-272`
- **Evidence:** Code create/edit operations write `<target>.<pid>.tmp` and return a failed result if write/chmod/rename throws, without removing that temporary file. Image generation writes `<image>.tmp`, but its `finally` removes only the `.raw.png` file. The startup sweeper only scans the top level of `DATA_DIR` and `library`, not project folders or nested image month directories.
- **Impact:** A failed rename, permission transition, full disk, or interrupted external drive can leave proposed source content in the user’s project and prompt-bearing PNG data in application storage. Project temp files may also be included in the next broad code scan because `.tmp` is treated as readable text.
- **Recommendation:** Track each exact temp path and remove it in a narrow `finally`/failure cleanup after the file handle is closed. Never recursively sweep arbitrary project folders; cleanup must target only temp names created by the current operation.
- **Verification:** Inject failures after temp creation but before rename for create, edit, and image output; assert the intended target/backup semantics remain intact and no operation-owned temp file remains.

#### M-09 — Image-manifest read failures are treated as an empty gallery and later overwritten

- **Title:** Image-manifest read failures are treated as an empty gallery and later overwritten
- **Severity:** Medium
- **Confidence:** High
- **Category:** Reliability
- **Location:** `server/imagegen.ts:294-318`; `server/imagegen.ts:501-518`
- **Evidence:** `loadManifest()` catches missing files, permission failures, and malformed JSON identically and caches an empty array. The next successful generation appends only its new entry and `saveManifest()` replaces the prior manifest. Existing PNGs are not reconciled from disk or surfaced as unavailable.
- **Impact:** A corrupt or temporarily unreadable manifest makes all prior images disappear from the gallery. Generating another image can permanently discard their metadata references while the files, prompts, and disk usage remain locally orphaned.
- **Recommendation:** Treat `ENOENT` as an empty first-run gallery, but mark other read/parse failures as degraded and block manifest replacement. Preserve the original file (or quarantine it only after a successful rename) and show a local recovery error.
- **Verification:** Start with valid PNGs plus unreadable and malformed manifests, list the gallery, then attempt generation; assert the old manifest is not replaced and the error is visible. Verify normal first-run `ENOENT` still creates a manifest.

#### M-10 — Concurrent ask requests can build an answer for the wrong turn

- **Title:** Concurrent ask requests can build an answer for the wrong turn
- **Severity:** Medium
- **Confidence:** High
- **Category:** Reliability
- **Location:** `server/index.ts:1460-1504`; `server/engine.ts:260-270`; `server/engine.ts:366-395`
- **Evidence:** The route calls `ensureReady()`, persists the user message, and asynchronously builds the prompt before `chatStream()` sets the global `busy` flag. A second request can pass this window, append another user message, and cause the first request’s `buildPrompt()` to select the second message as `current`. The later `chatStream()` guard prevents two model generations but does not undo the first request’s already-built prompt/history mismatch.
- **Impact:** Two closely timed requests can leave the first question unanswered while an answer to the second question is stored after it, or otherwise produce mismatched turn ordering. The renderer normally disables sends while streaming, reducing likelihood, but the server accepts multiple local clients and duplicate requests.
- **Recommendation:** Reserve an ask slot before mutating chat history or beginning prompt construction, and reject a second ask with 409 until the slot is released in `finally`. Keep model load/unload locking separate if desired, but make the route’s turn transaction single-owner.
- **Verification:** Delay prompt construction, issue two concurrent asks to the same and different chats, and assert exactly one is accepted, the rejected request stores no message, and every accepted assistant answer follows the question it was built from.

### Low

#### L-01 — Broad “all items” requests use only eight retrieved chunks

- **Title:** Broad “all items” requests use only eight retrieved chunks
- **Severity:** Low
- **Confidence:** High
- **Category:** UX
- **Location:** `server/index.ts:286-288`; `server/index.ts:360-433`
- **Evidence:** Once attached content exceeds the 4,000-token inline threshold, every non-comparison document question is answered from at most eight passages. Retrieval is relevance-oriented and has no exhaustive whole-document pass. The prompt accurately says the documents contain more than shown.
- **Impact:** A request such as “list every deadline/exception” can miss facts outside the top eight chunks. This is a verified implementation limitation and an answer-completeness risk, not a confirmed defect for ordinary focused questions.
- **Recommendation:** Keep the existing fast retrieval path. For explicitly exhaustive wording only, either warn that the answer is based on selected passages or add a bounded multi-batch pass within the existing local engine; do not imply completeness when the whole document was not processed.
- **Verification:** Place more than eight unique target facts across a large fixture and compare focused versus explicitly exhaustive queries, asserting either complete batch coverage or a visible limitation message.

#### L-02 — Semantic retrieval has no calibrated no-match threshold

- **Title:** Semantic retrieval has no calibrated no-match threshold
- **Severity:** Low
- **Confidence:** Medium
- **Category:** Reliability
- **Location:** `server/library.ts:349-365`; `server/library.ts:372-415`; `server/index.ts:418-432`
- **Evidence:** Vector ranking always returns the nearest available chunks and reciprocal-rank fusion accepts them without retaining/checking raw cosine relevance. Once vectors exist, an unrelated query can therefore produce passages even when keyword ranking is empty. Whether this harms answer quality depends on the embedding/model distribution and was not measured in this review.
- **Impact:** The UI may show irrelevant Sources instead of the explicit “no passage matched” state, increasing the chance of a weakly grounded answer. A guessed threshold could also create false negatives, so this is a calibration risk rather than a confirmed production bug.
- **Recommendation:** Build local irrelevant/relevant fixtures, record raw similarity, and introduce a threshold only if measurements establish a safe boundary. Preserve BM25 fallback and expose no-match rather than silently switching to ungrounded answering.
- **Verification:** Evaluate paraphrases, exact terms, and clearly unrelated questions across representative local documents; choose and regression-test a threshold before changing production behavior.

#### L-03 — Several primary controls remain mouse-only or lack accessible semantics

- **Title:** Several primary controls remain mouse-only or lack accessible semantics
- **Severity:** Low
- **Confidence:** High
- **Category:** UX
- **Location:** `src/components/Sidebar.tsx:134-178`; `src/components/Sidebar.tsx:280-319`; `src/components/ui.tsx:105-150`; `src/components/CodeExplorer.tsx:349-356`
- **Evidence:** Chat and folder rows are clickable/draggable `div` elements without `role`, `tabIndex`, or keyboard activation. The shared dropdown exposes no `aria-expanded`, menu role, focus transfer, or arrow-key navigation. The file-preview resize handle responds only to `onMouseDown`.
- **Impact:** Keyboard-only and assistive-technology users cannot reliably select chats/folders, understand or navigate menus, or resize the preview. Confirm dialogs have stronger focus handling, showing this is localized rather than an architectural limitation.
- **Recommendation:** Add button/tree/menu semantics and keyboard handlers to the existing components without changing their visual design. Provide an accessible resize alternative (keyboard controls or preset/maximize controls with a clear label).
- **Verification:** Tab through the entire sidebar and explorer, activate rows with Enter/Space, operate dropdowns with standard keys, and validate names/state/focus with a screen reader or accessibility test harness.

#### L-04 — Selection validation rejects harmless filenames containing two dots

- **Title:** Selection validation rejects harmless filenames containing two dots
- **Severity:** Low
- **Confidence:** High
- **Category:** Bug
- **Location:** `server/index.ts:771-785`
- **Evidence:** `sanitizeSelection()` rejects any relative path containing the substring `..`, rather than only a segment equal to `..`. A scanned file such as `src/version..ts` or a directory such as `types..generated/` is valid and inside the root but is silently removed from the saved explorer selection.
- **Impact:** Users cannot persist an explicit selection for affected files, even though the explorer can list and preview them. The broad project search still works, limiting severity.
- **Recommendation:** Normalize to `/`-separated segments and reject only empty, `.`, or `..` segments, absolute paths, and backslashes, matching the stricter segment validation already used by `resolveInRoot()`.
- **Verification:** Assert traversal paths are still rejected while `a..b.ts`, `dir..name/file.ts`, and normal nested paths survive selection round-trip.

#### L-05 — Revert creates an unaddressable second backup

- **Title:** Revert creates an unaddressable second backup
- **Severity:** Low
- **Confidence:** High
- **Category:** Maintainability
- **Location:** `server/edits.ts:226-280`; `server/index.ts:873-898`
- **Evidence:** Before restoring, `revertBackup()` copies current files into `revert-<timestamp>/` and comments that the revert can be undone. It writes no manifest for that directory, `revertBackup()` only accepts numeric backup IDs, and the route/UI only marks the original report as reverted. No code path can use the new copy.
- **Impact:** Every revert retains another copy of project source until chat deletion, and a failure while creating that unreachable copy can prevent an otherwise valid restore. The files can still help manual recovery, but the advertised symmetric application behavior does not exist.
- **Recommendation:** Align the implementation with the existing UX: either remove the unreachable pre-copy, or make it a valid internal backup with a manifest and a supported cleanup/recovery path. Do not add a new user-facing feature unless intended.
- **Verification:** Revert an edit and enumerate the backup tree; assert every retained backup has valid metadata and a reachable purpose, or assert no unreferenced `revert-*` directory is created.

## 4. Performance Suggestions

### P-01 — Use bounded selection for semantic top-50 results

- **Current bottleneck or unnecessary work:** `vectorRanking()` allocates one object per vector chunk and sorts the entire array before keeping 50 (`server/library.ts:349-365`). Large allowed document sets pay O(n log n) time and O(n) object memory for an O(50) result.
- **Where it occurs:** Local hybrid retrieval for embedded documents.
- **Expected benefit:** A size-50 heap or equivalent partial selection reduces temporary allocation and ranking latency for large libraries.
- **Possible trade-offs:** Stable key tie-breaking must be retained, and a heap implementation is more complex than the current sort.
- **Why it preserves the application:** It changes only the in-memory selection algorithm; cosine scoring, RRF, results, offline operation, and architecture remain the same.

### P-02 — Yield during the mandatory fresh project scan

- **Current bottleneck or unnecessary work:** Every code question intentionally invalidates its folder cache (`server/index.ts:548-553`), after which `scanFolder()` synchronously walks, stats, reads, decodes, and chunks up to 2,000 files/24 MB (`server/code.ts:162-228`). This blocks the single Express event loop, especially on external drives.
- **Where it occurs:** Code prompt construction and explicit project refresh.
- **Expected benefit:** Batched asynchronous filesystem calls or periodic yielding would keep health, cancellation, and other UI requests responsive while preserving a fresh scan per question.
- **Possible trade-offs:** Ordering and caps must remain deterministic; total I/O is unchanged and implementation complexity increases.
- **Why it preserves the application:** The same local folder, exclusions, caps, chunks, and BM25 index are used; only scheduling changes.

### P-03 — Give the syntax-highlight cache a byte budget

- **Current bottleneck or unnecessary work:** Highlighting accepts code up to 150,000 characters and caches 200 entries. The cache key contains the full source and the value contains generated HTML (`src/lib/highlight.ts:153-161`, `src/lib/highlight.ts:173-195`), so a long preview session can retain tens of megabytes in the renderer.
- **Where it occurs:** Chat code fences, code-file previews, and edit panes.
- **Expected benefit:** An approximate byte-budget LRU would cap renderer heap while preserving the existing fast re-render behavior for recent snippets.
- **Possible trade-offs:** Evicted entries need re-highlighting when reopened; keep the current size cutoff and small auto-detection rule.
- **Why it preserves the application:** It remains the same bundled offline highlighter and UI behavior, with only bounded cache retention.

### P-04 — Avoid repeated per-document stat calls when serving stats

- **Current bottleneck or unnecessary work:** `/api/stats` calls `listOrphans()` and then `listDocs()` again; both call `listDocs()`, whose `docBytes()` stats every sidecar file in every document directory (`server/library.ts:216-254`; `server/index.ts:1040-1087`). The new 30-second aggregate directory cache does not cover these per-document scans.
- **Where it occurs:** Dashboard/Library statistics for large document libraries.
- **Expected benefit:** Compute document byte totals once per stats request or cache them until known ingest/vector/delete events, reducing synchronous metadata I/O.
- **Possible trade-offs:** Cached per-document sizes can be briefly stale unless invalidated on the existing write paths.
- **Why it preserves the application:** It only reuses local metadata in the existing library module and does not alter documents, retrieval, privacy, or architecture.

No evidence supports remote caching, cloud indexing, telemetry, or new services; those would conflict with the application’s purpose and are not recommended.

## 5. Offline and Privacy Assessment

No automatic runtime request to a non-loopback service was found in the reviewed application code.

- Renderer API calls use relative `/api` URLs (`src/lib/api.ts:17-21`), and development proxying targets `127.0.0.1` (`vite.config.ts:14-17`).
- Both server entry points bind to loopback (`server/main.ts:5-9`; `electron/main.ts:121-140`). The Express Host and mutation-origin guards reject non-loopback hosts/cross-site browser mutations (`server/index.ts:179-224`).
- Electron parses destinations, blocks non-loopback renderer requests, prevents navigation away from the app origin, and uses `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` (`electron/main.ts:8-47`; `electron/main.ts:146-175`).
- CSP limits connections and images to the app itself/data/blob; Markdown replaces all images with text and flattens non-HTTP(S) links (`server/index.ts:101-117`; `src/components/Markdown.tsx:35-59`). A confirmed HTTP(S) link is intentionally opened in the system browser, which can use the internet only after the user sees and accepts the full destination (`electron/main.ts:172-175`).
- The only reviewed subprocesses are fixed `/usr/bin/vm_stat` without user arguments and bundled `sd-cli` invoked with an argument array and no shell (`server/metrics.ts:44-55`; `server/imagegen.ts:387-422`, `server/imagegen.ts:461-479`). No command-injection path was found there.
- Daily statistics are stored locally and no telemetry sender, analytics SDK, cloud API, account system, or runtime download path was found (`server/stats.ts:1-5`, `server/stats.ts:23-51`). Registry and project URLs in build manifests/documentation are not runtime calls.

Local data remains sensitive even though it stays on the machine:

- Chats/settings, extracted pages/chunks/vectors, generated images/manifests, statistics, and code backups live under the normal or portable data directory. Directories/files are normally created with `0700`/`0600` modes (`electron/main.ts:87-99`; `server/store.ts:154-162`; `server/library.ts:63-79`; `server/imagegen.ts:309-314`). Filesystems such as exFAT may not enforce POSIX modes; current help recommends APFS for direct portable use.
- Generated PNGs deliberately embed prompt/model/seed/settings metadata (`server/imagegen.ts:492-505`), and the English help discloses this (`help/en/creating-images.md:40-42`). Sharing the PNG therefore shares the prompt metadata by design.
- Statistics retain document filenames for up to 400 local-day entries (`server/stats.ts:10-24`, `server/stats.ts:61-80`), and recent project folder paths are retained in renderer local storage (`src/components/FolderPicker.tsx:14-31`). No evidence shows either leaves the machine.
- Console diagnostics can contain document names, IDs, and filesystem errors (for example `server/library.ts:102-116`, `server/library.ts:166-169`), but the repository configures no application-managed log upload or persistent telemetry sink.

The actionable local-data exposure/retention risks are M-05 (orphaned library sidecars), M-07 (undeleted code backups), M-08 (temporary source/PNG artifacts), and M-09 (orphaned image files). No secret, credential, private key, or committed user-data pattern was found in the inspected repository text. Dependency advisories were not queried because internet access was prohibited.

## 6. Testing Gaps

Priority order for additional regression coverage:

1. Aborted streamed code answer → persisted assistant ID → immediate Apply/Revert without reload (M-01).
2. Embedding failures through all bounded retries, failed-state visibility, manual retry, document deletion during retry, and eventual success (M-02).
3. Store startup with unreadable bytes, malformed JSON, failed/successful quarantine, transient recovery, and health/banner assertions (M-03, M-04).
4. Library startup with absent, unreadable, malformed, and partially inconsistent manifests/sidecars; verify degraded status, write blocking, healthy-entry retention, and re-upload repair (M-05).
5. Comparison retrieval across all 2–10 accepted documents in English and German, with one-source-per-document assertions before extra passages (M-06).
6. Backup deletion and create/edit/image temp cleanup under permission, rename, disk-full, and external-drive failure injection (M-07, M-08).
7. Image-manifest first run versus read/parse failure, orphan prevention, generation save failure, and restart recovery (M-09).
8. Concurrent `/ask` integration tests with delayed model load/prompt construction and same/different chats (M-10).
9. Retrieval-quality fixtures for exhaustive requests and calibrated semantic no-match behavior (L-01, L-02).
10. Keyboard/screen-reader interaction tests for chat rows, folder rows, dropdown focus/roles, dialogs, and preview controls (L-03).
11. Harmless double-dot filenames plus traversal/absolute/backslash rejection in code selections (L-04).
12. Packaged Electron smoke tests on macOS and Windows, including network blocking, local server fallback ports, model/backend discovery, portable APFS data, drive disconnects, and Windows folder paths.

Configured checks run during this review:

- `npm test`: passed, 134/134 tests.
- `npm run typecheck`: passed.

The current tests provide useful coverage for BM25, chunking, parser limits, routing (including German comparisons), metrics, portable paths, code scanning/cache invalidation, edit containment/mode preservation/backup deletion, image path containment/deletion, syntax highlighting, store setting round-trip, and save-failure recovery. They do not exercise the Express ask/upload/delete workflows, library recovery and embedding queue, React/server stream reconciliation, or packaged runtime.

## 7. Positive Observations

- Offline enforcement is layered rather than relying on a single claim: loopback binding, Host/origin checks, CSP, Electron request/navigation blocking, renderer sandboxing, remote-image suppression, and explicit external-link confirmation.
- Normal and non-abort error streams now carry the authoritative persisted message ID and actual model, and renderer settings updates preserve the independently selected code model (`server/index.ts:1540-1555`, `server/index.ts:1574-1588`; `src/App.tsx:606-613`, `src/App.tsx:717-725`).
- Store write failures are retried and surfaced through health after an actual flush failure; successful recovery clears the warning (`server/store.ts:133-179`; `src/App.tsx:974-979`).
- Document ZIP containers now have entry and declared-uncompressed-size guards before Excel/PowerPoint extraction, and parser resources such as PDF proxies are explicitly destroyed (`server/parse.ts:69-118`, `server/parse.ts:185-209`, `server/parse.ts:214-243`).
- Project questions intentionally see a fresh scan, explicit Refresh bypasses the cache, Windows/POSIX display helpers are separated from Node path APIs, and existing tests cover these behaviors (`server/index.ts:548-553`, `server/index.ts:804-812`; `src/lib/paths.ts:1-20`; `tests/code.test.ts:157-163`).
- Code writes retain executable modes, use realpath containment, reject symlink escapes/ignored directories, require exact unique SEARCH matches, and are never automatically applied (`server/edits.ts:47-121`, `server/edits.ts:136-223`).
- Generated-image reads/deletes validate manifest path containment, non-`ENOENT` file deletion errors are surfaced, child-process output is bounded, and raw generation files are cleaned in `finally` (`server/imagegen.ts:321-364`, `server/imagegen.ts:387-422`, `server/imagegen.ts:519-526`).
- Document citation names now follow the current chat attachment rather than the first deduplicated upload, and comparison queries reuse one local query embedding (`server/index.ts:356-358`, `server/index.ts:385-414`).
- Syntax highlighting is bundled locally, escapes highlighted content, limits large/automatic highlighting, and does not enable raw Markdown HTML (`src/lib/highlight.ts:153-195`; `src/components/Markdown.tsx:7-34`).
- The test suite is fast, deterministic, and uses temporary directories for filesystem-heavy cases. The new store, parser, edit, path, router, image, and highlighting regressions materially strengthen coverage.

## 8. Recommended Priority Order

1. Make startup persistence/library failures safe and visible before users can create unsaved work or replace recovery metadata (M-03, M-04, M-05, M-09).
2. Complete the aborted-stream ID contract and embedding retry state machine (M-01, M-02).
3. Guarantee one comparison passage per accepted document and serialize ask-turn ownership (M-06, M-10).
4. Make deletion/temp cleanup truthful and complete for local source and image data (M-07, M-08).
5. Measure and clearly handle exhaustive/no-relevance retrieval limitations without changing focused retrieval (L-01, L-02).
6. Address keyboard semantics, double-dot path validation, and the unreachable revert copy (L-03, L-04, L-05).
7. Add the cross-layer and packaged regression tests listed above before treating unit/typecheck success as release readiness.

## 9. Review Limitations

- The review examined a heavily modified/untracked working tree. Those pre-existing changes were preserved; historical intent behind every uncommitted change could not be established. The adjacent disposition document was treated only as a change map, and claims were independently checked against current code.
- Generated output, model weights, binary brand assets, and vendored engine binaries were excluded except where packaging/runtime discovery referenced them.
- No GGUF chat/code/embedding model was loaded and no real inference ran. Native memory behavior, prompt fit, model-specific grounding/citation quality, embedding-score calibration, and time-to-first-token remain unverified.
- No real `sd-cli` image was generated. Process discovery, arguments, gating, timeout, and cleanup were inspected, but GPU execution and output validity were not exercised.
- No production Vite/Electron build or installer build was run because configured build scripts write generated files into the project and this task allowed only `CODE_REVIEW.md` to change.
- No installed-app, App Translocation, signing/notarization, Windows runtime, Intel Mac, APFS/exFAT permission, external-drive disconnect, read-only volume, or multi-client browser smoke test was run.
- Internet access was intentionally not used. Current dependency advisories, registry metadata, and remote documentation were not verified; `npm audit` was not run.
- Accessibility observations are code-based; no screen reader or automated browser accessibility scan was used.
- The 134 unit tests and TypeScript typecheck passed, but there is no configured lint command or integration/Electron test command. A `git diff --check` warning at `server/index.ts:460-464` was inspected and is intentional literal SEARCH/REPLACE syntax inside a template string, not a merge conflict; the successful typecheck confirms it parses.
