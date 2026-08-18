---
id: troubleshooting
title: Troubleshooting
category: Troubleshooting
---

Solutions to the problems you are most likely to run into.

**A PDF is password-protected** — Protected PDFs are **not supported**. Remove the password first (for example by saving an unprotected copy from your PDF viewer), then add the file again.

**A scanned PDF returns nothing useful** — Scanned PDFs that contain only images of pages, with **no real text**, are **not supported** — the app has no OCR (text recognition for images). Only PDFs with selectable text can be read.

**An old Office file is rejected** — Legacy formats (**.doc, .xls, .ppt**) are not supported. Save the file as **.docx, .xlsx or .pptx** and add it again.

**An answer looks wrong** — Open the **Sources panel** under the answer and read the passages it used. If the right passage is not among them, the search did not find it — **rephrase your question using terms from the document itself** (the exact headings, codes, or wording the file uses) and ask again.

**Numbers from a table look off** — Table layouts in PDFs **can extract imperfectly**, so digits may end up in the wrong place. **Verify important figures in the Sources panel** against the original passage before relying on them.

**A file is over 30 MB** — The per-file limit is **30 MB**. Reduce the file (for example, save the PDF at lower quality) or **split it** into smaller parts and add those instead.

**A proposed code change fails with "text not found"** — The file changed on disk after the model read it. Ask the question again so the model sees the current file, then apply the fresh proposal. This check exists so a stale suggestion can never corrupt your file.

**The first launch takes minutes** — After installing or updating, macOS scans the large app once. Later launches are normal.

**The app won't start after moving model files** — The AI **model files must stay in the app's models folder**. If they were moved or renamed, the app cannot load them. Move them back to their original location and start the app again.
