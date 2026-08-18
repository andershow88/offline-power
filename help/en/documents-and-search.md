---
id: documents-and-search
title: How document search works
category: Documents & search
---

When you add a document, the app prepares it so questions can be answered quickly — even for very long files. This works the same for every supported format — PDF, Word, Excel (as tables), PowerPoint (by slide), Markdown, CSV, JSON and plain text. Here is what happens, in plain terms.

## Your document is read page by page

The app **extracts the text of each page** (for spreadsheets: each sheet; for presentations: each slide). That text is then cut into small **overlapping sections** of roughly 350 tokens each (a token is about 4 characters of English text). Each section remembers **which page it came from** and **which heading it sits under**, so answers can cite the right place.

## Two kinds of search, working together

Every section is indexed in two ways:

- **Exact keyword search** finds precise strings. This is great for IDs, codes, and acronyms — things like **TT&C** or **SC-PWR-0123** — where the exact characters matter.
- **Meaning-based semantic search** finds sections that are *about* what you asked, even if they use different words. This is what lets you ask questions in your own words.

## Why answers are fast

When you ask a question, the app searches both indexes and picks the **8 best passages**. Only those passages go to the AI — not the whole document. That is why a **300-page manual** can answer in seconds: the AI only ever reads the handful of sections that matter for your question.

## Small documents are a special case

If a document is small (under roughly **4,000 tokens** in total), there is no need to search it at all — the app simply gives the **whole document** to the AI. Short files therefore always get full-context answers.
