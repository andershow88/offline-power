---
id: storage-and-cleanup
title: Storage and cleanup
category: Storage & cleanup
---

Everything the app stores lives **inside the app's private data folder on this computer**. Nothing is stored anywhere else.

## What is stored

- **Chats and messages** — your conversations.
- **Extracted text per page** — the readable text taken from your documents.
- **Search indexes** — the keyword index used for exact matches.
- **Embeddings** — the numeric fingerprints used for meaning-based search.

**Your original files are not kept.** The app stores only the extracted text, so your originals stay wherever you keep them. And if you add the **identical file** to several chats, its data is **stored only once**, no matter how many chats use it.

## What deleting does

- **Deleting a document from a chat** removes its stored data — as soon as **no other chat** is still using that same file.
- **Deleting a chat** removes the conversation. If any document data is left behind, the **System panel's cleanup** removes those leftovers.

## Keeping a copy

**Export** saves a chat as a file you own. Use it when you want a permanent copy of a conversation outside the app.

## Do you need to clean up regularly?

No. At normal usage, **nothing requires regular cleanup**. The app manages its own storage, and the **System panel warns you** if anything ever needs attention — such as low disk space or leftover data worth removing.
