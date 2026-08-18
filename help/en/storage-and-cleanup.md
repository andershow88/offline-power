---
id: storage-and-cleanup
title: Storage and cleanup
category: Storage & cleanup
---

Everything the app stores lives **inside the app's private data folder on this computer**. Nothing is stored anywhere else.

## What is stored

- **Chats and messages** — your conversations, in every section.
- **Extracted text per page** — the readable text taken from your documents.
- **Search indexes and embeddings** — the keyword index and the numeric fingerprints used for meaning-based search.
- **Generated images** — the PNGs from the Images section (each with its prompt embedded).
- **Code-edit backups** — automatic safety copies of files the model changed for you, so Revert always works.

**Your original files are not kept.** The app stores only the extracted text, so your originals stay wherever you keep them. And if you add the **identical file** to several chats, its data is **stored only once**.

## What deleting does

- **Deleting a document from a chat** removes its stored data — as soon as **no other chat** is still using that same file.
- **Deleting a chat** removes the conversation. If any document data is left behind, the **Library's cleanup** removes those leftovers.
- **Deleting an image** in the gallery permanently removes the image file.

## Keeping a copy

**Export** (in a chat's ⋯ menu) saves the conversation as a Markdown file you own. Use it for a permanent copy outside the app.

## Do you need to clean up regularly?

No. At normal usage, **nothing requires regular cleanup**. The app manages its own storage; the **Library** shows what is indexed and offers cleanup, and the **Dashboard** warns you if disk space or memory ever needs attention.
