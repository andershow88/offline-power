---
id: glossary
title: Glossary
category: Understanding answers
---

Plain-language explanations of the terms you may see in this app.

**Token** — The unit AI models use to measure text. One token is roughly **4 characters of English text**, so a token is usually a short word or part of a word. All size limits in this app are measured in tokens.

**Context window** — The model's **working memory**: everything it can "see" at once while answering — your question, the retrieved passages, and the conversation so far. Here it is **40,960 tokens**. Anything that does not fit simply is not visible to the model.

**Chunk / section** — A small piece of a document, roughly **350 tokens** long, that carries its **page number** and heading with it. Documents are cut into these overlapping pieces so search can find exactly the right spot, and citations can point to the right page.

**Embedding / vector** — A **numeric fingerprint of meaning**. Each section of text is turned into a list of numbers that captures what it is about. Sections with similar fingerprints have similar meaning — this is how the app finds relevant passages even when your question uses different words than the document.

**Keyword index** — The **exact-word search** side of the app. It matches precise strings, which makes it ideal for IDs, part numbers, and acronyms where the exact characters matter.

**RAM / unified memory** — The fast memory **where models live while they are running**. Model needs range from about **1.4 GB (1.7B)** to about **9.3 GB (14B)**; the **embedder** (which creates the numeric fingerprints) adds about **0.7 GB**. If your computer is low on free memory, models run more slowly — the Dashboard shows the current status, and its Capacity estimator lists every model's size.
