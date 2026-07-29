# Building Offline Document Power for Windows — exact step-by-step guide

This creates a **brand-new, self-contained Windows installer** (one `.exe`, ~9.7 GB) with no
personal data in it. You do this **once**; afterwards the `.exe` alone installs the app on any
Windows PC — no Node.js, no internet, nothing else needed on those machines.

You need: a USB drive (or external disk) with **at least 10 GB free**, and a Windows PC with
**internet access for one step** and ~25 GB of free disk space during the build.

---

## Part 1 — On the Mac: copy the project to the USB

### What must be on the USB

Copy the **whole project folder** (`offlinedocumentpower`) to the USB, **then delete these
from the USB copy** — they are personal data or Mac-only build output, and one of them
(`node_modules`) would actually break the Windows build:

| Delete from the USB copy | Why |
|---|---|
| `node_modules/` | **Important:** contains Mac-only engine binaries — Windows must download its own |
| `dist-release/` | old Mac installers (~18 GB — also far too big for the USB) |
| `dist/` and `dist-electron/` | Mac build output, rebuilt automatically |
| `data/` | **your chats, documents and archives — personal** |
| `Screenshot*.png`, any `.pdf` files in the folder | personal files |

### What must remain on the USB (checklist)

- `server/`, `src/`, `shared/`, `electron/`, `scripts/`, `tests/` — the source code
- `public/`, `help/`, `build/` — UI assets, help articles, app icons
- **`models/`** including **`models/embeddings/`** — the AI models (~9 GB, the biggest part;
  this is exactly why the USB beats downloading)
- `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `index.html`,
  `electron-builder.yml`, `README.md`, this file

**Shortcut for the Mac side** — this Terminal command copies exactly the right things in one go
(replace `YOURUSB` with your USB drive's name as it appears in Finder):

```bash
rsync -a --exclude node_modules --exclude dist-release --exclude dist \
  --exclude dist-electron --exclude data --exclude "Screenshot*.png" \
  --exclude "*.pdf" --exclude ".DS_Store" \
  ~/offlinedocumentpower/ /Volumes/YOURUSB/offlinedocumentpower/
```

(Top-level personal PDFs are excluded; the AI models are `.gguf` files, so they are copied.)

---

## Part 2 — On the Windows PC: install Node.js (once, system-wide)

Node.js is the build tool. It is installed **on the PC itself**, not into the project folder.

1. Open <https://nodejs.org> and download the **LTS** version (green button).
2. Run the installer. **Default settings everywhere — just keep clicking Next.**
3. When it finishes, you're done with this part. (Node.js is only needed to *build* the
   installer — the finished app does not need it.)

---

## Part 3 — Copy the project onto the PC

1. Plug in the USB.
2. Copy the `offlinedocumentpower` folder from the USB to the **Desktop**.
   - Desktop is fine. `C:\` directly is not better and needs admin rights — don't bother.
   - Copying takes a while (~9 GB). Wait until it fully finishes.

---

## Part 4 — Build the installer

1. Open the `offlinedocumentpower` folder on the Desktop in the File Explorer.
2. Click into the **address bar** at the top, type `powershell` and press **Enter**.
   A blue/black window opens, already inside the right folder.
3. Type this and press Enter:

   ```
   npm install
   ```

   **This is the step that needs internet.** It downloads the project's libraries **into the
   folder** (a new `node_modules` folder appears) — including the Windows AI engine with
   automatic graphics-card support (NVIDIA/AMD/Intel). Takes a few minutes and a few hundred MB.
   *If you see "npm is not recognized": close PowerShell, open it again the same way (the PC
   needs a fresh window after installing Node.js).*

4. Then type this and press Enter:

   ```
   npm run dist:win
   ```

   This builds the installer. It takes roughly **5–15 minutes** (it packs the 9 GB of models).
   Wait until the prompt returns.

---

## Part 5 — Install and start the app

1. In the folder, open `dist-release\` — inside is
   **`Offline Document Power Setup 0.1.0.exe`** (~9.7 GB). **This file is the finished software.**
2. Double-click it. Windows SmartScreen will warn because the app is unsigned:
   click **More info → Run anyway**.
3. Follow the installer (you can choose the install location), then launch the app.

First start — what you should see:

- The welcome intro (this is a fresh installation — no chats, no documents)
- The model `qwen3-1.7b-param` selected top-right — the right default for smaller PCs
- Everything works fully offline from this moment on

Two minutes well spent on first start:

- Open the **Dashboard** (pulse icon): check the real memory status of this PC.
- **16 GB RAM or more?** Switch to `qwen3-4b-param` in the top-right dropdown — better answers.
  **8 GB?** Stay on the 1.7B.
- Drop in a PDF and ask one question. On a PC without a usable graphics card answers are
  noticeably slower than on the Mac (minute-range instead of seconds) — that is the hardware,
  not a defect; the Dashboard's capacity estimator shows what's realistic.

---

## Afterwards

- The `Setup.exe` can be copied to **any other Windows PC** and installed there directly —
  no USB project folder, no Node.js, no internet needed on those machines.
- The project folder on the PC (and the USB) can be deleted once you have the `.exe`,
  or kept for building future versions.
- Each installation keeps its own chats and documents, stored locally on that PC
  (`%APPDATA%\offlinedocumentpower`), never leaving it.

## If something goes wrong

| Problem | Fix |
|---|---|
| `npm is not recognized` | Close and reopen PowerShell (fresh window after Node install) |
| `npm install` fails midway | Check the internet connection, run `npm install` again — it resumes |
| Build fails mentioning missing engine/binaries | `node_modules` was copied from the Mac — delete that folder, run `npm install` again on the PC |
| Antivirus makes everything crawl | Some scanners inspect every file; let it finish, or temporarily exclude the folder |
| Anything else | Copy the exact error text and bring it back to the Mac session — fixable in minutes |
