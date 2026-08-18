---
id: coding-with-projects
title: Coding with your projects
category: Code
---

The **Code** section is a coding assistant for local projects — analyze existing code, ask how something works, find where a feature lives, or have new code written. Open it from the start screen or the switcher at the top. Everything runs fully offline.

## Choosing a project folder

Click **Choose folder** (or the folder chip in the header) and navigate to any folder on this Mac that contains code. The app reads the files directly from disk — nothing is copied or uploaded. Recently used folders appear at the bottom of the picker for one-click access.

What gets read: source code, configuration and documentation files (TypeScript, Python, Go, Rust, Java, C/C++, HTML/CSS, JSON/YAML, Markdown and many more — any readable text file, whatever its extension), **plus office documents in the folder: Excel (.xlsx), PowerPoint (.pptx), Word (.docx) and PDF** — their extracted text is searchable and previewable like code. What gets skipped automatically: `node_modules`, `.git`, build output, virtual environments, binaries, and code files over 500 KB (office documents up to 15 MB).

You can also start **without** a folder — then the Code section is a plain coding conversation: describe what you want to build and the model writes it.

## Asking about code

Each question searches the project for the most relevant code and shows the model only those parts — so even large projects answer quickly. Answers cite files with line numbers, and the **Sources** panel under each answer shows exactly which code the model saw, so you can verify every claim.

Small projects are given to the model whole.

Follow-ups work naturally: "now add error handling to that function", "write a test for it", "explain line 42". Generated code appears in the chat — copy it with the copy button and paste it into your editor.

## The project file panel

Once a folder is chosen, a **file panel** opens next to the chat (toggle it with the list button in the header). It shows every file the scan recognized, as a collapsible tree with search:

- **Click a file name** for a read-only preview — syntax-highlighted by file type, searchable (⌘F, Enter/Shift+Enter between matches) and resizable.
- **Tick checkboxes** to focus the model on specific files: answers then use exactly those files, and a pill above the input shows the active selection. Folder checkboxes select whole subtrees. Clear the selection to use the whole project again.

## Letting the model change files

Ask for a change ("fix this bug", "implement X") and the model proposes it as **change cards** under its answer: per file you see exactly what gets replaced by what. **Nothing is written until you click Apply** — you can apply all or only some files, every application is backed up automatically, and **Revert** restores the previous state. If a file changed on disk since the model read it, that edit fails with a clear message instead of corrupting the file.

## Attaching documents to a code chat

You can also attach files directly to a code chat — paperclip or drag & drop, same as in the Documents section (PDF, Word, Excel, PowerPoint, Markdown, JSON, …). The model then sees your code AND the documents together: hand it an Excel with the data and say "build an HTML page from this", or attach a spec PDF and ask for the implementation. Alternatively, just place the file inside the project folder — it shows up in the file panel automatically.

## The code models

The dropdown at the top right (while you are in the Code section) offers the models from `models/coding/` — by default **qwen2.5-coder-14b** (8.4 GB), with strong, fast code understanding and generation.

Like everywhere in the app, only **one model is in memory at a time** — switching between Chat/Documents and Code swaps models automatically (a few seconds of loading).

## Organizing code chats

Code chats live in the sidebar of the Code section, separate from your document chats — with the same folders, search, rename, export and multi-select delete you already know. Each code chat remembers its project folder; one project can have many chats.

## Good to know

- The folder is re-read on every question, so answers always reflect your latest saved files.
- Very large projects are scanned up to sensible caps (2,000 files / 24 MB of text); if a project exceeds them, the most relevant parts still get found.
- The code never leaves this computer — same offline guarantee as everything else.
