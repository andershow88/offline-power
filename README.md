# BüttiMind - Local AI Studio

*(formerly "Offline Document Power" — the internal identifier keeps that name so existing data folders stay valid)*

A private, fully offline document-analysis app. Upload PDF/DOCX/TXT/MD files and chat about them — powered by a **built-in llama.cpp engine** with the model embedded. Nothing ever leaves your computer, and the target computer needs no other software.

## Desktop app (the installer)

- **macOS** (build on this Mac):
  `npm run dist:mac` → `dist-release/BuettiMind-…-arm64.dmg` (~9.8 GB, all three models + embedder included)
- **Windows** (one-time build on any Windows PC): install [Node.js LTS](https://nodejs.org), copy this project folder over (include `models/`, skip `node_modules/` and `dist-release/`), then:
  `npm install && npm run dist:win` → `dist-release/BuettiMind Setup ….exe`
  **Important:** the build must run on Windows and `npm install` must run there too (never copy `node_modules/` from the Mac) — that install step fetches the Windows AI-engine binaries. A Windows installer built on the Mac would ship without an engine and could not answer questions.

Disk space needed to build: about 9 GB for `models/`, ~0.7 GB for `node_modules/`, and ~18 GB for `dist-release/` (the unpacked app and the DMG each contain a full copy of the model). Budget roughly **30 GB free** for a build, and delete `dist-release/` when you no longer need the installer.

First open on another computer (the app is unsigned):

- macOS: right-click the app → **Open** → Open.
- Windows: SmartScreen → **More info** → **Run anyway**.

Where the installed app keeps things:

- Chats/settings: the per-user data folder (macOS: `~/Library/Application Support/offlinedocumentpower/data`)
- Extra models: drop additional `.gguf` files into `…/offlinedocumentpower/models`

Run the desktop shell without packaging (development): `npm run app`

## Browser mode (development)

```bash
npm install     # first time only
npm start       # builds the UI and serves at http://localhost:5175
```

Or double-click `start-app.command`. Hot-reload development: `npm run dev` (UI at http://localhost:5173). Data for browser mode lives in `data/store.json`.

## Models

The app runs any `.gguf` chat model found in `models/` (bundled into the installer at build time) or the installed app's user models folder. Currently bundled:

| Model | Size | Role |
|---|---|---|
| `qwen3-1.7b-param.gguf` | 1.4 GB | **default on fresh installs** — works on 8 GB computers |
| `qwen3-4b-param.gguf` | 2.5 GB | recommended for document questions on capable machines |
| `qwen3-8b-Param.gguf` | 5.2 GB | most polished answers; best for free chat |
| `models/embeddings/qwen3-embedding-0.6b.gguf` | 0.6 GB | semantic search (not selectable as a chat model) |

Your model choice is saved per installation; the default only applies until you pick one. Import any model you already have in Ollama — instant, no internet: `npx tsx scripts/import-from-ollama.ts <tag>`. Or download a GGUF (`Q4_K_M`) from Hugging Face into `models/`.

## Sections: Documents, Chat, Code, Images

The app opens on a start screen with four sections (order: Chat → Documents → Code → Images, switchable anytime from the header). The whole UI is bilingual (German/English, EN/DE switch next to the theme toggle); a Tips & Tricks panel in the header documents shortcuts and workflows.

- **Chat** — free conversation with the model; documents are never searched here.
- **Documents** — the core experience: upload files (PDF, DOCX, XLSX, PPTX, TXT, MD, CSV, JSON, LOG), ask, verify citations.
- **Code** — point a chat at a local project folder: a project explorer panel shows every scanned file (tree, search, per-file selection, searchable/resizable preview); the folder is re-read per question (ignoring `node_modules`, `.git`, build output, binaries; caps 2,000 files / 24 MB), chunked by lines and searched with the identifier-aware BM25 index; office documents inside the folder (xlsx/pptx/docx/pdf) are parsed and indexed too. Answers cite `file` + line ranges with a verifiable Sources panel; the model can propose **edit blocks** that apply only after preview/confirmation, with automatic backups and revert. Documents can also be attached directly to a code chat. Code models live in `models/coding/` (kept out of the chat dropdown) — note: the packaging filter bundles every `.gguf` under `models/`, **including** `models/coding/`, so remove them before building if a slim installer is wanted.
- **Images** — offline text-to-image generation via the **bundled stable-diffusion.cpp** (`vendor/sdcpp`, shipped as `resources/sdcpp`; no Ollama, no external service). Model files live in `models/images/` (z-image-turbo and/or flux2-klein sets). Strict one-model rule: the chat model is freed before a generation; the image model lives only inside the short-lived `sd-cli` process. Images land in `data/images/<month>/` with a manifest and the prompt embedded in the PNG; the Dashboard tracks count, timing and disk usage.

## Branding

Source assets live in `offline-document-power-brand/` (not shipped in the app). Derived files in use:

- `build/icon.icns` / `build/icon.ico` — application icons, referenced by `electron-builder.yml`. Regenerate the macOS icon with `iconutil -c icns offline-document-power-brand/app-icons/OfflineDocumentPower.iconset -o build/icon.icns`.
- `public/` — favicons, Apple touch icon and web manifest served with the UI.
- `src/components/Logo.tsx` — the in-app symbol, drawn with `currentColor` so it follows the light/dark theme.

## Document size limits

There is no practical size limit anymore. Documents are split into small overlapping sections that remember their page and heading; per question, hybrid search (exact keywords + semantic meaning) picks the ~8 most relevant sections and only those go to the model. A 300-page manual indexes in under a second and answers in seconds, with `[file, p. N]` citations and a Sources panel to verify them. Small documents (under ~4,000 tokens) are given to the model whole.

One honest limitation: broad requests like "summarize the entire document" also only see the best-matching sections — treat such answers as an overview, not an exhaustive scan.

## Supported files

PDF, DOCX, XLSX, PPTX, TXT, MD/Markdown, CSV, JSON, LOG — up to 30 MB each, and up to 10 documents per chat (select several at once, or drop them together into the window). Excel sheets become tables (capped at 500 rows × 40 columns per sheet, with an explicit truncation note); PowerPoint decks are cited by slide number. Scanned PDFs without a text layer are not supported (no OCR by design).

## Portable use (external drive / another Mac)

The app bundle is fully self-contained (models + engines included) — see the in-app Help article "Moving to another Mac". Short version: use an **APFS-formatted** drive for a direct `.app` copy (exFAT/FAT32 break the bundle — ship the DMG there instead), Apple Silicon + macOS 12+ required, first launch on a new Mac takes minutes (one-time scan). A folder named `BuettiMind-Data` next to the `.app` makes chats, settings, images and extra models live there and travel with the drive.

## How it works

The engine (llama.cpp via node-llama-cpp) runs inside the app process — no Ollama, no services, no network; it can never download anything at runtime. The server binds to 127.0.0.1 only and rejects foreign Host headers. Chats without documents are normal free chat; with documents attached, each message is routed automatically: document questions retrieve passages, follow-up writing tasks ("write an email from that") use the conversation instead.

While an answer is streaming, stop it with the ⏹ button or the **Esc** key. The model's reasoning streams into a collapsible "Thinking" box and collapses when the answer starts. The model stays in RAM between questions — **"Unload model — free RAM"** in the model dropdown evicts it. The Library panel manages documents and cleanup, the Dashboard shows statistics, memory status and a capacity estimator, and the Help center (with a built-in assistant) explains everything — all fully offline.
