---
id: performance-and-models
title: Performance and models
category: Performance & models
---

The app includes two AI models. You can switch between them at any time.

## The two models

- **qwen3-1.7b-param** — the smallest and fastest model (about 1.4 GB). It is the **default on a fresh installation** so the app works even on computers with only 8 GB of memory. Good for document questions; on complex topics its answers are simpler and can contain small mix-ups, so double-check important details in Sources.
- **qwen3-4b-param** — the recommended model for document questions on capable computers (about 2.5 GB, around **40 tokens per second**). Noticeably more reliable than the 1.7B.
- **qwen3-8b-Param** — gives **more polished answers** and is the better choice for **free chat without documents**, where writing quality matters most (about 5.2 GB).

Your model choice is saved — the default only applies until you pick one yourself.

**Switch anytime** in the **top-right dropdown**. Your documents stay exactly as they are — **no re-upload needed**. Only the model that writes the answers changes.

## What to expect from response times

- The **first question after starting the app takes a few seconds longer**, because the model is loading into memory. After that it stays loaded.
- **Typical answers start in about 3–7 seconds.**
- Before answering, the model goes through a **thinking phase** (its reasoning). This adds some time but **improves answer quality** — and it is **capped**, so it can never run on indefinitely.

## If things feel slow

Speed depends heavily on free memory. **Heavy multitasking with little free RAM slows everything down** — the model has to compete with your other apps. If answers become sluggish:

- Check the **System panel**, which shows your current memory status.
- Close other memory-hungry apps.
- Or switch to a **smaller model** (4B, or 1.7B on low-memory computers) — smaller models need less memory and answer faster.
