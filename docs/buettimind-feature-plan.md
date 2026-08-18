# BüttiMind Feature Plan

**Date:** 2026-08-18 · **Basis:** working tree on `main` (post sd.cpp image rework, node-llama-cpp 3.20.0, 84/84 tests) · **Author:** code review of the actual sources, not assumptions

> **Status: IMPLEMENTED (2026-08-18).** All five phases shipped the same day, all six §8 decisions approved as recommended. 115/115 tests; E2E-verified with the real models (edit blocks proposed on first ask, apply/revert roundtrip, XLSX→HTML with correct data and citation). DMG rebuilt and installed to /Applications. Deviation from plan: the applied-state of edits is persisted as `Message.editReport` (more robust than deriving it from the follow-up doc message).

Five requested improvements, each grounded in what the code does today. Ground rules that apply to every feature:

- **Fully offline.** Nothing here needs the network at runtime. The Electron shell already blocks all non-loopback traffic (`electron/main.ts` → `lockDownNetwork()`); every feature below runs through the local Express server and `node:fs`.
- **Follow the existing architecture.** Server logic in `server/*.ts` with pure, testable functions; types in `shared/types.ts`; UI from the existing token/`ui.tsx` primitives; tests in `tests/*.test.ts` (node:test via tsx).
- **One new dependency total** (exceljs, for feature 4) — flagged for approval below. Everything else is built from what is already installed.

**Summary table**

| # | Feature | What already exists | Net-new work | Est. effort |
|---|---------|--------------------|--------------|-------------|
| 1 | Theme toggle on welcome screen | Complete light+dark theme system, toggle in sidebar | One button in the header on the home view | ~½ hour |
| 2 | Project explorer with file selection | Folder picker, scanner, BM25 search, per-chat folder | File-tree panel, search, multi-select, selection-aware prompts | 1.5–2 days |
| 3 | Model edits local files | Nothing writes user files today (by design) | Edit-block format, parser, preview/apply/revert pipeline | ~2 days |
| 4 | Excel/Word/PowerPoint/… uploads | PDF, DOCX, TXT, MD, CSV, JSON, LOG already work | XLSX + PPTX parsers, clean legacy rejections | ~1 day |
| 5 | Portable to another Mac | App bundle is already fully self-contained | Portable-data mode + transport guide | ~½ day + rebuild |

Recommended order: 1 → 2 → 3 → 4 → 5 (rationale in §7). Features 2+3 belong together; 4 is independent and can be pulled forward.

---

## 0. Verified current state (the 60-second map)

Read before planning; all statements checked in the sources on 2026-08-18.

- **Shell:** Electron (`electron/main.ts`) starts the Express server (`server/index.ts`) on a stable loopback port and loads it in a BrowserWindow; browser mode runs the same server on port 5175 (`server/main.ts`). Renderer network is restricted to loopback; external links open in the system browser.
- **Sections:** `'chat' | 'docs' | 'code'` own their chats exclusively (`Chat.section`); Images is a fourth view without chats. The app opens on `HomeScreen.tsx` (view `'home'`).
- **Theme:** two full palettes in `src/index.css` (`:root` = light, `.dark` = dark, all UI colors are tokens); `public/theme-init.js` applies the saved theme before first paint (localStorage `theme`, falls back to the OS setting); `App.tsx` owns `theme` + `toggleTheme`; the only toggle button sits in the sidebar footer (`Sidebar.tsx`, Sun/Moon) — and the sidebar renders only in chat-like views, never on home.
- **Code section:** a chat points at `Chat.codeFolder` (validated in `PATCH /api/chats/:id`). Per question, `server/code.ts` scans the folder (caps: 2 000 files / 24 MB total / 512 KB per file / depth 24; ignore-dirs; content-based binary probe; symlinks skipped), chunks by lines (60/10) and searches with the identifier-aware BM25; results are cached 15 s per folder. `buildCodePrompt()` (`server/index.ts`) inlines the whole project when ≤ 4 000 tokens, else takes the top-10 chunks. The scan already produces `files: {rel, bytes, lines}[]` — exactly what a file tree needs; it is just never sent to the client. The folder picker (`FolderPicker.tsx` + `GET /api/code/browse`) lists **directories only**.
- **Documents section:** upload → `server/parse.ts` → `ingestText()` into the library (SHA-256 dedup, chunking 350/60, BM25 + vector embeddings). Parser support today: **PDF** (unpdf, real pages), **DOCX** (mammoth — already a dependency), **TXT/MD/MARKDOWN/CSV/JSON/LOG** (logical ~3 000-char pages). `.doc` gets a clean 415. `SUPPORTED_EXTENSIONS` in `shared/types.ts` drives both the server check and the UI accept list. Upload cap 30 MB, 10 documents per chat.
- **Models:** embedded engine (node-llama-cpp), GGUFs from `MODELS_DIRS` (userData models + bundled `Resources/models`); code chats use `settings.codeModel` from `models/coding/`. Image generation runs a bundled `sd-cli` (stable-diffusion.cpp) — **no external software required anymore**.
- **Packaging:** `npm run dist:mac` → arm64-only DMG; `extraResources` ships `models/**`(gguf/safetensors/sft) and `sdcpp/`; server node_modules ship with the app (esbuild bundles with `packages: 'external'`). Data lives in `~/Library/Application Support/offlinedocumentpower/`.
- **Nothing in the app writes to user files today.** The code scanner is strictly read-only; the only writes go to the app's own data directory. Feature 3 changes that deliberately and needs its own safety rails.

---

## 1. Theme selection on the welcome screen

### Already exists (this feature is 90 % built)

The entire theme machinery is done: both palettes, flash-free startup, persistence, and a working toggle. The single gap: **the toggle is unreachable on the home screen** because it lives in the sidebar and home has no sidebar. The header bar (`App.tsx`, the `h-14` strip) renders on home too — its left side is currently empty there. That empty top-left corner is exactly where the user asked for the control.

### Changes

1. **`src/App.tsx`** — extract the sidebar's Sun/Moon button into a tiny `ThemeToggle` (props: `theme`, `onToggle`; same icon-button styling as the neighboring header buttons). Render it as the first header child when `view === 'home'`. State and persistence (`toggleTheme`, localStorage `theme`) already exist — reuse, don't duplicate.
2. **`src/components/Sidebar.tsx`** — replace the inline footer button with the same `ThemeToggle` (keeps one source of truth; sidebar keeps its labeled variant if preferred).
3. **Consistency audit (15 min, no code expected):** the UI is token-based throughout; the few hardcoded colors are semantic status colors that already carry `dark:` variants (e.g. the amber hint on `HomeScreen.tsx`) and theme-neutral modal overlays (`bg-black/50`). Flip to light mode once and walk all views (Home, Chat, Docs, Code, Images, Dashboard, Library, Help) — the newer Images/Dashboard panels are the only places a stray contrast issue could hide.

### Decisions / limitations

- Two-state toggle (Light/Dark) matches the existing behavior. A third "System" option exists implicitly only before the user toggles for the first time (`theme-init.js` falls back to the OS); making "System" an explicit third state is possible but not requested — skip.
- localStorage is origin-scoped; the packaged app's stable-port design (51735) already protects persistence. No change needed — just don't touch the port logic.

### Tests / verification

Pure UI; no unit tests warranted. Manual: toggle on home → enter each section → theme consistent; restart app → theme remembered; packaged app same behavior.

---

## 2. Project explorer for the Code section (tree, search, multi-select)

### Already exists

Folder choice (picker, validation, per-chat persistence), the complete scan with sensible caps, BM25 search, a prompt-side text file-tree, and a summary chip. The scanner already computes per-file `rel`, `bytes`, `lines` — the data for a Solution-Explorer-style tree exists server-side on every scan and is simply never exposed.

### Gap

No client-visible file list, no per-file selection, no way to focus the model on specific files. (This also answers "best performance" from the request: the local Express server reads the disk directly with `node:fs` — the fastest possible access path, identical in Electron and browser mode. Browser File System Access APIs would be slower and add a second code path; not needed.)

### Design

**Server (small):**

- `GET /api/code/files?path=` → `{ files: {rel, bytes, lines}[], truncated: boolean }`, straight from the existing cached scan (`getIndex(root).scan`). New export `listFiles(root)` in `server/code.ts`; validate with `isValidFolder`. Zero new scan logic; respects all existing caps; 15 s cache makes repeated calls free.
- `GET /api/code/file?path=&rel=` → raw text of one file for the preview pane. **Whitelist, not path math:** serve only if `rel` is present in the current scan's file list (this kills traversal and symlink tricks in one stroke — the scan already excluded them); files are ≤ 512 KB by scan rule.
- `PATCH /api/chats/:id` accepts `codeSelection: string[] | null` (code chats only, like `codeFolder`): sanitize to strings, reject entries containing `..` or leading `/`, dedupe, cap at 200 entries. `StoredChat` extends `Chat`, and `toPublicChat` spreads — the new optional field flows through with **no store migration** (absent = undefined = "no selection").

**Prompt (`buildCodePrompt` in `server/index.ts`):**

When `chat.codeSelection` is non-empty, narrow the context to those files, in this priority:

1. All chunks of the selected files fit ≤ `INLINE_MAX_TOKENS` (4 000) → inline them whole (mirrors the existing small-project path; header: `The selected files from project "X" (complete):`).
2. Otherwise BM25 as today but hits filtered to selected rels (search with a widened `topK`, filter, trim to `CODE_TOP_K`); header names the selection and includes the file tree of **selected** files.
3. Selection entries that no longer exist on disk are dropped silently at prompt time (files get renamed outside the app; the UI re-syncs on the next tree load).

Empty/undefined selection = exactly today's behavior. Sources/citations (`unit: 'lines'`) unchanged.

**UI (the bulk of the work): new `src/components/CodeExplorer.tsx`**

- A second collapsible panel between the chat sidebar and the conversation, rendered only in the Code view with an active chat + folder. Collapsed by default when no folder is chosen.
- Build the nested tree client-side from the flat `rel` list (trivial at ≤ 2 000 files; no virtualization needed — render folders lazily on expand as a cheap guard).
- Per row: chevron (dirs), name, subtle byte/line count; checkbox per file; folder checkbox = tri-state toggle of the subtree. Selection lives in component state and PATCHes to the chat debounced (~500 ms), so it survives restarts and stays per-chat.
- Search field on top: case-insensitive substring filter over `rel` paths, matching files shown with their parent chain auto-expanded. Client-side only — instant.
- Footer: `N files selected · ~X tokens` (estimate: `bytes / 3.5`, labeled as an estimate), Clear button, and the existing `truncated` badge when the scan hit its caps ("showing the first 2 000 files").
- Click on a file name (not the checkbox) → read-only preview modal (monospace `<pre>`, existing modal primitives, Esc handling via the app's capture-phase convention).
- Panel is resizable with the exact drag pattern from `Sidebar.tsx` (persist as `odp-explorer-width`); expanded-dirs set persisted per folder path (`odp-explorer-open:<folder>`). Header keeps the existing folder chip; add a small panel-toggle button next to it.
- Composer area: when a selection is active, a small pill "Answering from N selected files" with an ✕ to clear — the user must always see *why* the model looks only at some files.

### Decisions / limitations

- The tree shows what the **scan** sees (text files within caps). Binary files and ignore-dirs stay invisible on purpose — showing files the model can never read would mislead. The truncated badge is the honest signal for huge repos.
- Selection cap 200 files: beyond that, selecting defeats its purpose (context is ~4 k tokens); the UI disables further checks with a hint.
- `hasCode`-style pre-filtering is not applied to the tree: config-only folders are valid projects.

### Tests

`tests/code.test.ts` additions: `listFiles` shape + cache reuse; preview whitelist (traversal attempts `../`, absolute paths, unknown rel → 404); selection sanitization in PATCH; `buildCodePrompt` selection paths (inline-whole vs filtered-BM25 vs stale-rel dropping) as pure assertions. E2E: point a chat at this very repo, select 2 files, verify the answer cites only them.

---

## 3. Local code analysis and editing (model modifies files)

### Already exists

"Inspect selected files" is feature 2's selection + the existing ask flow — nothing extra to build. For **editing**, nothing exists: no code path writes user files, and the answer pipeline treats model output as display-only text. Everything below is new, and the safety rails are the point.

### Design

**Edit format the model emits (decision — recommended):** Aider-style search/replace blocks, plus a create form for new files. Chosen over full-file rewrites because a local 14B model streaming a 400-line file at ~35 tok/s costs minutes and truncation risk, while S/R blocks are short, self-verifying (the SEARCH text must still exist), and battle-tested with local models.

````
```edit src/lib/util.ts
<<<<<<< SEARCH
export function errMsg(e: unknown): string {
  return String(e)
}
=======
export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
>>>>>>> REPLACE
```

```create src/lib/newHelper.ts
<full file content>
```
````

**Parser: new `shared/edits.ts`** — `parseEditBlocks(text): ProposedEdit[]`, pure and unit-tested, shared by server and client (same import pattern as `shared/types.ts`). Tolerant of surrounding prose; strict inside blocks. Messages without blocks parse to `[]` → the feature is invisible until the model actually proposes changes.

**Prompting:** a new `SYSTEM_PROMPT_CODE` constant used by code chats only — the existing system prompt plus ~15 lines defining the edit format and when to use it ("when the user asks you to change/fix/implement, emit edit blocks; keep SEARCH sections minimal and exact; never invent file paths — use the ones shown"). Note on the KV-cache design: the system prompt must be byte-stable, which this preserves *per section* — every code chat shares the same prefix, exactly as every docs chat does today.

**Apply pipeline: `POST /api/chats/:id/edits`** with `{ messageId, apply: number[] }` (indexes into the parsed blocks of that stored message — server re-parses; the client never sends file content):

Per edit, in order, each failure downgrading only that edit to `{status:'failed', reason}`:

1. Chat is a code chat with a valid `codeFolder`.
2. `rel` is relative, contains no `..`, resolves (realpath) **inside** realpath(root) — symlink-escape proof — and not into `.git/` or any ignore-dir.
3. Target file ≤ 512 KB (`MAX_FILE_BYTES`, same cap as the scanner) for edits; `create` refuses when the file exists (explicit overwrite flag in the UI re-sends with `overwrite: true`).
4. SEARCH must match **exactly once** (fallback: line-trimmed comparison for whitespace drift); zero matches → "the file changed since the model read it", multiple → "ambiguous".
5. Before the first write of a batch: back up every touched original to `DATA_DIR/code-backups/<chatId>/<timestamp>/<rel>` plus a `manifest.json`; writes are atomic (tmp + rename — the store's existing pattern).
6. After the batch: invalidate the folder's scan cache (new `invalidateFolder(root)` export in `code.ts`) so the next question sees the new code, and append a `doc`-role message: `Applied 3 changes (1 failed) — backup 2026-08-18-1412`.

**Revert: `POST /api/chats/:id/edits/revert`** with `{ backupId }` — restores the manifest's files (same path validation), backing up the pre-revert state first so revert is itself reversible. Backups are plain files under the app's data dir; the Dashboard's storage view picks the folder up automatically via `dirBytes`.

**UI (`ChatView.tsx`):** when a finished assistant message parses to ≥ 1 edit, render a "Proposed changes (N files)" card under it: per file the path, the SEARCH pane (red-tinted) and REPLACE pane (green-tinted) — S/R **is** the diff, so no diff dependency is needed — checkboxes, Apply selected / Apply all. After applying: per-file status badges, the backup id, and a Revert button. **Never auto-apply; no "always allow".** Applied state is derived from the follow-up doc message, so it survives reloads without new persistence.

### Decisions / limitations (stated honestly)

- A local 14B coder model will sometimes emit near-miss SEARCH text or skip the format entirely. The workflow is **propose → preview → apply**, deliberately not autonomous editing; failures are per-edit and explain themselves. Feature 2's file selection materially raises edit quality (the model sees whole files instead of BM25 chunks) — build 2 before 3.
- Multi-file refactors work but expect an iteration or two; the chat history keeps context.
- Out of scope v1: renaming/deleting files via blocks (create+edit covers the real use cases; destructive ops need their own UX), running tests/builds from the app.

### Tests

`tests/edits.test.ts`: parser (clean blocks, prose around, broken fences, nested backticks, create form); apply engine against temp dirs (exact match, whitespace fallback, zero/multi match, traversal + symlink escapes rejected, backup + revert roundtrip, cache invalidated). Route guards (wrong section, no folder). E2E with the real model: toy project, "fix the off-by-one in x()" → block renders → apply → file changed → revert restores.

---

## 4. Individual documents: Excel, PowerPoint (Word & Co. already work)

### Already exists — more than the request assumes

DOCX (mammoth), CSV, JSON, MD, TXT, LOG, PDF all upload, index, and answer with citations **today**. The genuinely missing formats from the request: **XLSX** and **PPTX**. (`.doc` already gets a clean "save as .docx" 415; `.xls`/`.ppt` should get the same treatment.)

### Design

All changes concentrate in `server/parse.ts` + `shared/types.ts`; the ingest/RAG/UI pipeline downstream needs **zero changes** (accept list and drag-drop labels derive from `SUPPORTED_EXTENSIONS`).

**XLSX — needs the one new dependency: `exceljs` (pure JS, maintained; runs fully offline; goes into `dependencies` since server deps ship with the app).**

- Parse: workbook → one **logical page per sheet**, formatted as `Sheet: <name>` + a Markdown table (formatted cell text, so dates/numbers keep their display form).
- Caps (defaults, adjustable): 500 rows × 40 columns per sheet, with an explicit `… N more rows truncated` marker line — never silent. Trailing empty rows/columns trimmed. `realPages = false` → citations read `[budget.xlsx, part 2]` where part 2 = sheet 2.
- Markdown tables were chosen deliberately: the model reads them reliably, and the "make an HTML page from this Excel" use case becomes a straight table→HTML transformation.

**PPTX — no good maintained lib exists; parse the format directly (it is a zip of XML):**

- Unzip (jszip if it arrives as exceljs's transitive dependency — verify at install; otherwise `fflate`, ~8 KB), read `ppt/slides/slide<N>.xml` sorted numerically, extract the `<a:t>` text runs per slide.
- One slide = one page with `realPages = true` → citations read `[deck.pptx, p. 3]` meaning slide 3, which is exactly how people talk about decks. Speaker notes: skipped in v1 (separate XML part; easy follow-up).

**Housekeeping:** `SUPPORTED_EXTENSIONS` += `'xlsx', 'pptx'`; `.xls`/`.ppt` → 415 "save as .xlsx/.pptx"; a line in `help/documents-and-search.md`.

### Decisions / limitations

- **Inline threshold reality:** sheets/decks ≤ ~4 000 tokens go into the prompt whole → faithful transformations. Larger files go through retrieval (top-8 passages) like every big document — a full-table HTML export of a 5 000-row sheet would only see excerpts. State this in the help article; a per-message "use the entire document" override is a possible later enhancement, out of scope here.
- 30 MB upload cap stays (a 30 MB xlsx is already enormous as text).
- Formulas: values are extracted, formulas are not evaluated beyond what the file stores (exceljs exposes cached results — use them).

### Tests

`tests/parse.test.ts` additions with **fixtures generated in-test** (exceljs writes a tiny workbook; the zip lib assembles a 2-slide pptx) — no binary blobs in the repo. Assert: sheet naming + order, truncation markers, umlauts survive, slide order for `slide2.xml` vs `slide10.xml` (numeric sort), `.xls` 415.

---

## 5. Portability: run it from a drive on another Mac

### Already exists — the hard part is done

Since the sd.cpp rework, `BuettiMind.app` is **fully self-contained**: all chat/code/embedding models, both image-model sets, the sd-cli binary, and the engine's Metal binaries live inside `Contents/Resources`. The target Mac needs no Ollama, no Node, no installer. What does *not* travel today: user data (chats, settings, generated images) sits in `~/Library/Application Support/offlinedocumentpower/` on each machine.

### Design

**a) Transport — the decisive constraint is the drive's filesystem, so document it as a rule:**

| Drive format | Bare `BuettiMind.app` copy | Why |
|---|---|---|
| APFS (recommended) | ✅ copy & even run in place | preserves symlinks + xattrs |
| exFAT | ❌ app breaks | Electron's `.framework` symlinks don't survive |
| FAT32 | ❌ impossible | 4 GB file cap < 9.3 GB model files |
| any format, app inside the **DMG** | ✅ | the DMG is the container; mount & drag on the target |

Recommendation: an APFS-formatted external SSD (USB3/Thunderbolt — models memory-map from disk, so drive speed = model load speed). On slower media, ship the existing DMG and install to the target's `/Applications`.

**b) Portable data mode — the one code change (`electron/main.ts`):**

If a folder named **`BuettiMind-Data`** exists next to the `.app`, use it instead of userData: `STORE_DIR = <it>/data`, and prepend `<it>/models` to `MODELS_DIRS`. Guards: the folder must be writable, and the app must not be running translocated (path under `…/AppTranslocation/` → ignore portable mode). Resolution logic as a pure exported helper (`resolvePortableDirs(exePath, fsProbe)`) for testability. Result: chats, settings, generated images, and any extra models travel on the drive; without the folder, behavior is byte-for-byte today's. No migration, no settings UI — the folder's existence is the switch (create it once on the drive; document in the guide).

**c) Target-Mac requirements (goes into the guide verbatim):**

- **Apple Silicon only** (the build targets arm64; an Intel build would be a separate target and is out of scope — decision to confirm below).
- macOS 12 Monterey or newer (Electron 43 support floor).
- RAM: 8 GB runs the small models; 16 GB+ for the 9 GB models and image generation. The app's existing memory report handles the rest.
- ~55 GB free disk if installing locally; zero if running from the drive.
- First launch on a new Mac can take **minutes** (one-time Gatekeeper scan of a ~50 GB bundle — observed on this machine). If macOS complains about an unverified developer (the app is unsigned): right-click → Open, once. Local builds carry no quarantine flag, so usually it opens directly.

**d) Deliverables:** the `resolvePortableDirs` change; a new help article `help/moving-to-another-mac.md` (ships automatically into the in-app Help + search); a short README section. No new build targets — the existing DMG plus APFS-copy covers every case.

### Tests / verification

Unit: `resolvePortableDirs` (folder present/absent/read-only/translocated path). Manual checklist on the second Mac: app starts, chat model loads, one image generates, new chats land in `BuettiMind-Data/data`, and after unplugging the drive the app on this Mac still uses its normal userData.

---

## 6. Cross-cutting

**Offline guarantee — untouched.** Theme = CSS; explorer + edits = `node:fs` through the local server; parsers = pure-JS in-process; portability = packaging. `lockDownNetwork()` stays as is. The single `npm install exceljs` happens once on the dev Mac.

**New dependencies (need your OK per house rules):**

| Package | For | Why this one | Runtime network |
|---|---|---|---|
| `exceljs` | XLSX parsing | maintained, pure JS; the npm build of SheetJS is stale | none |
| (`fflate`) | PPTX unzip | **only if** jszip doesn't arrive as exceljs's transitive dep | none |

No diff library (S/R blocks are their own diff), no UI libraries, nothing else.

**Quality gates per phase:** `npm test` (84/84 green today — keep it green), `npm run typecheck`, `npm run build`; new unit tests as listed per feature; E2E checks with the real models for 2/3/4. One packaged-app smoke test at the very end.

**Windows side note:** everything above is platform-neutral by construction (`node:path`, no mac-only APIs; sd-cli binaries already vendored for win32-x64). The frozen `windows/` copy stays untouched per the existing decision; the next Windows rebuild picks all of this up.

---

## 7. Suggested build order

1. **Theme on home** (½ h) — instant win, zero risk, no dependencies.
2. **Project explorer + selection** (1.5–2 d) — the foundation feature; also the biggest UI piece.
3. **Editing** (2 d) — builds on the explorer's file plumbing and benefits from selection-focused prompts.
4. **XLSX/PPTX** (1 d) — fully independent; can be swapped earlier if it's more urgent.
5. **Portability** (½ d) — last, because the **DMG rebuild** (each one churns ~53 GB) should happen exactly once, after everything above has landed.

Total: roughly 5–6 focused days plus one final DMG build and the second-Mac verification.

---

## 8. Decisions needed before starting

1. **`exceljs` as the one new dependency** — OK? (Only hard requirement in the plan.)
2. **Edit workflow = preview → apply per file, never auto-apply** — confirmed? (Autonomous editing is deliberately excluded in v1.)
3. **Excel cap defaults** 500 rows × 40 cols per sheet (larger → retrieval excerpts) — OK, or different numbers?
4. **Portable folder name `BuettiMind-Data`** next to the .app — OK?
5. **Legacy `.xls`/`.ppt`: clean rejection** with a "save as" message (recommended) — or should legacy support be added (would require the stale SheetJS)?
6. **Intel Macs stay out of scope** (arm64-only build) — confirmed?
