---
id: performance-and-models
title: Performance and models
category: Performance & models
---

The app ships with a range of chat models plus dedicated code models. You can switch at any time in the **top-right dropdown** — your documents and chats stay exactly as they are; only the model that writes the answers changes.

## The chat models

Small and fast → large and thorough:

- **qwen3-1.7b-param** (~1.4 GB) — the smallest and fastest. Works even on 8 GB machines. Good for quick document questions; double-check important details in Sources.
- **llama3.2-3b** (~2.0 GB) — a compact all-rounder.
- **qwen3-4b-param** (~2.5 GB) — the sweet spot for document questions: noticeably more reliable than the smallest models, still fast.
- **llama3.1-8b** (~4.9 GB) and **qwen3-8b-Param** (~5.2 GB) — more polished answers, good for free chat where writing quality matters.
- **qwen3-14b** (~9.3 GB) — the most thorough answers, at the slowest pace. Best with 16 GB+ of memory.

## The code models

The **Code section** uses its own model, chosen top right while you are in that section — by default **qwen2.5-coder-14b**, tuned for reading and writing source code and for proposing applyable change blocks.

## The AI Library: aliases and dropdown order

The book icon in the **bottom-left status row** of the sidebar (next to the active model name) opens the **AI Library** — every configured model in one place, grouped exactly the way the app assigns them:

- **Chat, Documents & image prompts** — one shared pool: these models answer Chat and Documents questions and enhance image prompts.
- **Code** — independent: code chats always use a model from `models/coding/`; the two pools never mix.
- **Image models** — the generators from `models/images`.

Per model you can set:

- an **alias** — a display name of your choice. Wherever the app shows a model (dropdowns, the status row, Dashboard, capacity estimator), the alias appears; without one, the technical name is shown, exactly as before. The **technical name never changes** — it keeps identifying and loading the model, and stays visible in the AI Library so you always know which file an alias points to. Using the same alias twice in one group is flagged, not blocked.
- a **rank** — controls the dropdown order: lower numbers first, unranked models after them in their existing order. Ranks apply per group, so the Chat, Code and Image menus each keep their own order. Ranking changes presentation only, never which model is loaded.

Both are stored locally in the app settings and survive restarts.

## What to expect from response times

- The **first question after starting** takes longer — the model loads into memory first. After that it stays loaded.
- Before answering, the model goes through a capped **thinking phase** that improves quality.
- The **Capacity estimator** in the **Dashboard** shows expected response times per model — including the image models — based on measurements on this machine.

## If things feel slow

Speed depends heavily on free memory. If answers become sluggish:

- Check the **Dashboard**, which shows your current memory status.
- Close other memory-hungry apps, or use **"Unload model — free RAM"** in the model menu.
- Or switch to a **smaller model** — smaller models need less memory and answer faster.

## One model at a time

Chat and image generation never run together: generating an image frees the chat model first, and the image model leaves memory right after the picture. Your next question simply reloads its model — a few familiar seconds.
