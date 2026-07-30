---
id: coding-with-projects
title: Coding with your projects
category: Code
---

The **Code** section is a coding assistant for local projects — analyze existing code, ask how something works, find where a feature lives, or have new code written. Open it from the start screen or the switcher at the top. Everything runs fully offline.

## Choosing a project folder

Click **Choose folder** (or the folder chip in the header) and navigate to any folder on this Mac that contains code. The app reads the files directly from disk — nothing is copied or uploaded. Recently used folders appear at the bottom of the picker for one-click access.

What gets read: source code, configuration and documentation files (TypeScript, Python, Go, Rust, Java, C/C++, HTML/CSS, JSON/YAML, Markdown and many more). What gets skipped automatically: `node_modules`, `.git`, build output, virtual environments, binaries, and files over 500 KB.

You can also start **without** a folder — then the Code section is a plain coding conversation: describe what you want to build and the model writes it.

## Asking about code

Each question searches the project for the most relevant code and shows the model only those parts — so even large projects answer quickly. Answers cite files with line numbers, and the **Sources** panel under each answer shows exactly which code the model saw, so you can verify every claim.

Small projects are given to the model whole.

Follow-ups work naturally: "now add error handling to that function", "write a test for it", "explain line 42". Generated code appears in the chat — copy it with the copy button and paste it into your editor. The app never modifies files in your folder.

## The code models

The dropdown at the top right (while you are in the Code section) offers:

- **qwen2.5-coder-14b** (8.4 GB) — the default; strong, fast code understanding and generation.
- **qwen3-coder-30b** (17 GB) — the heavyweight; noticeably better on hard problems, but it needs almost all of this Mac's memory. Close other heavy apps before using it, and expect a longer first load.

Like everywhere in the app, only **one model is in memory at a time** — switching between Chat/Documents and Code swaps models automatically (a few seconds of loading).

## Organizing code chats

Code chats live in the sidebar of the Code section, separate from your document chats — with the same folders, search, rename, export and multi-select delete you already know. Each code chat remembers its project folder; one project can have many chats.

## Good to know

- The folder is re-read on every question, so answers always reflect your latest saved files.
- Very large projects are scanned up to sensible caps (2,000 files / 24 MB of text); if a project exceeds them, the most relevant parts still get found.
- The code never leaves this computer — same offline guarantee as everything else.
